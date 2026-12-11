/**
 * Tangible Equipment & Course Tool Unlocks — converts purchased gear and
 * completed coaching/scouting courses from passive % spreadsheets into
 * clickable, active scouting capabilities with real dossier effects.
 *
 * Pure leaf engine module (zero React/store imports).
 */

import type { GameState, Observation, Player, PlayerAttribute } from "../core/types";

export type ScoutingEquipmentToolId =
  | "medical_load_screen"
  | "remote_film_crosscheck"
  | "character_background_check"
  | "showcase_accreditation_pass";

export interface ScoutingEquipmentToolDefinition {
  id: ScoutingEquipmentToolId;
  name: string;
  tagline: string;
  description: string;
  unlockRequirementLabel: string;
  fatigueCost: number;
  passive?: boolean;
  requiresPriorWatch?: boolean;
  unlockEquipmentIds: readonly string[];
  unlockCourseIds: readonly string[];
}

export const SCOUTING_EQUIPMENT_TOOLS: readonly ScoutingEquipmentToolDefinition[] = [
  {
    id: "medical_load_screen",
    name: "Medical & Load Screen",
    tagline: "Reveal exact durability & injury proneness",
    description:
      "Cross-checks workload spikes, strapping history, and soft-tissue red flags to expose true injury proneness before you stake your name.",
    unlockRequirementLabel: "Analysis gear Tier 2+ or Level 2+ Talent ID license",
    fatigueCost: 3,
    unlockEquipmentIds: ["analysis_t2", "analysis_t3", "analysis_t4", "analysis_youth", "analysis_data"],
    unlockCourseIds: ["fa_level_2", "fa_level_3", "uefa_a", "uefa_pro", "data_analytics_fundamentals"],
  },
  {
    id: "remote_film_crosscheck",
    name: "Remote Film Cross-Check",
    tagline: "Desk-based follow-up watch without travelling",
    description:
      "Pulls wide-angle archive footage of a player you've already watched live, logging a fresh video observation that tightens 3 core attribute ranges.",
    unlockRequirementLabel: "Video gear Tier 2+ or Advanced Video Analysis course",
    fatigueCost: 4,
    requiresPriorWatch: true,
    unlockEquipmentIds: ["video_t2", "video_t3", "video_t4", "video_firstTeam", "video_data"],
    unlockCourseIds: ["advanced_video_analysis"],
  },
  {
    id: "character_background_check",
    name: "Character & Background Check",
    tagline: "Reveal hidden professionalism, composure & temperament",
    description:
      "Works discreet academy & grassroots channels to surface a verified read on professionalism, big-match composure, and emotional temperament.",
    unlockRequirementLabel: "Network gear Tier 2+ or Psychological Profiling course",
    fatigueCost: 3,
    unlockEquipmentIds: ["network_t2", "network_t3", "network_t4", "network_firstTeam", "network_regional"],
    unlockCourseIds: ["psychological_profiling", "youth_development_methods"],
  },
  {
    id: "showcase_accreditation_pass",
    name: "Showcase Accreditation Pass",
    tagline: "35% off showcase tournament travel & named rival sightlines",
    description:
      "Accredited pass cuts showcase tournament visit expenses by 35% automatically and surfaces attending rival scouts on tournament brackets.",
    unlockRequirementLabel: "Travel gear Tier 2+ or Cross-Cultural Scouting course",
    fatigueCost: 0,
    passive: true,
    unlockEquipmentIds: ["travel_t2", "travel_t3", "travel_t4", "travel_regional"],
    unlockCourseIds: ["cross_cultural_scouting", "agency_management"],
  },
];

function collectOwnedEquipmentIds(state: Pick<GameState, "finances">): Set<string> {
  const owned = new Set<string>();
  const eq = state.finances?.equipment;
  if (!eq) return owned;
  for (const id of eq.ownedItems ?? []) owned.add(id);
  for (const id of Object.values(eq.loadout ?? {})) {
    if (typeof id === "string" && id) owned.add(id);
  }
  return owned;
}

function collectCompletedCourses(state: Pick<GameState, "finances">): Set<string> {
  return new Set(state.finances?.completedCourses ?? []);
}

export function isScoutingToolUnlocked(
  state: Pick<GameState, "finances">,
  toolId: ScoutingEquipmentToolId,
): boolean {
  const def = SCOUTING_EQUIPMENT_TOOLS.find((t) => t.id === toolId);
  if (!def) return false;
  const ownedGear = collectOwnedEquipmentIds(state);
  if (def.unlockEquipmentIds.some((id) => ownedGear.has(id))) return true;
  const completedCourses = collectCompletedCourses(state);
  if (def.unlockCourseIds.some((id) => completedCourses.has(id))) return true;
  return false;
}

export function hasShowcaseAccreditationPass(state: Pick<GameState, "finances">): boolean {
  return isScoutingToolUnlocked(state, "showcase_accreditation_pass");
}

function resolveTargetPlayer(state: GameState, playerId: string): Player | undefined {
  if (state.players[playerId]) return state.players[playerId];
  for (const y of Object.values(state.unsignedYouth ?? {})) {
    if (y.player.id === playerId || y.id === playerId) return y.player;
  }
  return undefined;
}

export function getEquipmentToolUsageKey(toolId: ScoutingEquipmentToolId, playerId: string): string {
  return `${toolId}:${playerId}`;
}

export interface EquipmentToolExecutionResult {
  ok: boolean;
  reason?: string;
  summary?: string;
  state: GameState;
}

/**
 * Execute one of the active clickable Scouting Equipment Tools on a specific player.
 */
