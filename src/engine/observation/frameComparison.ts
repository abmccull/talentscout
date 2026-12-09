import type {
  EvidenceClassificationId, EyeTestMark, FiledFrameCitation, FiledFrameComparison,
  FrameComparisonInput, GameState, ReflectionJournalEntry, ScoutReport, ScoutingEvidenceCard, StructuredScoutingAssessment,
} from "../core/types";
import { eyeTestFrameAt, isPlayableEyeTestClip, playEyeTestClip, projectEyeTestPoint, type EyeTestClip } from "./eyeTestPossessions";

export const FRAME_READ_LABELS: Record<EvidenceClassificationId, string> = {
  noConclusion: "Insufficient evidence", offBallMovement: "Movement off the ball",
  decisionMaking: "Choice of action", technicalExecution: "Technical execution",
  preReceiveDecision: "Preparation before receiving", pressureResponse: "Response to pressure",
  physicalExecution: "Physical execution", physicalRepeatability: "Repeat physical effort", anomaly: "An unusual action",
};

export function watchedSource(card: ScoutingEvidenceCard) {
  return card.watchSourceId ?? `session:${card.sessionId}`;
}

export function reportCardsForPlayer(journal: Record<string, ReflectionJournalEntry> | undefined, playerId: string) {
  const found = new Map<string, ScoutingEvidenceCard>();
  for (const entry of Object.values(journal ?? {})) {
    for (const card of entry.evidenceCards ?? []) {
      if (card.playerId === playerId) found.set(card.id, {
        ...card, observedAt: { season: entry.season, week: entry.week, dayIndex: entry.watchedDayIndex },
      });
    }
  }
  return [...found.values()];
}

export function comparisonWatchOrder(first?: ScoutingEvidenceCard["observedAt"], second?: ScoutingEvidenceCard["observedAt"]) {
  if (!first || !second) return 0;
  const weeks = second.season - first.season || second.week - first.week;
  if (weeks) return weeks;
  if (first.dayIndex === undefined || second.dayIndex === undefined) return 0;
  return second.dayIndex - first.dayIndex;
}

export function isSeparateComparisonWatch(original: ScoutingEvidenceCard, other: ScoutingEvidenceCard) {
  if (other.playerId !== original.playerId || watchedSource(original) === watchedSource(other)) return false;
  if (original.eyeTestMark && other.eyeTestMark?.clipId === original.eyeTestMark.clipId) return false;
  return comparisonWatchOrder(original.observedAt, other.observedAt) >= 0;
}

export function isWitnessedFrame(card: ScoutingEvidenceCard): card is ScoutingEvidenceCard & { eyeTestMark: EyeTestMark } {
  const mark = card.eyeTestMark;
  return Boolean(mark && !mark.contextual && mark.playerId === card.playerId && mark.id === card.id);
}

function cite(mark: EyeTestMark, observedAt?: ScoutingEvidenceCard["observedAt"]): FiledFrameCitation {
  const { id, clipId, phaseIndex, frameIndex, atSeconds, cameraAngle, cameraTargetId, playerId, description, interpretation, confidence, witnessedMinute, witnessedGround, witnessedArea } = mark;
  return { id, clipId, phaseIndex, frameIndex, playerId, description, interpretation, confidence,
    ...(witnessedGround && { witnessedGround }), ...(witnessedArea && { witnessedArea }),
    ...(witnessedMinute !== undefined && { witnessedMinute }), ...(atSeconds !== undefined && { atSeconds }), ...(cameraAngle && { cameraAngle }), ...(cameraTargetId !== undefined && { cameraTargetId }), ...(observedAt && { observedAt }) };
}

export function markTime(mark: Pick<EyeTestMark, "frameIndex" | "atSeconds">): number {
  return mark.atSeconds ?? mark.frameIndex * 2;
}

export function isUnannotatedBookmark(mark: Pick<EyeTestMark, "interpretation" | "confidence" | "reaction" | "nextTest" | "note" | "hypothesis" | "comparedPrediction">) {
  return mark.interpretation === "noConclusion" && mark.confidence === "tentative" && mark.reaction === "needs_more_data"
    && !mark.note?.trim() && !mark.nextTest?.trim() && !mark.hypothesis && !mark.comparedPrediction;
}

/** Historical saves may have a transcript without a usable recording. */
export function savedFilmList(value?: readonly EyeTestClip[]): readonly EyeTestClip[] {
  return Array.isArray(value) ? value : [];
}

export function findSavedFilm(captures: readonly EyeTestClip[] | undefined, clipId: string) {
  return savedFilmList(captures).find(clip => clip?.id === clipId && isPlayableEyeTestClip(clip));
}

