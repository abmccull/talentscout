/**
 * Hidden Leagues — lower-tier leagues discoverable through regional knowledge.
 *
 * Each hidden league belongs to a country and requires a minimum knowledge
 * level to discover. Once discovered, the scout gains access to a pool of
 * lower-CA players with potentially high PA — the classic "hidden gem" mechanic.
 *
 * Pure module: no React imports, no side effects.
 */

import type { RNG } from "@/engine/rng";
import type { GameState, HiddenLeague, RegionalKnowledge } from "@/engine/core/types";

// =============================================================================
// HIDDEN LEAGUE DEFINITIONS (18 leagues across regions)
// =============================================================================

export const HIDDEN_LEAGUE_DEFINITIONS: HiddenLeague[] = [
  // Europe
  {
    id: "hl_eng_national_league",
    countryId: "england",
    name: "County Grounds Alliance",
    tier: 5,
    discoveryThreshold: 20,
    playerQualityRange: [30, 80],
    talentDensity: 0.06,
  },
  {
    id: "hl_eng_non_league",
    countryId: "england",
    name: "Market Towns District League",
    tier: 7,
    discoveryThreshold: 55,
    playerQualityRange: [15, 55],
    talentDensity: 0.08,
  },
  {
    id: "hl_spa_tercera",
    countryId: "spain",
    name: "Liga de las Sierras",
    tier: 4,
    discoveryThreshold: 25,
    playerQualityRange: [35, 85],
    talentDensity: 0.07,
  },
  {
    id: "hl_fra_national3",
    countryId: "france",
    name: "Championnat des Rives",
    tier: 5,
    discoveryThreshold: 30,
    playerQualityRange: [25, 70],
    talentDensity: 0.05,
  },
  {
    id: "hl_ger_regionalliga",
    countryId: "germany",
    name: "Mittelgebirgsstaffel",
    tier: 4,
    discoveryThreshold: 20,
    playerQualityRange: [40, 90],
    talentDensity: 0.06,
  },

  // Americas
  {
    id: "hl_can_great_lakes",
    countryId: "canada",
    name: "Great Lakes District Circuit",
    tier: 5,
    discoveryThreshold: 30,
    playerQualityRange: [30, 75],
    talentDensity: 0.05,
  },
  {
    id: "hl_bra_serie_d",
    countryId: "brazil",
    name: "Circuito das Serras do Sul",
    tier: 4,
    discoveryThreshold: 25,
    playerQualityRange: [30, 85],
    talentDensity: 0.10,
  },
  {
    id: "hl_arg_primera_b_metro",
    countryId: "argentina",
    name: "Liga de los Puertos del Sur",
    tier: 3,
    discoveryThreshold: 20,
    playerQualityRange: [40, 90],
    talentDensity: 0.09,
  },
  {
    id: "hl_usa_ohio_valley",
    countryId: "usa",
    name: "Ohio Valley District League",
    tier: 3,
    discoveryThreshold: 25,
    playerQualityRange: [30, 75],
    talentDensity: 0.07,
  },
  {
    id: "hl_mex_liga_expansion",
    countryId: "mexico",
    name: "Liga de los Valles del Centro",
    tier: 3,
    discoveryThreshold: 20,
    playerQualityRange: [35, 85],
    talentDensity: 0.06,
  },

  // Africa
  {
    id: "hl_cmr_plateaux",
    countryId: "cameroon",
    name: "Ligue des Plateaux de l’Ouest",
    tier: 4,
    discoveryThreshold: 35,
    playerQualityRange: [25, 70],
    talentDensity: 0.06,
  },
  {
    id: "hl_nga_npl",
    countryId: "nigeria",
    name: "Delta Towns Football Circuit",
    tier: 3,
    discoveryThreshold: 30,
    playerQualityRange: [20, 70],
    talentDensity: 0.12,
  },
  {
    id: "hl_gha_division_two",
    countryId: "ghana",
    name: "Volta Districts League",
    tier: 3,
    discoveryThreshold: 25,
    playerQualityRange: [20, 65],
    talentDensity: 0.11,
  },
  {
    id: "hl_sen_ligue2",
    countryId: "senegal",
    name: "Championnat des Rives du Saloum",
    tier: 3,
    discoveryThreshold: 30,
    playerQualityRange: [20, 60],
    talentDensity: 0.10,
  },
  {
    id: "hl_egy_second_division",
    countryId: "egypt",
    name: "Nile Delta Towns League",
    tier: 3,
    discoveryThreshold: 25,
    playerQualityRange: [25, 70],
    talentDensity: 0.06,
  },

  // Asia and Oceania
  {
    id: "hl_aus_tablelands",
    countryId: "australia",
    name: "Southern Tablelands Circuit",
    tier: 3,
    discoveryThreshold: 20,
    playerQualityRange: [35, 85],
    talentDensity: 0.08,
  },
  {
    id: "hl_kor_inland_valley",
    countryId: "southkorea",
    name: "Inland Valley Counties League",
    tier: 3,
    discoveryThreshold: 25,
    playerQualityRange: [30, 80],
    talentDensity: 0.07,
  },
  {
    id: "hl_jpn_j3",
    countryId: "japan",
    name: "Inland Sea District League",
    tier: 3,
    discoveryThreshold: 20,
    playerQualityRange: [35, 80],
    talentDensity: 0.05,
  },
];

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Get all hidden leagues for a given country.
 */
