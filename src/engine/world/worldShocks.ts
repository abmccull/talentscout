/**
 * Seed-Defining World History Shocks — structural football-world shifts rolled
 * deterministically at career start and Season 3 mid-career pivot so every
 * playthrough faces a meaningfully different economy, youth landscape, and
 * rival environment.
 *
 * Pure leaf engine module (imports only core types & rng).
 */

import type { Club, GameState, InboxMessage } from "../core/types";
import { createRNG } from "../rng";

export type WorldShockId =
  | "club_administration_firesale"
  | "regional_golden_generation"
  | "work_permit_tightening"
  | "lower_league_takeover_surge"
  | "rival_super_agency_consolidation"
  | "category_one_academy_overhaul"
  | "lower_league_broadcast_windfall"
  | "grassroots_funding_squeeze"
  | "tactical_pressing_wave"
  | "continental_scout_raid";

export interface WorldShockEffects {
  /** Multiplier on regional youth intake volume & talent (default 1.0). */
  youthIntakeMultiplier: number;
  /** Multiplier on transfer valuations & fees (default 1.0). */
  transferPriceMultiplier: number;
  /** Multiplier on field/tournament scouting costs (default 1.0). */
  scoutingCostMultiplier: number;
  /** Multiplier on rival scouting pressure & aggression (default 1.0). */
  rivalAggressionMultiplier: number;
  /** Flat weekly exposure drift bonus on tracked prospects (default 0). */
  exposureDriftBonus: number;
}

export interface WorldShockRecord {
  id: WorldShockId;
  phase: "opening" | "midCareer";
  seasonStarted: number;
  seasonEnds: number;
  title: string;
  headline: string;
  description: string;
  strategicImplication: string;
  affectedClubIds?: string[];
  affectedClubNames?: string[];
  effects: WorldShockEffects;
}

interface WorldShockTemplate {
  id: WorldShockId;
  title: string;
  headline: string;
  description: (clubNames: string[]) => string;
  strategicImplication: string;
  durationSeasons: number;
  clubMutation?: "firesale" | "takeover";
  effects: WorldShockEffects;
}

