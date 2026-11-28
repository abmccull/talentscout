import { describe, expect, it } from "vitest";
import { applyFixtureResults, createGameCalendarIndex, getSeasonLength, getWeekFixtureIds } from "@/engine/core/gameDate";
import type { Fixture } from "@/engine/core/types";

function fixture(id: string, week: number, season?: number): Fixture {
  return { id, season, week, leagueId: "league", homeClubId: "home", awayClubId: "away", played: false };
}

describe("indexed match weeks", () => {
  it("keeps seeding order for mixed legacy, ID-dated and current fixtures", () => {
    const fixtures = {
      one: fixture("league-s1-w1", 1),
      two: fixture("undated", 1),
      three: fixture("season-two", 1, 2),
      four: fixture("league-s1-late", 46),
    };
    expect(getWeekFixtureIds(fixtures, 1, 1)).toEqual(["one", "two"]);
    expect(getWeekFixtureIds(fixtures, 2, 1)).toEqual(["two", "three"]);
    expect(getSeasonLength(fixtures, 1)).toBe(46);
    const normalized = applyFixtureResults(fixtures, [], 2);
    expect(getWeekFixtureIds(normalized, 1, 1)).toEqual(["one"]);
    expect(normalized.two.season).toBe(2);
    expect(fixtures.two.season).toBeUndefined();
  });

  it("reuses ordinary calendar topology and rebuilds for a new or rescheduled fixture", () => {
    const fixtures = { match: fixture("match", 4, 2) };
    const played = applyFixtureResults(fixtures, [{ ...fixtures.match, played: true }], 2);
    expect(played.match.played).toBe(true);
    expect(fixtures.match.played).toBe(false);
    expect(createGameCalendarIndex(played)).toBe(createGameCalendarIndex(fixtures));
    const changed = applyFixtureResults(played, [fixture("match", 6, 2), fixture("extra", 41, 2)], 2);
    expect(getWeekFixtureIds(changed, 2, 4)).toEqual([]);
    expect(getWeekFixtureIds(changed, 2, 6)).toEqual(["match"]);
    expect(getWeekFixtureIds(changed, 2, 41)).toEqual(["extra"]);
    expect(getSeasonLength(changed, 2)).toBe(41);
    expect(getWeekFixtureIds(played, 2, 4)).toEqual(["match"]);
  });
});
