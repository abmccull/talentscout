import type { GameState } from "@/engine/core/types";
import { getSeasonLength } from "@/engine/core/gameDate";
import { englandLeagueClubCounts, englandReleaseWeeks } from "../../scripts/release-calendar-receipt.mjs";

type CalendarState = Pick<GameState, "currentSeason" | "currentWeek" | "totalWeeksPlayed" | "fixtures" | "leagues">;

/** The fresh England certification career follows four full leagues through 46 rounds. */
export function admitEnglandReleaseCalendar(initial: CalendarState, seasons: number) {
  const leagueClubCounts = Object.values(initial.leagues)
    .filter(league => league.country === "England" && league.coverageTier !== "abstract" && league.coverageTier !== "contactOnly")
    .sort((a, b) => a.tier - b.tier)
    .map(league => new Set(league.clubIds).size);
  if (leagueClubCounts.length !== englandLeagueClubCounts.length
    || leagueClubCounts.some((count, index) => count !== englandLeagueClubCounts[index])) {
    throw new Error("Release calendar requires the four built-in English leagues");
  }
  const maxCanonicalTicks = seasons * englandReleaseWeeks;
  if (seasons < 1 || !Number.isSafeInteger(seasons) || !Number.isSafeInteger(maxCanonicalTicks)) {
    throw new Error("Invalid England release calendar duration");
  }
  function assertDate(state: CalendarState, completed: number) {
    const season = 1 + Math.floor(completed / englandReleaseWeeks);
    const week = 1 + completed % englandReleaseWeeks;
    if (!Number.isSafeInteger(completed) || completed < 0 || completed > maxCanonicalTicks
      || state.currentSeason !== season || state.currentWeek !== week || state.totalWeeksPlayed !== completed) {
      throw new Error(`Release calendar expected S${season} W${week} after ${completed} weekly advances, got S${state.currentSeason} W${state.currentWeek} (${state.totalWeeksPlayed} weeks)`);
    }
    if (week === 1 && getSeasonLength(state.fixtures, season) !== englandReleaseWeeks) {
      throw new Error(`Release calendar requires ${englandReleaseWeeks} fixture weeks in season ${season}`);
    }
  }
  assertDate(initial, 0);
  return {
    receipt: { kind: "fresh-builtin-england-v1", leagueClubCounts, weeksPerSeason: englandReleaseWeeks, maxCanonicalTicks },
    assertDate,
    assertComplete(state: CalendarState, completed: number) {
      if (completed !== maxCanonicalTicks) throw new Error(`Release calendar ended after ${completed} of ${maxCanonicalTicks} weeks`);
      assertDate(state, completed);
    },
  };
}
