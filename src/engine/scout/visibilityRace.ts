/**
 * First-Mover vs. Certainty Visibility Race & Direct Rival Counterplay.
 *
 * Gives every prospect an evolving Market Exposure score (0-100):
 *  - Backing a prospect early while Hidden/Whispered pays a significant
 *    First-Mover standing bonus if they succeed — at higher uncertainty risk.
 *  - Waiting for 100% certainty lets exposure climb as rivals & tournaments
 *    surface the player, shrinking originality upside and raising poaching risk.
 *  - Direct Rival Counterplay actions let scouts proactively buy a 3-week
 *    family exclusivity window or counter-pitch clubs with dossier evidence.
 */

import type { GameState } from "../core/types";
import { addGameWeeks, gameDateOrdinal } from "../core/gameDate";
import { applyBalanceTransaction } from "../finance/expenses";
import { getActiveWorldShockModifiers } from "../world/worldShocks";

export type MarketExposureTier =
  | "hidden"
  | "whispered"
  | "trackedByRivals"
  | "publicBuzz";

export interface MarketExposureProfile {
  score: number;
  tier: MarketExposureTier;
  label: string;
  summary: string;
  successMultiplier: number;
  missMultiplier: number;
  exclusivityActive: boolean;
  exclusivityUntilLabel?: string;
  clubPitchBoost: number;
  trackingRivalNames: string[];
}

export const FAST_TRACK_FAMILY_PITCH_COST = 200;
export const FAST_TRACK_FAMILY_PITCH_FATIGUE = 4;
export const COUNTER_PITCH_CLUB_FATIGUE = 5;

export function getMarketExposureTier(score: number): MarketExposureTier {
  if (score < 25) return "hidden";
  if (score < 50) return "whispered";
  if (score < 75) return "trackedByRivals";
  return "publicBuzz";
}

export function getFirstMoverReputationMultiplier(exposureScore: number): {
  successMultiplier: number;
  missMultiplier: number;
  label: string;
  summary: string;
} {
  const tier = getMarketExposureTier(exposureScore);
  switch (tier) {
    case "hidden":
      return {
        successMultiplier: 1.45,
        missMultiplier: 1.25,
        label: "Hidden Gem (+45% First-Mover Credit)",
        summary: "Virtually off rival radars. Moving early earns huge standing if right, but carries heavier error risk.",
      };
    case "whispered":
      return {
        successMultiplier: 1.2,
        missMultiplier: 1.1,
        label: "Whispered (+20% Early-Mover Credit)",
        summary: "Local touchline chatter is starting. Still room to beat rival desks to the table.",
      };
    case "trackedByRivals":
      return {
        successMultiplier: 1.0,
        missMultiplier: 1.0,
        label: "Tracked by Rivals (Standard Credit)",
        summary: "Competing scouts are logging sessions. Waiting longer risks getting poached.",
      };
    case "publicBuzz":
      return {
        successMultiplier: 0.85,
        missMultiplier: 0.9,
        label: "Public Bidding War (-15% Originality)",
        summary: "Everyone knows the name now. Safer consensus call, but reduced discovery credit.",
      };
  }
}

export function getProspectExposureScore(
  state: Pick<GameState, "prospectMarketExposure" | "unsignedYouth" | "rivalScouts">,
  playerId: string,
): number {
  const explicit = state.prospectMarketExposure?.[playerId];
  if (typeof explicit === "number" && Number.isFinite(explicit)) {
    return Math.max(0, Math.min(100, Math.round(explicit)));
  }
  const youth = Object.values(state.unsignedYouth ?? {}).find(
    (u) => u.player.id === playerId || u.id === playerId,
  );
  let base = youth
    ? Math.round(youth.buzzLevel * 0.55 + youth.visibility * 0.45)
    : 45;
  const trackingRivals = Object.values(state.rivalScouts ?? {}).filter(
    (r) => (r.scoutingProgress?.[playerId] ?? 0) > 0,
  ).length;
  base += trackingRivals * 12;
  return Math.max(5, Math.min(100, base));
}

