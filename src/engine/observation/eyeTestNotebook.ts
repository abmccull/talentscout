import { evidenceTime } from "./touchlineMotion";
import type { EyeTestMark, EyeTestMarkInput, GameState, ReflectionJournalEntry, ScoutingEvidenceCard, ScoutSkill } from "../core/types";
import type { ObservationSession, PlayerMoment, SessionFlaggedMoment } from "./types";
import { FRAME_READ_LABELS, identifiedFilmMark, savedFilmList } from "./frameComparison";
import { reviewEyeTestFollowUp } from "./eyeTestRetest";
import { captureEyeTestClip, resolveEyeTestFact, type EyeTestClip } from "./eyeTestPossessions";
import { WATCH_QUESTIONS } from "./footballCase";

const CONFIDENCE = { tentative: 0.30, working: 0.48, supported: 0.64, robust: 0.8 };
const SKILLS = {
  technicalExecution: "technicalEye", decisionMaking: "playerJudgment",
  preReceiveDecision: "tacticalUnderstanding", offBallMovement: "tacticalUnderstanding",
  pressureResponse: "psychologicalRead", physicalExecution: "physicalAssessment",
  physicalRepeatability: "physicalAssessment", anomaly: "playerJudgment", noConclusion: "playerJudgment",
} as const satisfies Record<EyeTestMark["interpretation"], ScoutSkill>;

export function skillForEyeTestMark(mark: EyeTestMark): ScoutSkill {
  return mark.supported.includes(mark.interpretation) ? SKILLS[mark.interpretation] : "playerJudgment";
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
  const grounded = mark.supported.includes(mark.interpretation);
  const classification = grounded ? mark.interpretation : "noConclusion";
  const direction = mark.reaction === "promising" ? "positive" : mark.reaction === "concerning" ? "negative" : "mixed";
  return {
    id: mark.id, watchSourceId: session.watchSourceId, eyeTestMark: mark, sessionId: session.id, momentId: mark.id,
    playerId: mark.playerId, phaseIndex: mark.phaseIndex, minute: mark.witnessedMinute ?? session.phases[mark.phaseIndex].minute,
    questionId: session.scoutingQuestionId ?? "projection", lens: "general",
    clarity: classification === "noConclusion" ? "glimpse" : "usable", score: classification === "noConclusion" ? 0.38 : 0.55,
    // Reporting compares the scout's stated confidence with independently bounded evidentiary weight.
    // Raising the original opinion to "robust" cannot strengthen the underlying fact.
    confidence: classification === "noConclusion" ? 0.30 : 0.55, confidenceBand: mark.confidence,
    direction, summary: mark.description, detail: mark.description,
    suggestedClassifications: [...new Set([...mark.supported, "noConclusion" as const])],
    attributesHinted: [], pressureContext: mark.supported.includes("pressureResponse"),
    contextKey: session.situation?.repetitionKey ?? session.activityType, countryId: session.countryId,
    factors: {domainSkill: 0, judgment: 0, focus: 0, questionAlignment: 0, eventSignal: 0,
      regionalContext: 0, fatigue: 0, conditions: 0, boundedUncertainty: 0},
    version: 1, sourceType: "liveObservation", classification, independenceKey: (session.watchSourceId ?? "session:" + session.id) + ":" + mark.playerId,
  };
}

