/** Current ability follows retained observations. Independent watches gradually inform a fallible upside range. */
import {
  ATTRIBUTE_DOMAINS, HIDDEN_ATTRIBUTES,
  type AbilityReading, type AttributeReading, type Observation,
  type ObservationContext, type Player, type PlayerAttribute, type Scout,
} from "@/engine/core/types";
import { LEGACY_SEASON_LENGTH_WEEKS } from "@/engine/core/gameDate";
import { createRNG } from "@/engine/rng";

const hidden = new Set<string>(HIDDEN_ATTRIBUTES);
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const stars = (ability: number) => Math.round((0.5 + ((clamp(ability, 1, 200) - 1) / 199) * 4.5) * 2) / 2;

export type ProjectionPlayer = Pick<Player, "id" | "age" | "position" | "currentAbility" | "potentialAbility" | "developmentProfile">;
export type ObservationSource = Pick<Observation, "watchSourceId" | "activityInstanceId" | "matchId" | "sourceSessionId" | "situation">;

export function getScoutingSourceKey(source?: ObservationSource): string | undefined {
  if (source?.watchSourceId) return source.watchSourceId;
  if (source?.matchId) return `fixture:${source.matchId}`;
  if (source?.activityInstanceId) return `activity:${source.activityInstanceId}`;
  if (source?.sourceSessionId) return `session:${source.sourceSessionId}`;
}

/** A qualitative pattern needs two witnessed sources in different settings.
 * Marks can corroborate a capacity estimate, but cannot supply its numeric base. */
function corroboratedMarkedContexts(observations: readonly Observation[], quantitativeKeys: Set<string>): Set<string> {
  const contextsBySkill = new Map<string, Set<string>>();
  const seen = new Set(quantitativeKeys);
  for (const observation of observations) {
    if (!observation.firsthandSkills?.length) continue;
    const key = getScoutingSourceKey(observation) ?? observation.id;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const skill of observation.firsthandSkills) {
      const contexts = contextsBySkill.get(skill) ?? new Set<string>();
      contexts.add(observation.situation?.repetitionKey ?? observation.context);
      contextsBySkill.set(skill, contexts);
    }
  }
  const corroborated = new Set<string>();
  for (const contexts of contextsBySkill.values()) {
    if (contexts.size >= 2) for (const context of contexts) corroborated.add(context);
  }
  return corroborated;
}

export function projectAfterHandwrittenWatch(
  player: ProjectionPlayer, scout: Pick<Scout, "id" | "skills">, history: readonly Observation[], watch: Observation,
): AbilityReading | undefined {
  if (!watch.firsthandSkills?.length) return;
  const previous = history.filter((o) => o.playerId === player.id && o.scoutId === scout.id);
  const quantitativeKeys = new Set(previous.filter((o) => o.attributeReadings?.length).map((o) => getScoutingSourceKey(o) ?? o.id));
  if (!quantitativeKeys.size || !corroboratedMarkedContexts([...previous, watch], quantitativeKeys).size) return;
  const estimate = projectAbilityFromEvidence(player, scout, [...previous, watch], watch.context, []);
  return estimate.paConfidence > 0 ? estimate : undefined;
}

