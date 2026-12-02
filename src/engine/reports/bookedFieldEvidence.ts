import { ATTRIBUTE_DOMAINS, type GameState, type Observation, type ScoutingEvidenceCard } from "../core/types";
import { reportCardsForPlayer } from "../observation/frameComparison";
import { getSupportedMomentClassifications } from "../scout/cueSemantics";
import { getResolvedPlayerIds } from "@/lib/playerResolution";

const contexts = new Set<Observation["context"]>(["schoolMatch", "grassrootsTournament", "academyTrialDay",
  "streetFootball", "youthFestival", "academyVisit", "liveMatch", "trainingGround", "reserveMatch", "trialMatch",
  "agentShowcase", "youthTournament", "followUpSession"]);

/** Render only the scout's recorded, masked field reading. A roster, tip or bookmark supplies no estimate. */
function fieldEvidence(obs: Observation, playerId: string): ScoutingEvidenceCard | undefined {
  if (!obs.activityInstanceId || obs.sourceSessionId || obs.eyeTestMarkIds?.length || !contexts.has(obs.context)) return;
  const reading = obs.attributeReadings.filter(r => ATTRIBUTE_DOMAINS[r.attribute] !== "hidden"
    && Number.isFinite(r.confidence) && r.confidence > 0 && Number.isFinite(r.perceivedValue))
    .reduce<Observation["attributeReadings"][number] | undefined>((best, r) => !best || r.confidence > best.confidence ? r : best, undefined);
  if (!reading) return;
  const source = obs.watchSourceId ?? (obs.matchId ? "fixture:" + obs.matchId : `field:${obs.season}:${obs.week}:${obs.activityInstanceId}`);
  const attribute = reading.attribute.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const name = obs.context.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const estimate = reading.rangeLow !== undefined && reading.rangeHigh !== undefined
    ? `${reading.rangeLow}–${reading.rangeHigh}` : `about ${reading.perceivedValue}`;
  const confidence = Math.min(.65, reading.confidence);
  const classifications = getSupportedMomentClassifications({ attributesHinted: [reading.attribute], pressureContext: false });
  const lens = ATTRIBUTE_DOMAINS[reading.attribute];
  return { id: "field-reading:" + obs.id, sessionId: source, watchSourceId: source, momentId: obs.id, playerId,
    observedAt: { season: obs.season, week: obs.week }, sourceType: "bookedFieldwork",
    version: 1, phaseIndex: 0, minute: 0, questionId: "execution", lens: lens === "hidden" ? "general" : lens,
    score: confidence, confidence, confidenceBand: confidence >= .45 ? "working" : "tentative",
    direction: "mixed", clarity: confidence >= .35 ? "usable" : "glimpse",
    summary: `Field assessment · ${name} · S${obs.season} W${obs.week}`,
    detail: `The recorded ${name} assessment estimated ${attribute} at ${estimate} out of 20.`,
    suggestedClassifications: classifications, attributesHinted: [reading.attribute],
    pressureContext: false, contextKey: obs.context, independenceKey: source,
    classification: confidence >= .35 ? classifications[0] : "noConclusion",
    factors: { domainSkill: 0, judgment: 0, focus: 0, questionAlignment: 0, eventSignal: 0,
      regionalContext: 0, fatigue: 0, conditions: 0, boundedUncertainty: 0 },
  };
}

export function availableReportEvidence(state: GameState, id: string): ScoutingEvidenceCard[] {
  const ids = getResolvedPlayerIds(state, id);
  const canonical = state.unsignedYouth[id]?.player.id ?? id;
  const cards = ids.flatMap(alias => reportCardsForPlayer(state.reflectionJournal, alias));
  const byId = new Map(cards.map(card => [card.id, card]));
  for (const obs of Object.values(state.observations)) {
    if (obs.scoutId !== state.scout.id || !ids.includes(obs.playerId)) continue;
    const card = fieldEvidence(obs, canonical);
    if (card) byId.set(card.id, card);
  }
  return [...byId.values()];
}

export function reportEvidenceLabel(card: ScoutingEvidenceCard): string {
  return card.sourceType === "bookedFieldwork" ? card.summary : `${card.minute}' ${card.summary}`;
}
