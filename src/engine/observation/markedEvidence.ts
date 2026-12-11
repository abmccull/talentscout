import type { EyeTestMark, ScoutingEvidenceCard, ScoutingQuestionId } from "../core/types";

export function markedEvidenceCard(source: {
  sessionId: string;
  watchSourceId?: string;
  question?: ScoutingQuestionId;
  contextKey: string;
  countryId?: string;
  minute: number;
}, mark: EyeTestMark): ScoutingEvidenceCard {
  const grounded = mark.supported.includes(mark.interpretation);
  const classification = grounded ? mark.interpretation : "noConclusion";
  const direction = mark.reaction === "promising" ? "positive" : mark.reaction === "concerning" ? "negative" : "mixed";
  return {
    id: mark.id, watchSourceId: source.watchSourceId, eyeTestMark: mark, sessionId: source.sessionId, momentId: mark.id,
    playerId: mark.playerId, phaseIndex: mark.phaseIndex, minute: source.minute,
    questionId: source.question ?? "projection", lens: "general",
    clarity: classification === "noConclusion" ? "glimpse" : "usable", score: classification === "noConclusion" ? 0.38 : 0.55,
    // Reporting compares the scout's stated confidence with independently bounded evidentiary weight.
    // Raising the original opinion to "robust" cannot strengthen the underlying fact.
    confidence: classification === "noConclusion" ? 0.30 : 0.55, confidenceBand: mark.confidence,
    direction, summary: mark.description, detail: mark.description,
    suggestedClassifications: [...new Set([...mark.supported, "noConclusion" as const])],
    attributesHinted: mark.taggedAttribute ? [mark.taggedAttribute] : [], pressureContext: mark.supported.includes("pressureResponse"),
    contextKey: source.contextKey, countryId: source.countryId,
    factors: {domainSkill: 0, judgment: 0, focus: 0, questionAlignment: 0, eventSignal: 0,
      regionalContext: 0, fatigue: 0, conditions: 0, boundedUncertainty: 0},
    version: 1, sourceType: "liveObservation", classification, independenceKey: (source.watchSourceId ?? "session:" + source.sessionId) + ":" + mark.playerId,
  };
}
