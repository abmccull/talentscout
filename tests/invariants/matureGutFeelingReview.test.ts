import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { GameState, GutFeeling } from "@/engine/core/types";
import { getSeasonLength } from "@/engine/core/gameDate";
import type { WorldSeasonHistory } from "@/engine/world/worldHistory";
import { evaluateMatureGutFeelings } from "@/engine/youth/gutFeeling";
import { packArchivedMovement } from "@/engine/world/archivedMovements";
import { readArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import { useGameStore } from "@/stores/gameStore";
import { processWeeklySeasonRollover } from "@/stores/actions/weeklySeasonRollover";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

let career: GameState;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Jo", scoutLastName: "Moss", scoutAge: 30,
    specialization: "youth", difficulty: "normal", worldSeed: "hunch-review",
    startingCountry: "england", selectedCountries: ["england"], openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  career = useGameStore.getState().gameState!;
});

function reviewState(season: number, age: number, achievedAbility: number, appearances: number, signingWeek?: number) {
  const subject = Object.values(career.players)[0];
  const club = Object.values(career.clubs).find((candidate) => career.leagues[candidate.leagueId].tier === 1)!;
  const hunch: GutFeeling = {
    id: "first-look", playerId: subject.id, season: 1, week: 4,
    perceivedTier: "generational", triggerDomain: "technical", reliability: 0.5, narrative: "An early read.",
  };
  const archive: WorldSeasonHistory = {
    season, recordedAfterTotalWeeks: 38 * season,
    players: [{
      playerId: subject.id, firstName: subject.firstName, lastName: subject.lastName,
      age, position: subject.position, currentAbility: achievedAbility, marketValue: subject.marketValue,
      status: "contracted", movementEventIds: [], performance: {
        starts: appearances, minutesPlayed: appearances * 90, appearances, appearancesWithoutMinutes: 0,
        averageRating: 7.5, goals: 0, assists: 0, cleanSheets: 0,
      },
    }],
    clubs: [{ clubId: club.id, leagueId: club.leagueId, reputation: club.reputation,
      budget: club.budget, scoutingPhilosophy: club.scoutingPhilosophy }],
    leagues: [{ leagueId: club.leagueId, country: career.leagues[club.leagueId].country,
      tier: 1, clubCount: 20, playedFixtures: 38 }],
    playerMovementSummaries: signingWeek ? [packArchivedMovement(season, {
      id: `move_${season}_${signingWeek}_23_${subject.id}_youthSigning`, playerId: subject.id,
      type: "youthSigning", week: signingWeek, toClubId: club.id,
    })] : [],
  };
  return { ...career, currentSeason: season + 1, currentWeek: 1, gutFeelings: [hunch], inbox: [],
    worldHistory: { ...career.worldHistory!, version: 1 as const, latestRecordedSeason: season, seasons: [archive] } };
}

describe("retrospective youth hunches", () => {
  it("recognizes achieved senior level past age 21 and records an accurate or missed call exactly once", () => {
    const state = reviewState(3, 22, 185, 21);
    const first = evaluateMatureGutFeelings(state, 3);
    expect(first.gutFeelings[0].wasAccurate).toBe(true);
    expect(first.inbox[0].title).toContain("Vindicated Hunch");
    expect(first.inbox[0].body).toContain("21 senior appearances");
    expect(first.inbox[0].body).not.toMatch(/185|potential ability/i);
    expect(evaluateMatureGutFeelings(first, 3)).toBe(first);
    expect(evaluateMatureGutFeelings(structuredClone(state), 3)).toEqual(first);
    const miss = evaluateMatureGutFeelings(reviewState(3, 22, 85, 21), 3);
    expect(miss.gutFeelings[0].wasAccurate).toBe(false);
    expect(miss.inbox[0].title).toContain("Missed Call");
  });

  it("keeps early, unseen, ungraded, and unsupported hunches open", () => {
    const state = reviewState(2, 18, 182, 10);
    expect(evaluateMatureGutFeelings(state, 2)).toBe(state);
    const low = reviewState(3, 18, 95, 10);
    expect(evaluateMatureGutFeelings(low, 3)).toBe(low);
    const missing = reviewState(3, 22, 185, 0);
    expect(evaluateMatureGutFeelings(missing, 3)).toBe(missing);
    missing.gutFeelings = [{ ...missing.gutFeelings[0], playerId: "unrecorded" },
      { ...missing.gutFeelings[0], id: "ungraded", perceivedTier: undefined }];
    expect(evaluateMatureGutFeelings(missing, 3)).toBe(missing);
  });

  it("delivers the callback through the season transition only for a dated signing after the hunch", () => {
    const previous = reviewState(1, 18, 182, 19, 3);
    expect(evaluateMatureGutFeelings(previous, 1)).toBe(previous);
    const state = reviewState(1, 18, 182, 19, 5);
    const before = { ...career, currentWeek: getSeasonLength(career.fixtures, 1), gutFeelings: state.gutFeelings };
    const after = processWeeklySeasonRollover({
      state, beforeTick: before, sourceState: before, endOfSeasonTriggered: true, predictionAccuracyBonus: 0,
    }).state;
    expect(after.gutFeelings[0].wasAccurate).toBe(true);
    const callbacks = after.inbox.filter((message) => message.id.startsWith("hunch-review-"));
    expect(callbacks).toHaveLength(1);
    expect(callbacks[0]).toMatchObject({ week: 1, season: 2, relatedId: state.gutFeelings[0].playerId });
    expect(callbacks[0].body).toContain("signed for a first- or second-division club");
    expect(callbacks[0].body).not.toContain("19 senior appearances");
  });
});

it("closes the hunch on confirmed retirement even when the record cannot support a verdict", () => {
  const state = reviewState(5, 31, 65, 0);
  const [archived] = state.worldHistory.seasons[0].players;
  state.worldHistory.seasons[0].players[0] = { ...readArchivedPlayerSeason(archived), status: "retired" };
  const first = evaluateMatureGutFeelings(state, 5);
  expect(first.gutFeelings[0].reviewOutcome).toBe("inconclusive");
  expect(first.gutFeelings[0].wasAccurate).toBeUndefined();
  expect(first.inbox).toHaveLength(1);
  expect(evaluateMatureGutFeelings(first, 5)).toBe(first);
});


it("records a missed generational prediction once when every season shows zero senior appearances", () => {
  const state = reviewState(4, 31, 65, 0);
  const finalSeason = state.worldHistory.seasons[0];
  state.worldHistory.seasons = [1, 2, 3, 4].map((season) => ({
    ...finalSeason, season, players: finalSeason.players.map((row) => ({
      ...readArchivedPlayerSeason(row), status: season === 4 ? "retired" : "contracted",
    })),
  }));
  const first = evaluateMatureGutFeelings(state, 4);
  expect(first.gutFeelings[0]).toMatchObject({ reviewOutcome: "missed", wasAccurate: false });
  expect(first.inbox[0].title).toContain("Missed Call");
  expect(evaluateMatureGutFeelings(first, 4)).toBe(first);
});
