import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { createWeekSchedule } from "@/engine/core/calendar";
import { advanceWeek, processWeeklyTick } from "@/engine/core/gameLoop";
import type { DisciplinaryRecord, Fixture, PlayerMatchRating } from "@/engine/core/types";
import { createRNG } from "@/engine/rng";
import { isPackedSeasonRating, readSeasonRatings } from "@/engine/players/seasonRatings";
import { archivedPlayerSeasonId, readArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import { useGameStore } from "@/stores/gameStore";
import { processWeeklySeasonRollover } from "@/stores/actions/weeklySeasonRollover";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

it("closes player and archive totals from played matches before fixture retention", async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Season", scoutLastName: "Recorder", scoutAge: 28,
    specialization: "youth", difficulty: "normal", worldSeed: "closing-season-ledger",
    selectedCountries: ["england"], nationality: "English", startingCountry: "england",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const career = useGameStore.getState().gameState!;
  const template = Object.values(career.fixtures)[0];
  const [playerId, unusedPlayerId] = career.clubs[template.homeClubId].playerIds;
  const fixture = (id: string, week: number, played: boolean, season = 1): Fixture =>
    ({ ...template, id, week, played, season });
  const rating = (fixtureId: string, value: number, stats: PlayerMatchRating["stats"]): PlayerMatchRating =>
    ({ playerId, fixtureId, rating: value, stats, started: true, eventCount: 1, source: "simulated" });
  const closing = fixture("closing", 38, false);
  const state = {
    ...career, currentWeek: 38, schedule: createWeekSchedule(38, 1), watchlist: [playerId, unusedPlayerId],
    playedFixtures: ["pinned"],
    fixtures: {
      earlier: fixture("earlier", 1, true), pinned: fixture("pinned", 2, true), closing,
      unplayed: fixture("unplayed", 2, false), wrong: fixture("wrong", 2, true, 3),
    },
    matchRatings: {
      earlier: { [playerId]: rating("earlier", 7, { goals: 2 }) },
      pinned: { [playerId]: rating("pinned", 6.1, { assists: 1 }) },
      orphan: { [playerId]: rating("orphan", 10, { goals: 15 }) },
      unplayed: { [playerId]: rating("unplayed", 10, { goals: 15 }) },
      wrong: { [playerId]: rating("wrong", 10, { goals: 15 }) },
    },
  };
  const tick = processWeeklyTick(state, createRNG("closing-season-final-match"));
  expect(tick.endOfSeasonTriggered).toBe(true);
  const finalMatch = tick.fixturesPlayed.find((played) => played.id === closing.id)!;
  expect(finalMatch).toBeDefined();
  const closingCard: DisciplinaryRecord = {
    playerId, season: 1, yellowCards: 0, redCards: 1, suspensionWeeksRemaining: 2,
    cardHistory: [{ playerId, type: "red", fixtureId: closing.id, minute: 90, reason: "violentConduct" }],
  };
  const backgroundId = career.clubs[template.awayClubId].playerIds[0];
  const backgroundCard = { ...closingCard, playerId: backgroundId, suspensionWeeksRemaining: 0,
    cardHistory: closingCard.cardHistory.map(card => ({ ...card, playerId: backgroundId })) };
  const closed = advanceWeek(state, {
    ...tick, updatedDisciplinaryRecords: { [playerId]: closingCard, [backgroundId]: backgroundCard }, fixturesPlayed: [{
      ...finalMatch, playerRatings: {
        [playerId]: { ...rating("closing", 8.2, { goals: 1, assists: 2, cleanSheet: true }), started: false, minutesPlayed: 25 },
        [unusedPlayerId]: { ...rating("closing", 10, { goals: 9 }), playerId: unusedPlayerId, started: false, minutesPlayed: 0 },
      },
    }],
  });
  const result = processWeeklySeasonRollover({
    state: closed, beforeTick: state, sourceState: state, endOfSeasonTriggered: true, predictionAccuracyBonus: 0,
  }).state;
  expect(closed.fixtures.earlier).toBeUndefined();
  expect(closed.fixtures.pinned).toBeDefined();
  const totals = { appearances: 3, goals: 3, assists: 3, cleanSheets: 1 };
  const archive = result.worldHistory!.seasons[0].players.find((row) => archivedPlayerSeasonId(row) === playerId);
  expect(archive && readArchivedPlayerSeason(archive).performance).toMatchObject({ ...totals, averageRating: 7.1 });
  const expected = [{ ...totals, season: 1, avgRating: 7.1 }];
  expect(isPackedSeasonRating(result.players[playerId].seasonRatings[0])).toBe(true);
  expect(readSeasonRatings(result.players[playerId])).toEqual(expected);
  expect(readSeasonRatings(closed.players[playerId])).toEqual(expected);
  expect(result.players[unusedPlayerId].seasonRatings).toEqual([]);
  expect(closed.disciplinaryRecords[playerId]).toEqual({
    ...closingCard, season: 2, yellowCards: 0, redCards: 0, cardHistory: [],
  });
  expect(closed.players[playerId].disciplinaryRecord).toEqual(closingCard);
  expect(closed.disciplinaryRecords[backgroundId]).toBeUndefined();
  expect(closed.players[backgroundId].disciplinaryRecord).toBeUndefined();
}, 60_000);
