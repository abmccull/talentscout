import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CountryPopup } from "@/components/game/CountryPopup";
import type { GameState, ScoutEmploymentContract } from "@/engine/core/types";
import { createWeekSchedule, processCompletedWeek } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import { createRNG } from "@/engine/rng";
import { getAccessibleFixtures, isScoutAbroad } from "@/engine/world/travel";
import { useGameStore } from "@/stores/gameStore";
import { runHeadlessWeeklyTransaction } from "@/stores/actions/weeklyHeadlessTransaction";
import { processInternationalTravelLifecycle } from "@/stores/actions/weeklySimulationSupport";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  migrateFreeAgentGeography: () => undefined,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined } },
}));

const state = () => useGameStore.getState().gameState!;
const book = () => useGameStore.getState().bookInternationalTravel("japan", { duration: 2 });
let initial: GameState;
let contract: ScoutEmploymentContract;

function advance(current: GameState): GameState {
  return runHeadlessWeeklyTransaction({
    gameState: current,
    isLoaded: true,
    currentScreen: "dashboard",
    tutorial: { completedSequences: [], visitedScreens: [], dismissedHints: [], discoveredFeatures: [] },
    weekSimulation: { dayResults: [], currentDay: 7, pendingWorldTick: true },
  }).patch.gameState!;
}

beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    worldSeed: "travel-funding", scoutFirstName: "Travel", scoutLastName: "Scout", scoutAge: 29,
    specialization: "youth", difficulty: "normal", startingCountry: "england",
    selectedCountries: ["england", "japan"],
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  initial = state();
  const clubId = Object.values(initial.clubs).find((club) => initial.leagues[club.leagueId]?.country === "england")?.id
    ?? Object.keys(initial.clubs)[0];
  contract = {
    id: "travel-contract", clubId, tier: 3, role: "Scout", startSeason: 1, endSeason: 3,
    status: "active", weeklySalary: 500, signingBonus: 0, severanceWeeks: 4, performanceBonusRate: 0.1,
    educationBudget: 750, travelBudget: 251,
    objectives: { reportsPerSeason: 12, minimumAverageQuality: 50, successfulRecommendations: 1 },
  };
}, 30_000);

beforeEach(() => {
  const copy = structuredClone(initial);
  useGameStore.setState({
    gameState: {
      ...copy,
      schedule: createWeekSchedule(copy.currentWeek, copy.currentSeason),
      scout: { ...copy.scout, careerPath: "club", careerTier: 3, currentClubId: contract.clubId, employmentContract: contract },
      finances: { ...copy.finances!, balance: 10_000, careerPath: "club" },
    },
    weekSimulation: null,
  });
});

