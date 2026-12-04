import type { GameDate, GameState } from "../core/types";
import type { BackingOption } from "../core/types/prospectBacking";
import { buildClubAffordabilityContext, assessClubAffordabilityFromContext } from "../finance/clubEconomics";

export interface CircularPayroll {
  date: GameDate;
  lower: number;
  upperExclusive?: number;
  estimate?: number;
  comparison: "noRoom" | "covered" | "uncertain" | "above" | "unknown";
}

/** Published brackets are deliberately broader than a club's private spending limit. */
const thresholds = [1, 500, 2_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000];

/** Options are the owner's reachable destinations and their shareable filed reports. */
export function backingCircularPayroll(state: GameState, options: readonly BackingOption[]): Record<string, CircularPayroll> {
  const advertised = options.filter(o => o.advertisedPosition === o.position && !o.market.reply && state.clubs[o.clubId]);
  if (!advertised.length) return {};
  // One pass over contracts for every advertised club on this desk, including wages paid to loaned-out players.
  const clubs = Object.fromEntries(advertised.map(o => [o.clubId, state.clubs[o.clubId]]));
  const context = buildClubAffordabilityContext(clubs, state.players, state);
  const date = { season: state.currentSeason, week: state.currentWeek };
  const published: Record<string, CircularPayroll> = {};
  for (const o of advertised) {
    const { remainingWeeklyHeadroom } = assessClubAffordabilityFromContext(context[o.clubId], {});
    const upperExclusive = thresholds.find(value => value > remainingWeeklyHeadroom);
    const lower = thresholds.findLast(value => value <= remainingWeeklyHeadroom) ?? 0;
    const report = o.reportId ? state.reports[o.reportId] : undefined;
    const wage = report?.scoutId === state.scout.id ? report.estimatedWeeklyWage : undefined;
    const estimate = wage !== undefined && Number.isFinite(wage) && wage > 0 ? wage : undefined;
    let comparison: CircularPayroll["comparison"] = "unknown";
    if (!lower) comparison = "noRoom";
    else if (estimate !== undefined) {
      if (estimate <= lower) comparison = "covered";
      else if (upperExclusive !== undefined && estimate >= upperExclusive) comparison = "above";
      else comparison = "uncertain";
    }
    published[o.clubId] = { date, lower, upperExclusive, estimate, comparison };
  }
  return published;
}
