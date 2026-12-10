import type { GameState, Scout } from "@/engine/core/types";
import { deriveRegionalPresence } from "@/engine/world/regionalPresence";
import { getForeignScoutingPenalty } from "@/engine/world/travel";
import type { ScoutQualityData } from "@/engine/youth/venues";
import { normalizeCountryKey } from "@/lib/country";

export function buildScoutQualityData(
  scout: Scout,
  regionalKnowledge: GameState["regionalKnowledge"],
  countryKey?: string,
  presenceDiscoveryMultiplier = 1,
): ScoutQualityData {
  const canonical = normalizeCountryKey(countryKey);
  const knowledgeLevel = canonical
    ? (regionalKnowledge[canonical]?.knowledgeLevel ?? 0)
    : 0;
  return {
    intuition: scout.attributes?.intuition ?? 10,
    regionalKnowledge: knowledgeLevel,
    specializationLevel: scout.specializationLevel ?? 0,
    isYouthSpecialist: scout.primarySpecialization === "youth",
    presenceDiscoveryMultiplier,
  };
}

export function buildScoutQualityDataForState(
  state: GameState,
  countryKey?: string,
): ScoutQualityData {
  const presenceMultiplier = countryKey
    ? deriveRegionalPresence(state, countryKey).effects.discoveryMultiplier
      * (1 - getForeignScoutingPenalty(state.scout, countryKey))
    : 1;
  return buildScoutQualityData(
    state.scout,
    state.regionalKnowledge,
    countryKey,
    presenceMultiplier || 1,
  );
}
