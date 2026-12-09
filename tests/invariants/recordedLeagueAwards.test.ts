import { expect, it, vi } from "vitest";
import type { GameState, Player, PlayerMatchRating } from "@/engine/core/types";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import { readSeasonRatings } from "@/engine/players/seasonRatings";
import { generateSeasonAwardsData } from "@/engine/core/seasonAwards";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { useGameStore } from "@/stores/gameStore";
import oldSave from "../fixtures/saves/v5-save-record.json";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }), isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0, migrateSaveState: (state: unknown) => state,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined, clear: async () => undefined } },
}));

it("records and reloads public honours across a real final-week simulation", async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Lee", scoutLastName: "Field", scoutAge: 32, specialization: "youth",
    difficulty: "normal", worldSeed: "recorded-season-awards", startingCountry: "england", selectedCountries: ["england"],
    openingMode: "desk", skillAllocations: { playerJudgment: 2, technicalEye: 2, potentialAssessment: 2, psychologicalRead: 2 },
  });
  const career = useGameStore.getState().gameState!;
  const season = career.currentSeason;
  const week = getSeasonLength(career.fixtures, season);
  const [senior, young, bench] = Object.values(career.players);
  const source = Object.values(career.fixtures)[0];
  const state: GameState = {
    ...career, currentWeek: week, schedule: createWeekSchedule(week, season),
    fixtures: { ...career.fixtures }, matchRatings: { ...career.matchRatings },
    players: { ...career.players, [senior.id]: { ...senior, age: 40, position: "CB" },
      [young.id]: { ...young, age: 21 }, [bench.id]: { ...bench, age: 18 } },
  };
  for (let index = 0; index < 6; index++) {
    const id = `awards-recorded-${index}`;
    state.fixtures[id] = { ...source, id, season, week: index + 1, played: true, homeGoals: 3, awayGoals: 1 };
    const rating = (player: Player, score: number, goals: number, minutesPlayed: number): PlayerMatchRating =>
      ({ playerId: player.id, fixtureId: id, rating: score, stats: { goals }, source: "simulated", eventCount: 0, started: true, minutesPlayed });
    state.matchRatings[id] = { [senior.id]: rating(senior, 7.5, 3, 90),
      [young.id]: rating(young, 9.5, 0, 90), [bench.id]: rating(bench, 10, 20, 0) };
  }
  useGameStore.setState({ gameState: state, weekSimulation: null, currentScreen: "calendar" });
  useGameStore.getState().startWeekSimulation();
  await useGameStore.getState().fastForwardWeek();
  const next = useGameStore.getState().gameState!;
  expect(next.currentSeason).toBe(season + 1);
  const awards = next.seasonAwardsData!.leagueAwards;
  const recorded = readSeasonRatings(next.retiredPlayers[senior.id] ?? next.players[senior.id]).find(row => row.season === season)!;
  expect(recorded.goals).toBeGreaterThanOrEqual(18);
  expect(awards.find(row => row.id === "golden-boot")).toMatchObject({ relatedPlayerId: senior.id,
    stat: `${senior.firstName} ${senior.lastName} — ${recorded.goals} goals`, evidenceSource: "recordedSeasonFacts" });
  expect(awards.find(row => row.id === "best-young-player")).toMatchObject({ relatedPlayerId: young.id, stat: expect.stringContaining("(21)") });
  expect(awards.some(row => row.relatedPlayerId === bench.id)).toBe(false);
  expect(migrateSaveState(JSON.parse(JSON.stringify(next))).seasonAwardsData).toEqual(next.seasonAwardsData);
}, 30_000);

it("resolves rating and scoring ties stably and only recognises measured transfers and breakthroughs", () => {
  const base = migrateSaveState(oldSave.state);
  const season = 2;
  const player = (id: string, goals: number, avgRating = 8, appearances = 6) => ({
    id, firstName: "Test", lastName: id, age: 22, seasonRatings: [
      { season, avgRating, goals, appearances, assists: 0, cleanSheets: 0 },
    ],
  } as Player);
  const players = [player("b", 5), player("a", 5), player("thin", 0, 10, 5), player("star", 0, NaN)];
  const previous = { playerId: "b", firstName: "Test", lastName: "b", age: 20, position: "CB" as const, currentAbility: 40,
    marketValue: 10, status: "contracted" as const, movementEventIds: [], performance: { appearances: 6, starts: 6, minutesPlayed: 540,
      appearancesWithoutMinutes: 0, averageRating: 6, goals: 0, assists: 0, cleanSheets: 0 } };
  const past = { season: 1, recordedAfterTotalWeeks: 38, players: [previous], leagues: [], clubs: [] };
  const extraction = (order: Player[], prior = true) => {
    const state: GameState = {
      ...base, currentSeason: 3, players: Object.fromEntries(order.map(row => [row.id, row])), retiredPlayers: {},
      worldHistory: { version: 1, latestRecordedSeason: 2, seasons: [...(prior ? [past] : []), {
        ...past, season: 2, players: [], playerMovementSummaries: [[1, 1, "a", "loanBuyOption", 1, "seller", "buyer", null, 75]],
      }] },
      playerMovementHistory: [
        { id: "loan", type: "loanStart", playerId: "b", week: 1, season, fromClubId: "seller", toClubId: "buyer", fee: 500 },
        { id: "member", type: "permanentTransfer", playerId: "b", week: 1, season, fromClubId: "seller", toClubId: "seller", fee: 800 },
      ],
      discoveryRecords: [{ playerId: "b", discoveredSeason: 2, discoveredWeek: 1, initialCA: 1, careerSnapshots: [], wasWonderkid: false }],
    };
    return generateSeasonAwardsData(state, season).leagueAwards;
  };
  const awards = extraction(players);
  expect(awards).toEqual(extraction([...players].reverse()));
  expect(awards.map(row => [row.id, row.relatedPlayerId])).toEqual([
    ["golden-boot", "a"], ["best-young-player", "a"], ["biggest-transfer", "a"], ["breakthrough-discovery", "b"],
  ]);
  expect(awards[2].stat).toContain("£75");
  expect(awards[3].stat).toContain("6.0 to 8.0");
  expect(extraction(players, false).some(row => row.id === "breakthrough-discovery")).toBe(false);
  expect(extraction([])).toEqual([]);
});
