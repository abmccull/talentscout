import { describe, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { generateSeasonAwardsData, seasonStandingRecord } from "@/engine/core/seasonAwards";
import { closeReputationSeason, openReputationJournal, recordReputationChange } from "@/engine/career/reputationJournal";
import { isPlayerVisibleToScout } from "@/lib/playerResolution";
import { signedStanding } from "@/engine/career/standingDisplay";
import career from "../fixtures/saves/v5-save-record.json";

const base = career.state as unknown as GameState;

describe("recorded season reputation", () => {
  function finish(opening: number, change: number, knownOpening = true) {
    const initial = openReputationJournal({ ...base.scout, reputation: opening }, 2, knownOpening);
    const scout = recordReputationChange(initial, { id: "registration", label: "Player registration", week: 16, season: 2 }, change);
    return closeReputationSeason(scout, 2, 3);
  }

  it("keeps another scout's private report and an unknown roster player out of personal event drilldowns", () => {
    const playerId = "unseen-keeper";
    const player = { id: playerId, firstName: "Alice", lastName: "Field" } as GameState["players"][string];
    const report = { playerId, scoutId: "another-scout" } as GameState["reports"][string];
    const state = { ...base, players: { [playerId]: player }, reports: { foreign: report }, contactIntel: {} };
    expect(isPlayerVisibleToScout(state, playerId)).toBe(false);
    expect(isPlayerVisibleToScout(state, "unknown")).toBe(false);
    expect(isPlayerVisibleToScout({ ...state, reports: { own: { ...report, scoutId: state.scout.id } } }, playerId)).toBe(true);
  });

  it("formats fractional report changes consistently without hiding a boundary", () => {
    expect(signedStanding(0.456789)).toBe("+0.457");
    expect(signedStanding(-0.00001)).toBe("-0.00001");
    expect(signedStanding(0.999999)).toBe("+0.999999");
  });

  it("awards real season growth even if employment review contributed nothing", () => {
    const scout = finish(7.125, 11.375);
    const awards = generateSeasonAwardsData({ ...base, scout, currentSeason: 3, performanceReviews: [] }, 2);
    expect(awards.stats).toMatchObject({ reputationStart: 7.125, reputationEnd: 18.5, reputationChange: 11.375 });
    expect(awards.scoutAwards.some(a => a.id === "rising-star")).toBe(true);
  });

  it("keeps the old closing when later seasons change the scout's standing", () => {
    const scout = finish(25, -4.25);
    const later = recordReputationChange(scout, { id: "later", label: "An unrelated season", week: 1, season: 3 }, 20);
    const awards = generateSeasonAwardsData({ ...base, scout: later, currentSeason: 3 }, 2);
    expect(awards.stats.reputationChange).toBe(-4.25);
    expect(awards.stats.reputationEnd).toBe(20.75);
    expect(awards.scoutAwards.some(a => a.id === "rising-star")).toBe(false);
  });

  it("keeps a legacy opening unknown and measures the following season from the retained closing", () => {
    const scout = finish(5, 15, false);
    const awards = generateSeasonAwardsData({ ...base, scout }, 2);
    expect(awards.stats.reputationStart).toBeUndefined();
    expect(awards.stats.reputationChange).toBeUndefined();
    expect(awards.stats.reputationEnd).toBe(20);
    expect(awards.scoutAwards.some(a => a.id === "rising-star")).toBe(false);
    expect(seasonStandingRecord(scout, 3).reputationStart).toBe(20);
  });
});