export function getHiddenLeaguesForCountry(countryId: string): HiddenLeague[] {
  return HIDDEN_LEAGUE_DEFINITIONS.filter((l) => l.countryId === countryId);
}

/**
 * Attempt to discover a hidden league in a country based on knowledge level.
 *
 * Discovery is probabilistic: the chance scales with how far the knowledge
 * level exceeds the league's discovery threshold.
 *
 * @returns The discovered league, or null if no discovery occurred.
 */
export function discoverHiddenLeague(
  rng: RNG,
  knowledge: RegionalKnowledge,
  countryId: string,
): HiddenLeague | null {
  const candidates = HIDDEN_LEAGUE_DEFINITIONS.filter(
    (l) =>
      l.countryId === countryId &&
      l.discoveryThreshold <= knowledge.knowledgeLevel &&
      !knowledge.discoveredLeagues.includes(l.id),
  );

  if (candidates.length === 0) return null;

  // Sort by threshold ascending (easiest first) for weighted discovery
  const sorted = [...candidates].sort(
    (a, b) => a.discoveryThreshold - b.discoveryThreshold,
  );

  for (const league of sorted) {
    // Discovery chance: 5% base + 1% per point above threshold, capped at 30%
    const excess = knowledge.knowledgeLevel - league.discoveryThreshold;
    const chance = Math.min(0.30, 0.05 + excess * 0.01);
    if (rng.next() < chance) {
      return league;
    }
  }

  return null;
}

/**
 * Get all hidden leagues discovered by the scout across all countries.
 */
export function getAllDiscoveredHiddenLeagues(
  state: GameState,
): HiddenLeague[] {
  const discoveredIds = new Set<string>();
  for (const knowledge of Object.values(state.regionalKnowledge ?? {})) {
    for (const id of knowledge.discoveredLeagues) {
      discoveredIds.add(id);
    }
  }
  return HIDDEN_LEAGUE_DEFINITIONS.filter((l) => discoveredIds.has(l.id));
}

/**
 * Get undiscovered hidden leagues for a given country, sorted by threshold.
 */
export function getUndiscoveredHiddenLeagues(
  knowledge: RegionalKnowledge | undefined,
  countryId: string,
): HiddenLeague[] {
  const discovered = new Set(knowledge?.discoveredLeagues ?? []);
  return HIDDEN_LEAGUE_DEFINITIONS
    .filter((l) => l.countryId === countryId && !discovered.has(l.id))
    .sort((a, b) => a.discoveryThreshold - b.discoveryThreshold);
}
