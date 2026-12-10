import { markedEvidenceCard } from "./markedEvidence";
import { evidenceTime } from "./touchlineMotion";
import type { EyeTestMark, GameState, ReflectionJournalEntry, ScoutingEvidenceCard, ScoutSkill } from "../core/types";
import type { ObservationSession, PlayerMoment } from "./types";
import { FRAME_READ_LABELS, identifiedFilmMark, savedFilmList } from "./frameComparison";
import { reviewEyeTestFollowUp } from "./eyeTestRetest";
import type { EyeTestClip } from "./eyeTestPossessions";

export const EYE_TEST_CONFIDENCE = { tentative: 0.30, working: 0.48, supported: 0.64, robust: 0.8 };
export const EYE_TEST_SKILLS = {
  technicalExecution: "technicalEye", decisionMaking: "playerJudgment",
  preReceiveDecision: "tacticalUnderstanding", offBallMovement: "tacticalUnderstanding",
  pressureResponse: "psychologicalRead", physicalExecution: "physicalAssessment",
  physicalRepeatability: "physicalAssessment", anomaly: "playerJudgment", noConclusion: "playerJudgment",
} as const satisfies Record<EyeTestMark["interpretation"], ScoutSkill>;

export function skillForEyeTestMark(mark: EyeTestMark): ScoutSkill {
  return mark.supported.includes(mark.interpretation) ? EYE_TEST_SKILLS[mark.interpretation] : "playerJudgment";
}

/** Historical notebooks kept one mark per shirt in each clip. V3 also distinguishes the witnessed instant. */
export function eyeTestMarkAt(marks: readonly EyeTestMark[] | undefined, clip: EyeTestClip, playerId: string, seconds: number | undefined, frameIndex: number) {
  const time = evidenceTime(seconds ?? frameIndex * 2, true);
  return marks?.find(mark => mark.clipId === clip.id && mark.playerId === playerId
    && (clip.v !== 3 || (mark.atSeconds ?? mark.frameIndex * 2) === time));
}

export function practicedEyeTestRead(mark: EyeTestMark) {
  if (mark.contextual) return false;
  if (mark.interpretation !== "noConclusion") return mark.supported.includes(mark.interpretation);
  return mark.confidence === "tentative" && Boolean(mark.note?.trim() || mark.nextTest.trim()
    || (mark.reaction !== "needs_more_data" && mark.supported.some(value => value !== "noConclusion")));
}

/** A scout can be confident about what was obscured without earning calibrated judgment practice. */
export function hasEyeTestObservation(mark: EyeTestMark) {
  return practicedEyeTestRead(mark) || (!mark.contextual && mark.interpretation === "noConclusion"
    && Boolean(mark.note?.trim() || mark.nextTest.trim()));
}

function testsEarlierMark(earlier: EyeTestMark, current: EyeTestMark): boolean {
  if (earlier.contextual || earlier.playerId !== current.playerId || !earlier.nextTest?.trim()) return false;
  if (earlier.interpretation !== "noConclusion") return current.supported.includes(earlier.interpretation);
  return earlier.supported.some((domain) => domain !== "noConclusion" && (
    domain === current.interpretation || (current.interpretation === "noConclusion" && current.supported.includes(domain))
  ));
}

/** Multiple camera positions and booking aliases can point to one actual football event. */
export function hasRecordedFilmSource(state: Pick<GameState, "reflectionJournal" | "observations" | "reports">, source: string) {
  if (Object.values(state.reflectionJournal ?? {}).some(entry =>
    (entry.watchSourceId ?? "session:" + entry.sessionId) === source && entry.eyeTestMarks !== undefined)) return true;
  if (Object.values(state.observations ?? {}).some(watch => watch.watchSourceId === source && watch.eyeTestMarkIds?.length)) return true;
  return Object.values(state.reports ?? {}).some(report =>
    (report.evidenceAssessment?.witnessedMarks?.length && report.evidenceWatchSourceIds?.includes(source)) || savedFilmList(report.evidenceAssessment?.filedFilm).some(
      clip => clip && clip.v !== 1 && clip.sourceId === source));
}

/** Recognize practice from a single watch once. Prefer a test of an existing, written question. */
export function eyeTestPractice(session: ObservationSession, journal: Record<string, ReflectionJournalEntry>) {
  const entries = Object.values(journal);
  const source = session.watchSourceId ?? "session:" + session.id;
  if (entries.some((entry) => (entry.watchSourceId ?? "session:" + entry.sessionId) === source
    && entry.eyeTestMarks?.some((mark) => !mark.contextual))) return;
  const marks = (session.eyeTestMarks ?? []).filter(mark => identifiedFilmMark(mark, session.recordedFilm));
  const eligible = marks.filter(practicedEyeTestRead);
  if (!eligible.length) return;
  const prior = entries.filter((entry) =>
    entry.sessionId !== session.id && (!session.watchSourceId || entry.watchSourceId !== session.watchSourceId)
    && (entry.season < session.startedAtSeason || (entry.season === session.startedAtSeason && entry.week < session.startedAtWeek)));
  const review = reviewEyeTestFollowUp(session);
  // The final matching mark is what settled the review. An earlier good mark
  // cannot turn a later unsupported claim into a successful practice lesson.
  const decidingId = review?.markIds.at(-1);
  const tested = review
    ? eligible.find((mark) => mark.id === decidingId)
    : eligible.find((mark) => prior.some((entry) => entry.eyeTestMarks?.some((older) =>
      testsEarlierMark(older, mark) && identifiedFilmMark(older, entry.eyeTestClips))));
  if (decidingId && !tested) return;
  const mark = tested ?? eligible[0];
  let learning = tested ? "Tested an earlier read." : "Recorded a firsthand observation.";
  if (tested && review?.outcome === "revised") {
    const reaction = { promising: "promising", concerning: "concerning", interesting: "worth another look", needs_more_data: "needs another look" };
    learning = `Revised your call from ${FRAME_READ_LABELS[review.originalInterpretation].toLowerCase()} (${reaction[review.originalReaction]}) to ${FRAME_READ_LABELS[mark.interpretation].toLowerCase()} (${reaction[mark.reaction]}) after testing it on a separate visit.`;
  } else if (tested && review?.outcome === "withheld") {
    learning = "Checked your earlier call on a separate visit and chose to leave the question open.";
  }
  return {
    sessionId: session.id, playerId: mark.playerId, season: session.startedAtSeason, week: session.startedAtWeek,
    skill: skillForEyeTestMark(mark), independentTest: Boolean(tested),
    withheld: mark.interpretation === "noConclusion" || review?.outcome === "withheld",
    description: learning + " " + mark.description,
  };
}

export function markDomain(mark: EyeTestMark): PlayerMoment["momentType"] {
  switch (skillForEyeTestMark(mark)) {
    case "technicalEye": return "technicalAction";
    case "physicalAssessment": return "physicalTest";
    case "tacticalUnderstanding": return "tacticalDecision";
    default: return "mentalResponse";
  }
}

export function eyeTestCard(session: ObservationSession, mark: EyeTestMark): ScoutingEvidenceCard {
  return markedEvidenceCard({
    sessionId: session.id, watchSourceId: session.watchSourceId,
    question: session.scoutingQuestionId, contextKey: session.situation?.repetitionKey ?? session.activityType,
    countryId: session.countryId, minute: mark.witnessedMinute ?? session.phases[mark.phaseIndex].minute,
  }, mark);
}
