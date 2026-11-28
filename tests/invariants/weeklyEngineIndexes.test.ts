import { describe, expect, it } from "vitest";
import { applyFixtureResults, createGameCalendarIndex, getSeasonLength, getWeekFixtureIds } from "@/engine/core/gameDate";
import type { Club, Fixture, Player, Position } from "@/engine/core/types";
import { transferPositionCoverage } from "@/engine/transfers/squadContext";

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

  it("ignores unscheduled legacy matches when calculating season length", () => {
    const fixtures = { pending: fixture("pending", Number.NaN) };
    expect(getSeasonLength(fixtures, 1)).toBe(38);
    expect(getSeasonLength(fixtures)).toBe(38);
    expect(getWeekFixtureIds(fixtures, 1, 1)).toEqual([]);
  });
});

describe("indexed squad depth", () => {
  const member = (id: string, position: Position, secondaryPositions: Position[] = []) =>
    ({ id, position, secondaryPositions }) as Player;

  it("excludes every occurrence of the assessed player and preserves roster order when adding partial positions", () => {
    const players = {
      one: member("one", "CAM", ["CM", "CM"]),
      two: member("two", "CM", ["CAM"]),
      three: member("three", "CM", ["CM"]),
    };
    const club = { playerIds: ["one", "two", "one", "missing", "three"] } as Club;
    expect(transferPositionCoverage(players.three, club, players)).toBe(0.35 + 1 + 0.35);
    expect(transferPositionCoverage(players.one, club, players)).toBe(0.35);
    expect(transferPositionCoverage(member("other", "CM"), club, players)).toBe(0.35 + 1 + 0.35 + 1);
    const changed = { ...players, one: member("one", "CAM") };
    expect(transferPositionCoverage(players.three, club, changed)).toBe(1);
    expect(transferPositionCoverage(players.three, { ...club, playerIds: ["one", "three"] }, players)).toBe(0.35);
  });
});