export function executeScoutingEquipmentTool(
  state: GameState,
  toolId: ScoutingEquipmentToolId,
  playerId: string,
): EquipmentToolExecutionResult {
  const def = SCOUTING_EQUIPMENT_TOOLS.find((t) => t.id === toolId);
  if (!def) return { ok: false, reason: "Unknown scouting tool.", state };
  if (def.passive) return { ok: false, reason: `${def.name} applies automatically whenever unlocked.`, state };
  if (!isScoutingToolUnlocked(state, toolId)) {
    return { ok: false, reason: `Unlock via ${def.unlockRequirementLabel}.`, state };
  }

  const player = resolveTargetPlayer(state, playerId);
  if (!player) return { ok: false, reason: "Target player could not be located.", state };

  const usageKey = getEquipmentToolUsageKey(toolId, player.id);
  const prevUsage = state.equipmentToolUsage?.[usageKey];
  if (prevUsage && prevUsage.lastSeason === state.currentSeason) {
    return { ok: false, reason: `${def.name} has already been run on this player this season.`, state };
  }

  const existingObs = Object.values(state.observations).filter((o) => o.playerId === player.id);
  if (def.requiresPriorWatch && existingObs.length < 1) {
    return { ok: false, reason: "Requires at least one prior observation before running remote film.", state };
  }

  if (state.scout.fatigue + def.fatigueCost > 100) {
    return { ok: false, reason: "Scout fatigue is too high to run this assessment right now.", state };
  }

  const obsId = `tool-obs:${toolId}:${player.id}:s${state.currentSeason}w${state.currentWeek}`;
  const readings: Observation["attributeReadings"] = [];
  const notes: string[] = [];
  let summary = "";

  if (toolId === "medical_load_screen") {
    const val = typeof player.attributes?.injuryProneness === "number"
      ? player.attributes.injuryProneness
      : (player.injuryHistory?.injuryProneness ?? 10);
    const riskBand = val >= 15 ? "High chronic load risk" : val >= 11 ? "Moderate workload sensitivity" : "Durable physical profile";
    readings.push({
      attribute: "injuryProneness",
      perceivedValue: val,
      confidence: 0.92,
      observationCount: 1,
      rangeLow: Math.max(1, val - 1),
      rangeHigh: Math.min(20, val + 1),
    });
    notes.push(`Medical & Load Screen: injury proneness ${val}/20 (${riskBand}).`);
    summary = `Medical Screen complete: Injury proneness ${val}/20 — ${riskBand}.`;
  } else if (toolId === "character_background_check") {
    const traits: Array<{ attr: "professionalism" | "bigGameTemperament" | "consistency"; label: string }> = [
      { attr: "professionalism", label: "Professionalism" },
      { attr: "bigGameTemperament", label: "Big-game temperament" },
      { attr: "consistency", label: "Consistency" },
    ];
    const parts: string[] = [];
    for (const t of traits) {
      const val = typeof player.attributes?.[t.attr] === "number" ? player.attributes[t.attr] : 10;
      readings.push({
        attribute: t.attr,
        perceivedValue: val,
        confidence: 0.88,
        observationCount: 1,
        rangeLow: Math.max(1, val - 1),
        rangeHigh: Math.min(20, val + 1),
      });
      parts.push(`${t.label} ${val}/20`);
    }
    notes.push(`Character & Background Check: ${parts.join(" · ")}.`);
    summary = `Background Check complete: ${parts.join(" · ")}.`;
  } else if (toolId === "remote_film_crosscheck") {
    const pos = player.position;
    const picked: PlayerAttribute[] = pos === "GK"
      ? ["positioning", "agility", "composure"]
      : (pos === "CB" || pos === "LB" || pos === "RB")
        ? ["tackling", "defensiveAwareness", "positioning"]
        : (pos === "CDM" || pos === "CM" || pos === "CAM")
          ? ["passing", "firstTouch", "decisionMaking"]
          : ["finishing", "offTheBall", "pace"];
    const parts: string[] = [];
    for (const attr of picked) {
      const val = typeof player.attributes?.[attr] === "number" ? player.attributes[attr] : 10;
      readings.push({
        attribute: attr,
        perceivedValue: val,
        confidence: 0.82,
        observationCount: 1,
        rangeLow: Math.max(1, val - 1),
        rangeHigh: Math.min(20, val + 1),
      });
      parts.push(`${attr} ${val}`);
    }
    notes.push(`Remote Film Cross-Check (${pos} desk review): ${parts.join(", ")}.`);
    summary = `Remote Film Cross-Check logged without travelling (${parts.join(", ")}).`;
  }

  const newObs: Observation = {
    id: obsId,
    playerId: player.id,
    scoutId: state.scout.id,
    week: state.currentWeek,
    season: state.currentSeason,
    context: toolId === "remote_film_crosscheck" ? "videoAnalysis" : "liveMatch",
    attributeReadings: readings,
    notes,
    flaggedMoments: [],
  };

  const nextState: GameState = {
    ...state,
    scout: {
      ...state.scout,
      fatigue: Math.min(100, state.scout.fatigue + def.fatigueCost),
    },
    observations: {
      ...state.observations,
      [obsId]: newObs,
    },
    equipmentToolUsage: {
      ...(state.equipmentToolUsage ?? {}),
      [usageKey]: {
        lastSeason: state.currentSeason,
        lastWeek: state.currentWeek,
        uses: (prevUsage?.uses ?? 0) + 1,
      },
    },
  };

  return { ok: true, summary, state: nextState };
}
