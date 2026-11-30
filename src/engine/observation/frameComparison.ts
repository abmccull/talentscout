import type {
  EvidenceClassificationId, EyeTestMark, FiledFrameCitation, FiledFrameComparison,
  FrameComparisonInput, ReflectionJournalEntry, ScoutingEvidenceCard,
} from "../core/types";
import { playEyeTestClip, projectEyeTestPoint } from "./eyeTestPossessions";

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
  return comparisonWatchOrder(original.observedAt, other.observedAt) >= 0;
}

export function isWitnessedFrame(card: ScoutingEvidenceCard): card is ScoutingEvidenceCard & { eyeTestMark: EyeTestMark } {
  const mark = card.eyeTestMark;
  return Boolean(mark && !mark.contextual && mark.playerId === card.playerId && mark.id === card.id);
}

function cite(mark: EyeTestMark, observedAt?: ScoutingEvidenceCard["observedAt"]): FiledFrameCitation {
  const { id, clipId, phaseIndex, frameIndex, playerId, description, interpretation, confidence } = mark;
  return { id, clipId, phaseIndex, frameIndex, playerId, description, interpretation, confidence, ...(observedAt && { observedAt }) };
}

/** Store one visible frame per citation so later journal compaction cannot change the report. */
export function illustrateFrame(citation: FiledFrameCitation, journal?: Record<string, ReflectionJournalEntry>): FiledFrameCitation {
  for (const entry of Object.values(journal ?? {})) {
    const clip = entry.eyeTestClips?.find(item => item.id === citation.clipId && item.v === 1);
    if (!clip) continue;
    const frame = playEyeTestClip(clip).frames[citation.frameIndex];
    if (!frame?.facts[citation.playerId]) return citation;
    return { ...citation, still: {
      viewpoint: clip.viewpoint ?? "touchline",
      attackingSide: clip.attackingSide ?? "dark",
      ball: projectEyeTestPoint(frame.ball, clip.viewpoint),
      shirts: clip.actors.map(actor => ({
        number: actor.shirt, side: actor.side, point: projectEyeTestPoint(frame.positions[actor.id], clip.viewpoint), selected: actor.id === citation.playerId,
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