export function isProspectExclusivityActive(
  state: Pick<GameState, "prospectRivalExclusivity" | "currentSeason" | "currentWeek">,
  playerId: string,
): boolean {
  const window = state.prospectRivalExclusivity?.[playerId];
  if (!window) return false;
  const now = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const until = gameDateOrdinal({ season: window.untilSeason, week: window.untilWeek });
  return until >= now;
}

export function getProspectClubPitchBoost(
  state: Pick<GameState, "prospectRivalExclusivity" | "currentSeason" | "currentWeek">,
  playerId: string,
): number {
  if (!isProspectExclusivityActive(state, playerId)) return 0;
  return state.prospectRivalExclusivity?.[playerId]?.clubPitchBoost ?? 0;
}

export function getProspectMarketExposureProfile(
  state: GameState,
  playerId: string,
): MarketExposureProfile {
  const score = getProspectExposureScore(state, playerId);
  const tier = getMarketExposureTier(score);
  const mult = getFirstMoverReputationMultiplier(score);
  const exclusivityActive = isProspectExclusivityActive(state, playerId);
  const excl = state.prospectRivalExclusivity?.[playerId];
  const trackingRivalNames = Object.values(state.rivalScouts ?? {})
    .filter((r) => (r.scoutingProgress?.[playerId] ?? 0) > 0)
    .map((r) => r.name);

  return {
    score,
    tier,
    label: mult.label,
    summary: mult.summary,
    successMultiplier: mult.successMultiplier,
    missMultiplier: mult.missMultiplier,
    exclusivityActive,
    exclusivityUntilLabel: exclusivityActive && excl
      ? `S${excl.untilSeason} W${excl.untilWeek}`
      : undefined,
    clubPitchBoost: exclusivityActive ? (excl?.clubPitchBoost ?? 0) : 0,
    trackingRivalNames,
  };
}

/**
 * Weekly organic market exposure drift.
 * Rivals tracking a prospect push exposure up; active exclusivity cools it down.
 */
export function advanceProspectMarketExposureWeekly(
  state: GameState,
): Record<string, number> {
  const prevExposure = state.prospectMarketExposure ?? {};
  const activeRivals = Object.values(state.rivalScouts ?? {});
  const rivalCountByPlayer = new Map<string, number>();
  for (let i = 0; i < activeRivals.length; i += 1) {
    const progress = activeRivals[i].scoutingProgress;
    if (!progress) continue;
    for (const [pid, val] of Object.entries(progress)) {
      if (val > 0) {
        rivalCountByPlayer.set(pid, (rivalCountByPlayer.get(pid) ?? 0) + 1);
      }
    }
  }
  const watchlistSet = new Set(state.watchlist ?? []);
  const scoutId = state.scout.id;
  const shockDrift = getActiveWorldShockModifiers(state).exposureDriftBonus;

  let next: Record<string, number> | null = null;

  for (const youth of Object.values(state.unsignedYouth ?? {})) {
    if (youth.placed || youth.retired) continue;
    const pid = youth.player.id;
    const existing = prevExposure[pid];
    const rivalTrackers = rivalCountByPlayer.get(pid) ?? 0;
    const trackedByScout =
      existing !== undefined
      || watchlistSet.has(pid)
      || youth.discoveredBy.includes(scoutId);
    if (!trackedByScout && rivalTrackers === 0) continue;

    const prev =
      typeof existing === "number" && Number.isFinite(existing)
        ? Math.max(0, Math.min(100, Math.round(existing)))
        : Math.max(
            5,
            Math.min(
              100,
              Math.round(youth.buzzLevel * 0.55 + youth.visibility * 0.45) + rivalTrackers * 12,
            ),
          );
    const exclusivity = isProspectExclusivityActive(state, pid);
    let delta = 0;
    if (exclusivity) {
      delta = -3;
    } else {
      delta += rivalTrackers * 5 + shockDrift;
      if (youth.buzzLevel >= 55) delta += 3;
      else if (youth.visibility >= 45) delta += 2;
      else if (trackedByScout) delta += 1;
    }
    const updated = Math.max(5, Math.min(100, prev + delta));
    if (updated !== existing) {
      if (!next) next = { ...prevExposure };
      next[pid] = updated;
    }
  }

  return next ?? prevExposure;
}