/** Apply an explicit mark only to a real frame of the possession the scout is viewing. */
export function recordEyeTestMark(session: ObservationSession, input: EyeTestMarkInput): ObservationSession {
  if (session.eyeTestVersion !== 1 || session.state !== "active" || !input
    || !Number.isInteger(input.phaseIndex) || input.phaseIndex !== session.currentPhaseIndex
    || !Number.isInteger(input.frameIndex) || !Object.hasOwn(SKILLS, input.interpretation)
    || !Object.hasOwn(CONFIDENCE, input.confidence) || typeof input.nextTest !== "string"
    || !["promising", "concerning", "interesting", "needs_more_data"].includes(input.reaction)
  ) return session;
  if (input.note !== undefined && typeof input.note !== "string") return session;
  const clip = captureEyeTestClip(session, input.phaseIndex);
  if (!clip) return session;
  if (input.hypothesis && (clip.v !== 3 || clip.observationRevision !== 3
    || !Object.hasOwn(WATCH_QUESTIONS, input.hypothesis.question) || typeof input.hypothesis.prediction !== "string")) return session;
  if (input.comparedPrediction !== undefined && (!session.eyeTestFollowUp?.hypothesis
    || session.eyeTestFollowUp.playerId !== input.playerId
    || !["held", "changed", "uncertain"].includes(input.comparedPrediction))) return session;
  if (input.cameraTargetId != null && !clip.actors.some(actor => actor.id === input.cameraTargetId)) return session;
  const cameraAngle = input.cameraAngle ?? session.eyeTestFollowUp?.viewpoint;
  if (cameraAngle !== undefined && !["touchline", "goalEnd", "wide", "tactical"].includes(cameraAngle)) return session;
  const time = input.atSeconds;
  if (time !== undefined && (clip.v === 1 || !Number.isFinite(time) || time < 0 || time > clip.duration)) return session;
  const atSeconds = time === undefined ? undefined : evidenceTime(time, clip.v === 3);
  if (atSeconds !== undefined && Math.floor(atSeconds / 2) !== input.frameIndex) return session;
  const fact = resolveEyeTestFact(session, input.phaseIndex, input.frameIndex, input.playerId, atSeconds);
  if (!fact || fact.id !== input.factId) return session;
  const contextual = clip.actors.find((actor) => actor.id === input.playerId)?.contextual;
  if (contextual && (input.hypothesis || input.comparedPrediction)) return session;
  if (!contextual && !session.players.some((player) => player.playerId === input.playerId)) return session;
  const existing = eyeTestMarkAt(session.eyeTestMarks, clip, input.playerId, atSeconds, input.frameIndex);
  const legacyId = clip.v === 1 ? `mark:${session.id}:${input.phaseIndex}:${input.playerId}` : `mark:${clip.id}:${input.playerId}`;
  const tick = Math.round((atSeconds ?? input.frameIndex * 2) * 20);
  const mark: EyeTestMark = {
    id: existing?.id ?? (clip.v === 3 ? `${legacyId}:t${tick}` : legacyId), clipId: clip.id,
    playerId: input.playerId, phaseIndex: input.phaseIndex, frameIndex: input.frameIndex,
    ...(atSeconds !== undefined && { atSeconds }),
    ...(clip.v !== 1 && cameraAngle && { cameraAngle }),
    ...(clip.v !== 1 && input.cameraTargetId !== undefined && { cameraTargetId: input.cameraTargetId }),
    ...(contextual ? { contextual: true } : {}), factId: fact.id, description: fact.description, supported: [...fact.classifications],
    confidence: input.confidence, reaction: input.reaction, interpretation: input.interpretation,
    ...(input.hypothesis && { hypothesis: { question: input.hypothesis.question, prediction: input.hypothesis.prediction.trim().slice(0, 240) } }),
    ...(input.comparedPrediction && { comparedPrediction: input.comparedPrediction }),
    nextTest: input.nextTest.trim().slice(0, 300), note: input.note?.trim().slice(0, 500) || undefined,
  };
  const marks = [...(session.eyeTestMarks ?? []).filter((old) => old.id !== mark.id), mark];
  const identified = marks.filter((item) => !item.contextual);
  const cards = identified.map((item) => eyeTestCard(session, item));
  const flags: SessionFlaggedMoment[] = identified.map((item) => ({
    id: item.id, phaseIndex: item.phaseIndex, minute: session.phases[item.phaseIndex].minute,
    reaction: item.reaction, note: item.note,
    moment: { id: item.id, playerId: item.playerId, momentType: markDomain(item), quality: 5,
      attributesHinted: [], description: item.description, vagueDescription: item.description, isStandout: false,
      pressureContext: item.supported.includes("pressureResponse") },
  }));
  // Recompute this phase's earned insight when a scout edits or retracts the read.
  const awarded = new Set(session.eyeTestInsightPhases ?? session.eyeTestMarks?.filter(item => !item.contextual).map(item => item.phaseIndex));
  const previousAward = awarded.has(input.phaseIndex);
  const currentAward = marks.some(item => item.phaseIndex === input.phaseIndex && hasEyeTestObservation(item));
  if (currentAward) awarded.add(input.phaseIndex);
  else awarded.delete(input.phaseIndex);
  const insightChange = 5 * (Number(currentAward) - Number(previousAward));
  return { ...session, eyeTestMarks: marks, eyeTestInsightPhases: [...awarded], cueReadings: cards, flaggedMoments: flags,
    insightPointsEarned: Math.max(0, session.insightPointsEarned + insightChange),
    evidenceDecisions: Object.fromEntries(cards.map((card) => [card.id, { cueId: card.id, classification: card.classification }])) };
}