/** Knowing someone's name today cannot identify an anonymous shirt in an older notebook. */
export function identifiedFilmMark(mark: EyeTestMark, captures: readonly EyeTestClip[] | undefined) {
  if (mark.contextual) return false;
  const recorded = savedFilmList(captures).find(clip => clip?.id === mark.clipId);
  // Older entries can carry a named written observation without playable footage.
  return !recorded || (isPlayableEyeTestClip(recorded)
    && recorded.actors.some(actor => actor.id === mark.playerId && !actor.contextual));
}

/** Choose a named passage from an independent event, including film kept only on a filed report. */
export function earlierNamedPassage(
  playerId: string, currentSession: string, currentSource: string, scoutId: string,
  journal: Record<string, ReflectionJournalEntry> | undefined, reports: Record<string, ScoutReport> | undefined,
) {
  let latest: { clip: EyeTestClip; season: number; week: number; day: number; markedSeconds: number[] } | undefined;
  function consider(marks: readonly EyeTestMark[] | undefined, captures: readonly EyeTestClip[] | undefined, season: number, week: number, day = -1) {
    if (latest && (latest.season > season || (latest.season === season && (latest.week > week || (latest.week === week && latest.day >= day))))) return;
    for (const mark of [...(marks ?? [])].reverse()) {
      if (mark.playerId !== playerId || mark.contextual) continue;
      const clip = findSavedFilm(captures, mark.clipId);
      if (!clip || (clip.v !== 1 && clip.sourceId === currentSource)
        || !clip.actors.some(actor => actor.id === playerId && !actor.contextual)) continue;
      const times = (marks ?? [])
        .filter(other => other.clipId === clip.id && other.playerId === playerId && !other.contextual)
        .map(markTime)
        .filter(time => Number.isFinite(time) && time >= 0 && time <= 8);
      latest = { clip, season, week, day, markedSeconds: [...new Set(times)].sort((a, b) => a - b) };
      break;
    }
  }
  for (const entry of Object.values(journal ?? {})) {
    if (entry.sessionId === currentSession || (entry.watchSourceId ?? "session:" + entry.sessionId) === currentSource) continue;
    consider(entry.eyeTestMarks, entry.eyeTestClips, entry.season, entry.week, entry.watchedDayIndex);
  }
  for (const report of Object.values(reports ?? {})) {
    if (report.scoutId !== scoutId || report.playerId !== playerId) continue;
    const assessment = report.evidenceAssessment;
    for (const clip of savedFilmList(assessment?.filedFilm)) {
      // Only physical report captures carry the original game's date and physical source.
      if (!clip || clip.v === 1 || clip.sourceId === currentSource || !isPlayableEyeTestClip(clip)) continue;
      consider(assessment?.witnessedMarks, [clip], clip.ground.season, clip.ground.week);
    }
  }
  return latest;
}

/** Return the original captures for a rebooked event, including those retained only on filed reports. */
export function recordedFilmForSource(state: Pick<GameState, "reflectionJournal" | "reports">, sourceId: string): EyeTestClip[] {
  const retained = new Map<string, EyeTestClip>();
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    if ((entry.watchSourceId ?? "session:" + entry.sessionId) !== sourceId) continue;
    for (const clip of savedFilmList(entry.eyeTestClips)) if (isPlayableEyeTestClip(clip)) retained.set(clip.id, clip);
  }
  for (const report of Object.values(state.reports ?? {})) {
    for (const clip of savedFilmList(report.evidenceAssessment?.filedFilm)) {
      if (clip && clip.v !== 1 && clip.sourceId === sourceId && !retained.has(clip.id) && isPlayableEyeTestClip(clip)) retained.set(clip.id, clip);
    }
  }
  return [...retained.values()];
}

/** A retired prospect keeps the footage on their filed reports even after notebook housekeeping. */
export function playerFilmNotebook(
  journal: Record<string, ReflectionJournalEntry>, reports: readonly ScoutReport[], playerIds: ReadonlySet<string>, scoutId: string,
) {
  const rows = new Map<string, { mark: EyeTestMark; clip?: EyeTestClip; inNotebook: boolean }>();
  for (const entry of Object.values(journal)) {
    for (const card of entry.evidenceCards ?? []) {
      const mark = card.eyeTestMark;
      if (!mark || mark.contextual || !playerIds.has(mark.playerId)) continue;
      rows.set(mark.id, { mark, clip: findSavedFilm(entry.eyeTestClips, mark.clipId), inNotebook: true });
    }
  }
  for (const report of reports) {
    if (!playerIds.has(report.playerId) || report.scoutId !== scoutId) continue;
    const assessment = report.evidenceAssessment;
    for (const mark of assessment?.witnessedMarks ?? []) {
      if (mark.contextual || mark.playerId !== report.playerId) continue;
      const stored = rows.get(mark.id);
      if (stored?.clip) continue;
      const clip = findSavedFilm(assessment?.filedFilm, mark.clipId);
      rows.set(mark.id, stored ? { ...stored, clip } : { mark, clip, inNotebook: false });
    }
  }
  return [...rows.values()];
}