export interface CounterplayActionResult {
  ok: boolean;
  reason?: string;
  summary?: string;
  state: GameState;
}

/**
 * Counterplay #1: Fast-Track Family Pitch
 * Spends £200 (when independent finances active) + 4 fatigue to lock a 3-week
 * rival exclusivity window and cool market exposure by -15.
 */
export function executeFastTrackFamilyPitch(
  state: GameState,
  playerId: string,
): CounterplayActionResult {
  const observationsCount = Object.values(state.observations).filter(
    (o) => o.playerId === playerId,
  ).length;
  if (observationsCount < 1) {
    return { ok: false, reason: "Log at least one observation before pitching the family.", state };
  }
  if (isProspectExclusivityActive(state, playerId)) {
    return { ok: false, reason: "An active family exclusivity window is already in place.", state };
  }
  const hasIndependentCash = state.scout.careerPath === "independent" && Boolean(state.finances);
  if (hasIndependentCash && state.finances!.balance < FAST_TRACK_FAMILY_PITCH_COST) {
    return { ok: false, reason: `Requires £${FAST_TRACK_FAMILY_PITCH_COST} available cash.`, state };
  }
  if (state.scout.fatigue + FAST_TRACK_FAMILY_PITCH_FATIGUE > 100) {
    return { ok: false, reason: "Scout fatigue is too high to run an extra family meeting.", state };
  }

  const until = addGameWeeks(state.fixtures, { week: state.currentWeek, season: state.currentSeason }, 3);
  const rivalBlockedIds = Object.values(state.rivalScouts ?? {})
    .filter((r) => (r.scoutingProgress?.[playerId] ?? 0) > 0)
    .map((r) => r.id);

  const prevExposure = getProspectExposureScore(state, playerId);
  const nextExposure = Math.max(5, prevExposure - 15);

  const updatedFinances = hasIndependentCash
    ? applyBalanceTransaction(
        state.finances!,
        -FAST_TRACK_FAMILY_PITCH_COST,
        state.currentWeek,
        state.currentSeason,
        "Fast-track family pitch & hospitality",
        `counterplay:family:${playerId}:s${state.currentSeason}w${state.currentWeek}`,
        undefined,
        "operatingCost",
      )
    : state.finances;

  const updatedScout = {
    ...state.scout,
    fatigue: Math.min(100, state.scout.fatigue + FAST_TRACK_FAMILY_PITCH_FATIGUE),
  };

  const prevExcl = state.prospectRivalExclusivity?.[playerId];
  const updatedExclusivity = {
    ...(state.prospectRivalExclusivity ?? {}),
    [playerId]: {
      untilSeason: until.season,
      untilWeek: until.week,
      rivalBlockedIds,
      clubPitchBoost: prevExcl?.clubPitchBoost ?? 0,
    },
  };

  const decisionId = `counterplay:family:${playerId}:s${state.currentSeason}w${state.currentWeek}`;
  const updatedState: GameState = {
    ...state,
    scout: updatedScout,
    finances: updatedFinances,
    prospectMarketExposure: {
      ...(state.prospectMarketExposure ?? {}),
      [playerId]: nextExposure,
    },
    prospectRivalExclusivity: updatedExclusivity,
    consequenceState: {
      ...state.consequenceState,
      facts: {
        ...state.consequenceState.facts,
        [`fact:${decisionId}`]: {
          id: `fact:${decisionId}`,
          kind: "TouchlineEncounterOutcome",
          subject: { kind: "player", id: playerId },
          value: {
            title: "Fast-Track Family Pitch",
            summary: `Secured a 3-week family exclusivity window until S${until.season} W${until.week} and cooled market exposure to ${nextExposure}/100.`,
            optionLabel: "Fast-Track Family Pitch",
          },
          observedAt: { season: state.currentSeason, week: state.currentWeek },
          visibility: "stakeholders",
        },
      },
    },
  };

  return {
    ok: true,
    summary: `3-week family exclusivity locked until S${until.season} W${until.week} · Exposure cooled to ${nextExposure}/100.`,
    state: updatedState,
  };
}