export const WORLD_SHOCK_CATALOG: readonly WorldShockTemplate[] = [
  {
    id: "club_administration_firesale",
    title: "Administration Fire Sale",
    headline: "Top-flight financial distress triggers discounted youth exits",
    description: (clubs) =>
      clubs.length > 0
        ? `${clubs.join(" and ")} entered emergency cost restructuring, slashing transfer budgets by 45% and flooding the market with discounted talent.`
        : "Emergency club cost restructuring has slashed top-flight budgets and pushed transfer valuations sharply lower.",
    strategicImplication: "Transfer valuations drop (-16%). Prime window for bargain placements and nimble independent desks.",
    durationSeasons: 3,
    clubMutation: "firesale",
    effects: {
      youthIntakeMultiplier: 1.05,
      transferPriceMultiplier: 0.84,
      scoutingCostMultiplier: 0.95,
      rivalAggressionMultiplier: 0.95,
      exposureDriftBonus: 0,
    },
  },
  {
    id: "regional_golden_generation",
    title: "Regional Golden Generation",
    headline: "Unusually deep youth cohort emerges across domestic pitches",
    description: () =>
      "Grassroots academies and school leagues are reporting their strongest age cohort in a decade, producing wave after wave of high-ceiling teenagers.",
    strategicImplication: "Youth intake surges (+35%). Broad early scanning pays huge dividends before rivals isolate the stars.",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 1.35,
      transferPriceMultiplier: 1.04,
      scoutingCostMultiplier: 1.0,
      rivalAggressionMultiplier: 1.08,
      exposureDriftBonus: 2,
    },
  },
  {
    id: "work_permit_tightening",
    title: "Cross-Border Permit Tightening",
    headline: "New work-permit points rules squeeze foreign signings",
    description: () =>
      "Stricter registration rules have raised the cost and friction of overseas transfers, driving clubs back toward domestic youth pipelines.",
    strategicImplication: "Transfer fees climb (+18%), domestic scouting costs drop (-10%), and homegrown youth placements carry premium value.",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 1.15,
      transferPriceMultiplier: 1.18,
      scoutingCostMultiplier: 0.9,
      rivalAggressionMultiplier: 1.05,
      exposureDriftBonus: 1,
    },
  },
  {
    id: "lower_league_takeover_surge",
    title: "Lower-League Takeover Boom",
    headline: "Fresh ownership money floods lower-division recruitment",
    description: (clubs) =>
      clubs.length > 0
        ? `Ambitious consortium takeovers at ${clubs.join(", ")} injected £1.5M+ into recruitment budgets, heating up bidding for emerging players.`
        : "Consortium takeovers across lower divisions have injected aggressive recruitment budgets into the market.",
    strategicImplication: "Market prices inflate (+14%) and rival scouts turn bolder (+15%). Lock family exclusivity early.",
    durationSeasons: 3,
    clubMutation: "takeover",
    effects: {
      youthIntakeMultiplier: 1.0,
      transferPriceMultiplier: 1.14,
      scoutingCostMultiplier: 1.05,
      rivalAggressionMultiplier: 1.15,
      exposureDriftBonus: 2,
    },
  },
  {
    id: "rival_super_agency_consolidation",
    title: "Super-Agency Consolidation",
    headline: "Competing scouting syndicates merge into an aggressive bloc",
    description: () =>
      "Two regional scouting agencies have pooled contacts and funding, accelerating how quickly prospects get spotted and pitched.",
    strategicImplication: "Rival aggression spikes (+25%) and exposure climbs faster (+3/wk). First-Mover timing and Counterplay are vital.",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 1.0,
      transferPriceMultiplier: 1.06,
      scoutingCostMultiplier: 1.05,
      rivalAggressionMultiplier: 1.25,
      exposureDriftBonus: 3,
    },
  },
  {
    id: "category_one_academy_overhaul",
    title: "National Academy Overhaul",
    headline: "League-wide coaching standards elevate academy development",
    description: () =>
      "A national coaching curriculum overhaul has upgraded youth coaching facilities and opened subsidized scouting access at accredited grounds.",
    strategicImplication: "Youth intake climbs (+25%) and scouting costs drop (-15%). High-volume field observation shines.",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 1.25,
      transferPriceMultiplier: 1.0,
      scoutingCostMultiplier: 0.85,
      rivalAggressionMultiplier: 1.0,
      exposureDriftBonus: 0,
    },
  },
  {
    id: "lower_league_broadcast_windfall",
    title: "Grassroots Broadcast Windfall",
    headline: "Streaming deal puts regional fixtures in front of every desk",
    description: () =>
      "A new domestic streaming package broadcasts regional youth and lower-league matches weekly, boosting club revenues while shrinking hidden-gem windows.",
    strategicImplication: "Scouting costs dip (-10%) and transfer prices rise (+12%), but prospect buzz spreads rapidly (+2/wk).",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 1.08,
      transferPriceMultiplier: 1.12,
      scoutingCostMultiplier: 0.9,
      rivalAggressionMultiplier: 1.1,
      exposureDriftBonus: 2,
    },
  },
  {
    id: "grassroots_funding_squeeze",
    title: "Grassroots Funding Squeeze",
    headline: "Municipal pitch cuts shrink raw local talent supply",
    description: () =>
      "Council budget cuts have closed community training hubs, making reliable grassroots talent scarcer and travel logistics pricier.",
    strategicImplication: "Youth intake tightens (-18%) and travel costs edge up (+12%). Discipline, networks, and medical checks protect thin margins.",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 0.82,
      transferPriceMultiplier: 1.08,
      scoutingCostMultiplier: 1.12,
      rivalAggressionMultiplier: 0.92,
      exposureDriftBonus: -1,
    },
  },
  {
    id: "tactical_pressing_wave",
    title: "Continental Pressing Revolution",
    headline: "High-tempo tactical shift reshapes club recruitment priorities",
    description: () =>
      "Managers across the pyramid are adopting relentless pressing structures, driving premiums for athletic, resilient players who survive heavy minutes.",
    strategicImplication: "Transfer fees tick up (+10%) with slightly deeper youth intake (+10%). Medical & durability screens pay off.",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 1.1,
      transferPriceMultiplier: 1.1,
      scoutingCostMultiplier: 1.0,
      rivalAggressionMultiplier: 1.05,
      exposureDriftBonus: 1,
    },
  },
  {
    id: "continental_scout_raid",
    title: "Continental Scout Raid",
    headline: "Foreign recruitment desks swarm domestic showcase tournaments",
    description: () =>
      "Major continental clubs have stationed full-time scouts at domestic youth cups, creating intense urgency around breakout teenagers.",
    strategicImplication: "Rival aggression rises (+20%) and showcase buzz escalates fast (+3/wk). Move early or lock exclusivity.",
    durationSeasons: 3,
    effects: {
      youthIntakeMultiplier: 1.0,
      transferPriceMultiplier: 0.92,
      scoutingCostMultiplier: 1.04,
      rivalAggressionMultiplier: 1.2,
      exposureDriftBonus: 3,
    },
  },
];

const NEUTRAL_SHOCK_MODIFIERS: WorldShockEffects = {
  youthIntakeMultiplier: 1,
  transferPriceMultiplier: 1,
  scoutingCostMultiplier: 1,
  rivalAggressionMultiplier: 1,
  exposureDriftBonus: 0,
};

/**
 * Deterministically roll a structural World History Shock for either career start
 * ("opening") or Season 3 rollover ("midCareer"), applying concrete club budget
 * mutations when applicable.
 */