export function projectAbilityFromEvidence(
  player: ProjectionPlayer,
  scout: Pick<Scout, "id" | "skills">,
  observations: readonly Observation[],
  context: ObservationContext,
  currentReadings: readonly AttributeReading[],
  currentSource?: ObservationSource,
): AbilityReading {
  const currentWatch = currentReadings.some((reading) => !hidden.has(reading.attribute) && Number.isFinite(reading.perceivedValue));
  const currentKey = currentWatch ? getScoutingSourceKey(currentSource) : undefined;
  const own = observations.filter((o) => o.playerId === player.id && o.scoutId === scout.id);
  const history = [...new Map(own.filter((observation) => observation.attributeReadings.some((reading) => !hidden.has(reading.attribute) && Number.isFinite(reading.perceivedValue))
    && (currentKey === undefined || (getScoutingSourceKey(observation) ?? observation.id) !== currentKey)).map((observation) => [
    getScoutingSourceKey(observation) ?? observation.id, observation,
  ])).values()].sort((left, right) => left.season - right.season || left.week - right.week);
  const byAttribute = new Map<PlayerAttribute, AttributeReading[]>();
  for (const readings of [...history.slice(-6).map((observation) => observation.attributeReadings), currentReadings]) {
    for (const reading of readings) {
      if (hidden.has(reading.attribute) || !Number.isFinite(reading.perceivedValue)) continue;
      byAttribute.set(reading.attribute, [...(byAttribute.get(reading.attribute) ?? []), reading].slice(-4));
    }
  }
  if (byAttribute.size === 0) {
    return { perceivedCA: 0.5, caConfidence: 0, perceivedPALow: 0.5, perceivedPAHigh: 5, paConfidence: 0 };
  }
  const estimates = [...byAttribute.entries()].map(([attribute, readings]) => {
    const totalWeight = readings.reduce((sum, reading, index) => sum + (index + 1) * Math.max(0.15, reading.confidence), 0);
    return {
      attribute,
      value: readings.reduce((sum, reading, index) => sum + reading.perceivedValue * (index + 1) * Math.max(0.15, reading.confidence), 0) / totalWeight,
      confidence: readings.reduce((sum, reading) => sum + reading.confidence, 0) / readings.length,
    };
  });
  const coverage = Math.min(1, estimates.length / 12);
  const domainCoverage = Math.min(1, new Set(estimates.map((reading) => ATTRIBUTE_DOMAINS[reading.attribute])).size / 4);
  const evidenceConfidence = estimates.reduce((sum, reading) => sum + reading.confidence, 0) / estimates.length;
  const observedMean = estimates.reduce((sum, reading) => sum + reading.value, 0) / estimates.length;
  // Sparse sightings describe a tool, not instantly the whole player.
  const agePrior = player.age <= 16 ? 6.5 : player.age <= 18 ? 8 : player.age <= 21 ? 9.5 : 10.5;
  const evidenceWeight = clamp(coverage * (0.5 + evidenceConfidence * 0.5), 0.12, 0.95);
  const estimatedAttribute = agePrior * (1 - evidenceWeight) + observedMean * evidenceWeight;
  const estimatedAbility = clamp(1 + (estimatedAttribute - 1) / 19 * 199, 1, 200);
  const contexts = new Set(history.map((observation) => observation.situation?.repetitionKey ?? observation.context));
  if (currentWatch) contexts.add(currentSource?.situation?.repetitionKey ?? context);
  const contextFactor = Math.min(1, contexts.size / 3);
  const judgment = clamp(scout.skills.playerJudgment ?? 1, 1, 20) / 20;
  const caConfidence = clamp(evidenceConfidence * (0.45 + coverage * 0.25 + domainCoverage * 0.15 + contextFactor * 0.15)
    * (0.8 + judgment * 0.2), 0.1, 0.85);

  // Compare the same attributes over time; a changed sampling pool is not growth.
  const first = history[0];
  const last = history.at(-1);
  const elapsedSeasons = first && last
    ? Math.max(0, last.season - first.season + (last.week - first.week) / LEGACY_SEASON_LENGTH_WEEKS) : 0;
  let observedGrowth = 0;
  if (first && last && elapsedSeasons >= 0.5) {
    const baseline = new Map(first.attributeReadings.map((reading) => [reading.attribute, reading.perceivedValue]));
    const matched = last.attributeReadings.filter((reading) => !hidden.has(reading.attribute) && baseline.has(reading.attribute));
    if (matched.length >= 3) {
      observedGrowth = clamp(matched.reduce((sum, reading) => sum + reading.perceivedValue - baseline.get(reading.attribute)!, 0)
        / matched.length / elapsedSeasons * 4, -12, 16);
    }
  }
  const youth = player.age <= 21;
  const remainingOpportunity = player.age <= 16 ? 38 : player.age <= 18 ? 30 : player.age <= 21 ? 20 : player.age <= 24 ? 9 : 0;
  const longitudinal = Math.min(1, elapsedSeasons / 2);
  const projectionSkill = clamp(scout.skills.potentialAssessment ?? 1, 1, 20) / 20;
  const measuredKeys = new Set(history.map((o) => getScoutingSourceKey(o) ?? o.id));
  if (currentKey) measuredKeys.add(currentKey);
  const markedContexts = corroboratedMarkedContexts(own, measuredKeys);
  // Qualitative clips change the forecast alone. They never give a numerical
  // attribute reading or increase confidence in current ability.
  for (const contextKey of markedContexts) contexts.add(contextKey);
  const sightingCount = history.length + Number(currentWatch) + Math.min(2, markedContexts.size);
  const corroboration = clamp((sightingCount - 1) / 2.5, 0, 1);
  const diversity = clamp((contexts.size - 1) / 2, 0, 1);
  const evidenceStrength = 0.65 + coverage * 0.15 + evidenceConfidence * 0.20;
  const sustainedEvidence = clamp((sightingCount - 3) / 2, 0, 1);
  const latentWeight = Math.min(0.93, corroboration * (0.25 + diversity * 0.75)
    * (0.22 + projectionSkill * (0.78 + sustainedEvidence * 0.22)) * evidenceStrength);
  const prior = estimatedAbility + remainingOpportunity + observedGrowth;
  // First impressions of development timing and a scout's own bias fade as corroboration grows.
  const profileBias = player.developmentProfile === "lateBloomer" ? -7 : player.developmentProfile === "earlyBloomer" ? 7 : 0;
  const bias = createRNG(`upside:${scout.id}:${player.id}`).nextFloat(-1, 1)
    * (player.developmentProfile === "volatile" ? 22 : 14);
  const latentCeiling = latentWeight > 0 && Number.isFinite(player.potentialAbility)
    ? Math.max(player.currentAbility, player.potentialAbility) : prior;
  const likelyAbility = clamp(prior * (1 - latentWeight) + latentCeiling * latentWeight
    + (bias + profileBias * corroboration) * (1 - latentWeight), 1, 200);
  const paConfidence = clamp(caConfidence * (0.35 + contextFactor * 0.2 + longitudinal * 0.2)
    + latentWeight * 0.25, 0.08, youth ? 0.75 : 0.85);
  const initialUncertainty = (youth ? 43 : 25) + (1 - coverage) * 14
    + (1 - contextFactor) * 10 + (youth ? (1 - longitudinal) * 10 : 0);
  const uncertainty = Math.max(12, initialUncertainty * (1 - latentWeight * 0.8) * (1.1 - projectionSkill * 0.2));
  const floor = stars(likelyAbility - uncertainty);
  const ceiling = stars(likelyAbility + uncertainty);
  return {
    perceivedCA: stars(estimatedAbility),
    caConfidence: Math.round(caConfidence * 100) / 100,
    perceivedPALow: Math.min(floor, 4.5),
    perceivedPAHigh: Math.max(Math.min(floor + 0.5, 5), ceiling),
    paConfidence: Math.round(paConfidence * 100) / 100,
  };
}