/**
 * Counterplay #2: Counter-Pitch Club with Dossier Evidence
 * Uses >= 2 live observations + 5 fatigue to blunt rival scouting progress (-2)
 * and boost club placement acceptance weight (+12) for 3 weeks.
 */
export function executeCounterPitchClub(
  state: GameState,
  playerId: string,
): CounterplayActionResult {
  const observationsCount = Object.values(state.observations).filter(
    (o) => o.playerId === playerId,
  ).length;
  if (observationsCount < 2) {
    return {
      ok: false,
      reason: "Requires at least 2 logged observations to deliver a verified counter-pitch.",
      state,
    };
  }
  if (state.scout.fatigue + COUNTER_PITCH_CLUB_FATIGUE > 100) {
    return { ok: false, reason: "Scout fatigue is too high for an extra club briefing.", state };
  }
  const existingBoost = getProspectClubPitchBoost(state, playerId);
  if (existingBoost >= 12) {
    return { ok: false, reason: "Your verified counter-pitch is already active for this prospect.", state };
  }

  const until = addGameWeeks(state.fixtures, { week: state.currentWeek, season: state.currentSeason }, 3);

  let rivalsBlunted = 0;
  const updatedRivals = { ...state.rivalScouts };
  for (const rival of Object.values(updatedRivals)) {
    const progress = rival.scoutingProgress?.[playerId] ?? 0;
    if (progress > 0) {
      rivalsBlunted++;
      updatedRivals[rival.id] = {
        ...rival,
        scoutingProgress: {
          ...rival.scoutingProgress,
          [playerId]: Math.max(0, progress - 2),
        },
      };
    }
  }

  const prevExcl = state.prospectRivalExclusivity?.[playerId];
  const updatedExclusivity = {
    ...(state.prospectRivalExclusivity ?? {}),
    [playerId]: {
      untilSeason: prevExcl ? Math.max(prevExcl.untilSeason, until.season) : until.season,
      untilWeek: prevExcl && prevExcl.untilSeason > until.season ? prevExcl.untilWeek : until.week,
      rivalBlockedIds: prevExcl?.rivalBlockedIds ?? [],
      clubPitchBoost: 12,
    },
  };

  const decisionId = `counterplay:club:${playerId}:s${state.currentSeason}w${state.currentWeek}`;
  const updatedState: GameState = {
    ...state,
    scout: {
      ...state.scout,
      fatigue: Math.min(100, state.scout.fatigue + COUNTER_PITCH_CLUB_FATIGUE),
    },
    rivalScouts: updatedRivals,
    prospectRivalExclusivity: updatedExclusivity,
    consequenceState: {
      ...state.consequenceState,
      facts: {
        ...state.consequenceState.facts,
        [`fact:${decisionId}`]: {
          id: `fact:${decisionId}`,
          kind: "TouchlineEncounterOutcome",
          subject: { kind: "player", id: playerId },
          value: {
            title: "Verified Club Counter-Pitch",
            summary: `Delivered multi-watch evidence directly to club decision-makers (+12 club pitch weight; ${rivalsBlunted} rival lead${rivalsBlunted === 1 ? "" : "s"} pushed back).`,
            optionLabel: "Counter-Pitch Club",
          },
          observedAt: { season: state.currentSeason, week: state.currentWeek },
          visibility: "stakeholders",
        },
      },
    },
  };

  return {
    ok: true,
    summary: `Club counter-pitch delivered (+12 acceptance weight; ${rivalsBlunted} rival scout${rivalsBlunted === 1 ? "" : "s"} pushed back).`,
    state: updatedState,
  };
}