/** Preserve exactly the passages cited in this report. No annotations or private notes travel with the film. */
export function archiveCitedFilm(assessment: StructuredScoutingAssessment, journal: Record<string, ReflectionJournalEntry>): EyeTestClip[] {
  const comparison = assessment.frameComparison;
  const ids = new Set((assessment.witnessedMarks ?? []).map(mark => mark.clipId));
  for (const frame of [comparison?.original, comparison?.support, comparison?.challenge]) {
    if (frame) ids.add(frame.clipId);
  }
  const found: EyeTestClip[] = [];
  for (const entry of Object.values(journal)) {
    if (!ids.size) break;
    for (const clip of savedFilmList(entry.eyeTestClips)) {
      if (ids.has(clip?.id) && isPlayableEyeTestClip(clip)) { found.push(clip); ids.delete(clip.id); }
    }
  }
  return found;
}

/** Store one visible frame per citation so later journal compaction cannot change the report. */
export function illustrateFrame(citation: FiledFrameCitation, journal?: Record<string, ReflectionJournalEntry>): FiledFrameCitation {
  for (const entry of Object.values(journal ?? {})) {
    const clip = findSavedFilm(entry.eyeTestClips, citation.clipId);
    if (!clip) continue;
    const film = playEyeTestClip(clip);
    const frame = clip.v !== 1 && citation.atSeconds !== undefined
      ? eyeTestFrameAt(film, citation.atSeconds)
      : film.frames[citation.frameIndex];
    if (!frame?.facts[citation.playerId]) return citation;
    const viewpoint = citation.cameraAngle ? (citation.cameraAngle === "goalEnd" ? "goalEnd" : "touchline") : clip.viewpoint ?? "touchline";
    return { ...citation, still: {
      viewpoint,
      attackingSide: clip.attackingSide ?? "dark",
      ball: projectEyeTestPoint(frame.ball, viewpoint),
      shirts: clip.actors.map(actor => ({
        number: actor.shirt, side: actor.side, point: projectEyeTestPoint(frame.positions[actor.id], viewpoint), selected: actor.id === citation.playerId,
      })),
    } };
  }
  return citation;
}

/** Validate provenance only. Agreement and disagreement belong to the scout. */
export function fileFrameComparison(
  input: FrameComparisonInput,
  cards: ScoutingEvidenceCard[],
  playerId: string,
): FiledFrameComparison | undefined {
  if (!input || !["kept", "revised", "open"].includes(input.verdict)) return;
  if (input.publicReason !== undefined && (typeof input.publicReason !== "string" || input.publicReason.trim().length > 180)) return;
  const marks = new Map(cards.filter(card => card.playerId === playerId && isWitnessedFrame(card))
    .map(card => [card.id, card]));
  const original = marks.get(input.originalId);
  if (!original?.eyeTestMark || (!input.supportId && !input.challengeId)) return;
  const ids = [input.supportId, input.challengeId].filter((id): id is string => id !== undefined);
  if (new Set(ids).size !== ids.length || ids.some(id => {
    const card = marks.get(id);
    return !card || !isSeparateComparisonWatch(original, card);
  })) return;
  if (input.verdict === "revised" && (!input.revisedRead || !Object.hasOwn(FRAME_READ_LABELS, input.revisedRead)
    || String(input.revisedRead) === "noConclusion")) return;
  const support = input.supportId ? marks.get(input.supportId) : undefined;
  const challenge = input.challengeId ? marks.get(input.challengeId) : undefined;
  return {
    original: cite(original.eyeTestMark, original.observedAt),
    ...(support?.eyeTestMark && { support: cite(support.eyeTestMark, support.observedAt) }),
    ...(challenge?.eyeTestMark && { challenge: cite(challenge.eyeTestMark, challenge.observedAt) }),
    verdict: input.verdict,
    ...(input.publicReason?.trim() && { publicReason: input.publicReason.trim() }),
    ...(input.verdict === "revised" && { revisedRead: input.revisedRead }),
  };
}

/** Earlier saved marks framed their marked player. Unmarked films open on whole play. */
export function archivedCameraTarget(mark?: Pick<EyeTestMark, "playerId" | "cameraTargetId">): string | null {
  if (!mark) return null;
  return mark.cameraTargetId === undefined ? mark.playerId : mark.cameraTargetId;
}