export function rollWorldShock(
  state: Pick<GameState, "seed" | "currentSeason" | "currentWeek" | "clubs" | "worldShocks">,
  phase: "opening" | "midCareer",
): {
  shock: WorldShockRecord;
  updatedClubs: Record<string, Club>;
  inboxMessage: InboxMessage;
} {
  const existingIds = new Set((state.worldShocks ?? []).map((s) => s.id));
  const candidates = WORLD_SHOCK_CATALOG.filter((t) => !existingIds.has(t.id));
  const pool = candidates.length > 0 ? candidates : WORLD_SHOCK_CATALOG;
  const rng = createRNG(`${state.seed}:world-shock:${phase}:s${state.currentSeason}`);
  const template = rng.pick([...pool]);

  const updatedClubs: Record<string, Club> = { ...state.clubs };
  const affectedClubIds: string[] = [];
  const affectedClubNames: string[] = [];

  const allClubs = Object.values(updatedClubs);
  if (template.clubMutation === "firesale" && allClubs.length > 0) {
    const richClubs = [...allClubs]
      .sort((a, b) => b.budget - a.budget || a.id.localeCompare(b.id))
      .slice(0, 6);
    const chosen = rng.shuffle(richClubs).slice(0, 2);
    for (const c of chosen) {
      updatedClubs[c.id] = {
        ...c,
        budget: Math.max(50_000, Math.round(c.budget * 0.55)),
        ...(c.annualRecruitmentBudget !== undefined
          ? { annualRecruitmentBudget: Math.max(25_000, Math.round(c.annualRecruitmentBudget * 0.55)) }
          : {}),
      };
      affectedClubIds.push(c.id);
      affectedClubNames.push(c.name);
    }
  } else if (template.clubMutation === "takeover" && allClubs.length > 0) {
    const lowerClubs = [...allClubs]
      .sort((a, b) => a.reputation - b.reputation || a.id.localeCompare(b.id))
      .slice(0, 8);
    const chosen = rng.shuffle(lowerClubs).slice(0, 3);
    for (const c of chosen) {
      updatedClubs[c.id] = {
        ...c,
        budget: c.budget + 1_500_000,
        ...(c.annualRecruitmentBudget !== undefined
          ? { annualRecruitmentBudget: c.annualRecruitmentBudget + 750_000 }
          : {}),
      };
      affectedClubIds.push(c.id);
      affectedClubNames.push(c.name);
    }
  }

  const description = template.description(affectedClubNames);
  const shock: WorldShockRecord = {
    id: template.id,
    phase,
    seasonStarted: state.currentSeason,
    seasonEnds: state.currentSeason + template.durationSeasons - 1,
    title: template.title,
    headline: template.headline,
    description,
    strategicImplication: template.strategicImplication,
    affectedClubIds: affectedClubIds.length > 0 ? affectedClubIds : undefined,
    affectedClubNames: affectedClubNames.length > 0 ? affectedClubNames : undefined,
    effects: { ...template.effects },
  };

  const inboxMessage: InboxMessage = {
    id: `world-shock:${phase}:s${state.currentSeason}:${template.id}`,
    week: Math.max(1, state.currentWeek),
    season: state.currentSeason,
    type: "news",
    title: `World History Shock: ${shock.title}`,
    body: `${shock.description} ${shock.strategicImplication}`,
    read: false,
    actionRequired: false,
  };

  return { shock, updatedClubs, inboxMessage };
}

/**
 * Aggregate live multipliers from all currently active World History Shocks.
 */
export function getActiveWorldShockModifiers(
  state: Partial<Pick<GameState, "worldShocks" | "currentSeason">> | undefined,
): WorldShockEffects & { activeShocks: WorldShockRecord[] } {
  const season = state?.currentSeason ?? 1;
  const activeShocks = (state?.worldShocks ?? []).filter(
    (s) => season >= s.seasonStarted && season <= s.seasonEnds,
  );
  if (activeShocks.length === 0) {
    return { ...NEUTRAL_SHOCK_MODIFIERS, activeShocks: [] };
  }

  let youthIntakeMultiplier = 1;
  let transferPriceMultiplier = 1;
  let scoutingCostMultiplier = 1;
  let rivalAggressionMultiplier = 1;
  let exposureDriftBonus = 0;

  for (const shock of activeShocks) {
    youthIntakeMultiplier *= shock.effects.youthIntakeMultiplier;
    transferPriceMultiplier *= shock.effects.transferPriceMultiplier;
    scoutingCostMultiplier *= shock.effects.scoutingCostMultiplier;
    rivalAggressionMultiplier *= shock.effects.rivalAggressionMultiplier;
    exposureDriftBonus += shock.effects.exposureDriftBonus;
  }

  return {
    youthIntakeMultiplier: Math.max(0.65, Math.min(1.7, Math.round(youthIntakeMultiplier * 100) / 100)),
    transferPriceMultiplier: Math.max(0.7, Math.min(1.5, Math.round(transferPriceMultiplier * 100) / 100)),
    scoutingCostMultiplier: Math.max(0.75, Math.min(1.4, Math.round(scoutingCostMultiplier * 100) / 100)),
    rivalAggressionMultiplier: Math.max(0.75, Math.min(1.5, Math.round(rivalAggressionMultiplier * 100) / 100)),
    exposureDriftBonus: Math.max(-3, Math.min(5, exposureDriftBonus)),
    activeShocks,
  };
}