describe("international travel execution and fare settlement", () => {
  it("cannot refund a booked flight by removing it from a locked calendar", () => {
    expect(book()).toBe(true);
    const booked = state();
    const slot = booked.schedule.activities.findIndex(activity => activity?.type === "internationalTravel");
    expect(slot).toBeGreaterThanOrEqual(0);
    for (const locked of [
      { ...booked, finances: { ...booked.finances!, bankruptcyRecoveryCooldown: 2 } },
      { ...booked, completedScenarioIds: ["the_last_season"] },
      { ...booked, schedule: { ...booked.schedule, completed: true } },
    ]) {
      useGameStore.setState({ gameState: locked });
      useGameStore.getState().unscheduleActivity(slot);
      expect(state()).toBe(locked);
      expect(state().scout.travelBooking).toBe(booked.scout.travelBooking);
      expect(state().finances!.balance).toBe(booked.finances!.balance);
    }
  });

  it.each([0, 1])("cancels the full block from slot %i and credits each payer once", (slot) => {
    expect(book()).toBe(true);
    const booked = state();
    const booking = booked.scout.travelBooking!;
    expect(booking.cost).toBeGreaterThan(contract.travelBudget!);
    expect(booking.employerPaid).toBe(contract.travelBudget);
    expect(booked.finances!.balance).toBe(10_000 - booking.cost + booking.employerPaid!);
    expect(booked.scout.employmentContract!.travelBudget).toBe(0);
    expect(booked.schedule.activities[slot]?.instanceId).toBe(booking.activityInstanceId);

    useGameStore.getState().unscheduleActivity(slot);
    const cancelled = state();
    const clubRefund = Math.floor(booking.employerPaid! / 2);
    expect(cancelled.scout.employmentContract!.travelBudget).toBe(clubRefund);
    expect(cancelled.finances!.balance).toBe(booked.finances!.balance + Math.floor(booking.cost / 2) - clubRefund);
    expect(cancelled.scout.travelBooking).toBeUndefined();
    expect(cancelled.schedule.activities.every((activity) => activity === null)).toBe(true);
    useGameStore.getState().unscheduleActivity(1 - slot);
    expect(state().finances).toEqual(cancelled.finances);
  });

  it("cannot depart on a discarded, partial, completed, or unrelated travel block", () => {
    expect(book()).toBe(true);
    const booked = state();
    const { schedule, scout } = booked;
    const missing = createWeekSchedule(booked.currentWeek, booked.currentSeason);
    for (const bad of [
      missing, { ...schedule, completed: true },
      { ...schedule, activities: schedule.activities.map((a, day) => day === 1 ? null : a) },
      { ...schedule, activities: schedule.activities.map((a) => a && { ...a, instanceId: "different-booking" }) },
    ]) {
      const result = processCompletedWeek(bad, scout, createRNG("travel-execution"));
      expect(result.bookedTravelExecuted).toBeFalsy();
    }
    const advanced = advance({ ...booked, schedule: missing });
    expect(advanced.currentWeek).toBe(booked.currentWeek + 1);
    expect(advanced.scout.travelBooking).toBeUndefined();
    expect(advanced.scout.employmentContract!.travelBudget).toBe(Math.floor(contract.travelBudget! / 2));
  }, 30_000);

  it("arrives only after paid travel executes and returns in the next season", () => {
    const start = state();
    const lastWeek = getSeasonLength(start.fixtures, start.currentSeason);
    const week = lastWeek - 1;
    useGameStore.setState({ gameState: { ...start, currentWeek: week, schedule: createWeekSchedule(week, start.currentSeason) } });
    expect(book()).toBe(true);
    const booked = state();
    const season = start.currentSeason;
    expect(booked.scout.travelBooking).toMatchObject({ departureSeason: season, departureWeek: lastWeek, returnSeason: season + 1, returnWeek: 2 });
    expect(isScoutAbroad(booked.scout, lastWeek, season)).toBe(false);
    const away = advance(booked);
    expect(isScoutAbroad(away.scout, lastWeek, season)).toBe(true);
    expect(isScoutAbroad(away.scout, lastWeek, season + 1)).toBe(false);
    const stillAway = advance(away);
    expect([stillAway.currentSeason, stillAway.currentWeek]).toEqual([season + 1, 1]);
    expect(isScoutAbroad(stillAway.scout, 1, season + 1)).toBe(true);
    expect(advance(stillAway).scout.travelBooking).toBeUndefined();
  }, 60_000);

  it("grants foreign fixture access only after departure and only for that season", () => {
    expect(book()).toBe(true);
    const booked = state();
    const fixture = Object.values(booked.fixtures)[0];
    const territory = Object.values(booked.territories).find((t) => t.leagueIds.length > 0)!;
    const fixtures = {
      home: { ...fixture, week: 2, season: 1, played: false, leagueId: "local" },
      abroad: { ...fixture, week: 2, season: 1, played: false, leagueId: "away" },
      old: { ...fixture, week: 2, season: 2, played: false, leagueId: "away" },
    };
    const territories = {
      home: { ...territory, countryKey: "england", leagueIds: ["local"] },
      abroad: { ...territory, countryKey: "japan", leagueIds: ["away"] },
    };
    expect(getAccessibleFixtures(booked.scout, 2, fixtures, territories, 1)).toEqual(["home"]);
    const away = processInternationalTravelLifecycle({ ...booked, currentWeek: 2 }, true);
    expect(getAccessibleFixtures(away.scout, 2, fixtures, territories, 1)).toEqual(["abroad"]);
  });

  it("allows a fully covered fare at zero cash and rejects insufficient split funding atomically", () => {
    const start = state();
    const poor = { ...start, finances: { ...start.finances!, balance: 0 } };
    useGameStore.setState({ gameState: poor });
    expect(book()).toBe(false);
    expect(state()).toBe(poor);
    useGameStore.setState({ gameState: { ...poor, scout: { ...poor.scout, employmentContract: { ...contract, travelBudget: 10_000 } } } });
    expect(book()).toBe(true);
    expect(state().finances).toEqual(poor.finances);
    expect(state().scout.employmentContract!.travelBudget).toBe(10_000 - state().scout.travelBooking!.cost);
  });

  it("keeps introductory contacts and assignment credit behind actual departure", () => {
    const start = state();
    const assignment = {
      id: "japan-trip", country: "japan", region: "East Asia", type: "scoutingMission" as const,
      description: "Observe a local competition", weekAvailable: start.currentWeek, duration: 2, reputationReward: 3,
    };
    useGameStore.setState({ gameState: { ...start, internationalAssignments: [assignment] } });
    expect(useGameStore.getState().bookInternationalTravel("japan", { assignmentId: assignment.id })).toBe(true);
    expect(state().contacts).toBe(start.contacts);
    useGameStore.getState().unscheduleActivity(1);
    expect(state().contacts).toBe(start.contacts);
    expect(state().activeInternationalAssignment).toBeNull();
    expect(state().internationalAssignments.map((offer) => offer.id)).toEqual([assignment.id]);
    expect(state().internationalAssignmentHistory).toEqual(start.internationalAssignmentHistory);
    expect(useGameStore.getState().bookInternationalTravel("japan", { assignmentId: assignment.id })).toBe(true);
    const away = processInternationalTravelLifecycle({ ...state(), currentWeek: start.currentWeek + 1 }, true);
    expect(away.activeInternationalAssignment?.id).toBe(assignment.id);
    expect(away.contacts[`assignment-liaison-${assignment.id}`]?.country).toBe("japan");
  });

  it("shows the payer split, season change, and an enabled booking in the destination dossier", () => {
    const html = renderToStaticMarkup(createElement(CountryPopup, {
      countryKey: "japan", countryName: "Japan", continent: "asia", familiarity: 0,
      reputation: undefined, leagueCount: 1, clubCount: 8, isHome: false, isCurrentLocation: false,
      activeBooking: undefined, travelCost: 1_000, travelSlots: 2, travelDuration: 2, scheduleHasCapacity: true,
      currentWeek: 37, currentSeason: 1, seasonLength: 38, scoutBalance: 200, employerTravelBudget: 800,
      position: { x: 30, y: 60 }, containerRect: { width: 1280, height: 800 }, justBooked: false,
      travelPosture: "assignmentFirst", onTravelPostureChange: vi.fn(), onBookTravel: vi.fn(), onClose: vi.fn(),
    }));
    expect(html).toContain("Club allowance £800 · Your share £200");
    expect(html).toContain("S1 Wk 38–S2 Wk 2");
    expect(html).toContain("Book Travel");
    expect(html).not.toContain("Insufficient Funds");
  });

  it("rejects employer funds from another club, an expired contract, or an independent scout", () => {
    const start = state();
    for (const scout of [
      { ...start.scout, currentClubId: "other-club" },
      { ...start.scout, employmentContract: { ...contract, status: "expired" as const } },
      { ...start.scout, careerPath: "independent" as const },
    ]) {
      const current = { ...start, finances: { ...start.finances!, balance: 0 }, scout };
      useGameStore.setState({ gameState: current });
      expect(book()).toBe(false);
      expect(state()).toBe(current);
    }
  });
});
