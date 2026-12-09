import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Fixture, GameState } from "@/engine/core/types";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

const store = useGameStore.getState;
let initial: GameState;
let fixture: Fixture;

beforeAll(async () => {
  await store().startNewGame({
    scoutFirstName: "Casey",
    scoutLastName: "Ward",
    scoutAge: 32,
    worldSeed: "standing-fixture-week",
    specialization: "youth",
    difficulty: "normal",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    selectedCountries: ["england"],
    startingCountry: "england",
    openingMode: "desk",
  });
  initial = store().gameState!;
  const candidate = Object.values(initial.fixtures).find(entry =>
    !entry.continentalHostCountry && getAttendableFixture(initial, entry.id));
  expect(candidate).toBeDefined();
  fixture = candidate!;
}, 30_000);

afterEach(() => useGameStore.setState({
  gameState: null,
  activeMatch: null,
  weekSimulation: null,
  activeSession: null,
}));

function seedFixtureWeek() {
  const gameState = structuredClone(initial);
  gameState.scout.primarySpecialization = "firstTeam";
  gameState.schedule.activities = Array(7).fill(null);
  gameState.schedule.activities[1] = {
    type: "attendMatch", slots: 1, targetId: fixture.id, description: "Match coverage",
  };
  useGameStore.setState({ gameState, currentScreen: "calendar" });
}

describe("standing fixture instructions", () => {
  it("settles the booked fixture and advances through the ordinary world transaction", async () => {
    seedFixtureWeek();
    await store().batchAdvance(1);
    expect(store().weeklyTransactionError).toBeNull();
    expect(store().activeMatch).toBeNull();
    expect(store().batchSummary?.weeksAdvanced).toBe(1);
    expect(store().gameState?.currentWeek).toBe(initial.currentWeek + 1);
    expect(store().gameState?.fixtures[fixture.id].played).toBe(true);
  }, 30_000);

  it("pauses the same batch at an explicitly personal fixture", async () => {
    seedFixtureWeek();
    store().setPersonalVisit(1, true);
    await store().batchAdvance(1);
    expect(store().batchSummary?.weeksAdvanced).toBe(0);
    expect(store().gameState?.currentWeek).toBe(initial.currentWeek);
    expect(store().activeMatch?.fixtureId).toBe(fixture.id);
    expect(store().currentScreen).toBe("match");
  }, 30_000);

  it("delegates the whole booking and preserves the manual default for old saves", () => {
    seedFixtureWeek();
    const state = store().gameState!;
    const legacyBooking = { ...state.schedule.activities[1]!, slots: 2 };
    state.schedule.activities[1] = legacyBooking;
    state.schedule.activities[2] = legacyBooking;
    const preferences = () => store().gameState!.schedule.activities.slice(1, 3).map(slot => slot?.attendPersonally);

    expect(store().getPendingMatches()).toEqual([fixture.id]);
    expect(store().getPendingMatches(true)).toEqual([]);
    store().setPersonalVisit(2, false);
    expect(preferences()).toEqual([false, false]);
    expect(store().getPendingMatches()).toEqual([]);
    expect(store().getPendingMatches(true)).toEqual([]);
    store().setPersonalVisit(1, true);
    expect(preferences()).toEqual([true, true]);
    expect(store().getPendingMatches()).toEqual([fixture.id]);
    expect(store().getPendingMatches(true)).toEqual([fixture.id]);
  });
});
