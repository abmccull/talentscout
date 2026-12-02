import { beforeAll, describe, expect, it, vi } from "vitest";
import type { GameDate, GameState } from "@/engine/core/types";
import type { AgencyPlacementAgreement } from "@/engine/core/types/agencyPlacement";
import { closeAgencySolvency } from "@/engine/finance/agencySolvency";
import { processDistress } from "@/engine/finance/distress";
import { takeLoan } from "@/engine/finance/loans";
import { hasRepresentedCareerCompletionState, isCareerPlayEnded } from "@/engine/career/legacy";
import { createWeekSchedule } from "@/engine/core/calendar";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { useGameStore } from "@/stores/gameStore";
import { runHeadlessWeeklyTransaction } from "@/stores/actions/weeklyHeadlessTransaction";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined } },
}));

let initial: GameState;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    worldSeed: "agency-solvency", scoutFirstName: "Cash", scoutLastName: "Scout", scoutAge: 29,
    specialization: "youth", difficulty: "normal", startingCountry: "england", selectedCountries: ["england"],
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const game = useGameStore.getState().gameState!;
  initial = { ...game, scout: { ...game.scout, careerPath: "independent" }, finances: { ...game.finances!, careerPath: "independent" } };
}, 30_000);

function close(state: GameState, balance: number, next: GameDate = { season: state.currentSeason, week: state.currentWeek + 1 }) {
  return closeAgencySolvency(state, {
    ...state, currentSeason: next.season, currentWeek: next.week, finances: { ...state.finances!, balance },
    schedule: createWeekSchedule(next.week, next.season),
  });
}
function week(state: GameState) {
  return runHeadlessWeeklyTransaction({
    gameState: state, isLoaded: true, currentScreen: "calendar",
    tutorial: { completedSequences: [], visitedScreens: [], dismissedHints: [], discoveredFeatures: [] },
    weekSimulation: { dayResults: [], currentDay: 7, pendingWorldTick: true },
  }).patch.gameState!;
}
function threeCloses() {
  return close(close(close(initial, -10_001), -10_002), -10_003);
}
function pendingReceipt(state: GameState, funded: boolean): GameState {
  const club = Object.values(state.clubs)[0];
  const player = Object.values(state.players).find(item => item.clubId === club.id)!;
  const signed = { season: initial.currentSeason, week: initial.currentWeek };
  const agreement: AgencyPlacementAgreement = {
    id: "placed", sourceId: "intro", quoteId: "quote", movementId: "signed", clubId: club.id,
    playerId: player.id, choice: "guaranteed", pathway: "firstTeam", label: "Guaranteed registration",
    quoted: signed, signed, clauses: [{ id: "reg", kind: "registration", status: "earned",
      amount: 8_000, progress: 1, earnedAmount: 8_000, earnedDate: signed, windowSeasons: 1, evidenceIds: ["signed"] }],
  };
  return { ...state, clubs: { ...state.clubs, [club.id]: { ...club, budget: funded ? 1_000_000 : 0, scoutingBudget: funded ? 25_000 : 0 } },
    finances: { ...state.finances!, balance: -13_000, agencyPlacementAgreements: [agreement] } };
}
describe("independent agency weekly solvency", () => {
  it("uses exact dates and amounts, rejects repeated or stale closes, and resets at the inclusive floor", () => {
    const first = close(initial, -10_000.01);
    expect(first.finances?.agencySolvency?.closes).toHaveLength(1);
    expect(closeAgencySolvency(initial, first)).toBe(first);
    const reset = close(threeCloses(), -10_000);
    expect(reset.finances?.agencySolvency).toMatchObject({ status: "cleared", closes: [] });
    expect(closeAgencySolvency(initial, reset)).toBe(reset);
    expect(close(reset, -20_000).finances?.agencySolvency?.closes).toHaveLength(1);
    const gap = { ...first, currentWeek: first.currentWeek + 3 };
    expect(close(gap, -20_000).finances?.agencySolvency?.closes).toHaveLength(1);
  });
  it("carries a dated warning across a season rollover and save migration; employment clears it", () => {
    const boundary = { ...initial, currentWeek: 38 };
    const next = close(boundary, -12_000, { season: boundary.currentSeason + 1, week: 1 });
    const saved = migrateSaveState(JSON.parse(JSON.stringify(next)));
    expect(close(saved, -12_000).finances?.agencySolvency?.closes).toHaveLength(2);
    const employed = { ...next, scout: { ...next.scout, careerPath: "club" as const } };
    expect(close(employed, -20_000).finances?.agencySolvency?.status).toBe("cleared");
    const club = { ...initial, scout: { ...initial.scout, careerPath: "club" as const } };
    expect(close(club, -20_000).finances?.agencySolvency).toBeUndefined();
  });
  it("preserves the ordinary discharge for a shallower prolonged deficit", () => {
    const trouble = { ...initial.finances!, balance: -9_500, weeksInDistress: 12, distressLevel: "critical" as const };
    expect(processDistress(trouble, initial.scout, 12, 1).finances.balance).toBe(250);
    expect(processDistress({ ...trouble, balance: -10_001 }, initial.scout, 12, 1).finances.balance).toBe(-10_001);
  });
  it("allows actual last-week emergency credit to reset the streak", () => {
    const state = threeCloses();
    const loan = takeLoan({ ...state.finances!, balance: -10_040 }, "emergency", 250, state.currentWeek, state.currentSeason, 1);
    expect(loan).not.toBeNull();
    expect(close(state, loan!.balance).finances?.agencySolvency?.status).toBe("cleared");
  });
  it("counts four consecutive normal simulation weeks from an unversioned career without discharging a deep deficit", () => {
    let state = { ...initial, finances: { ...initial.finances!, balance: -40_000, weeksInDistress: 12, distressLevel: "critical" as const } } as GameState;
    for (let count = 1; count <= 4; count++) {
      state = week(state);
      expect(state.finances?.agencySolvency?.closes).toHaveLength(count);
      expect(state.finances?.agencySolvency?.status).toBe(count < 4 ? "atRisk" : "bankrupt");
      expect(state.finances!.balance).toBeLessThan(-10_000);
    }
    expect(state.inbox.filter(message => message.title === "Agency insolvency warning")).toHaveLength(3);
    expect(state.inbox.filter(message => message.title === "Agency declared bankrupt")).toHaveLength(1);
    expect(state.finances!.transactions.some(tx => tx.description.includes("debt discharge"))).toBe(false);
  }, 40_000);
  it("credits an actual same-week player fee before testing the limit; an unfunded fee cannot rescue the agency", async () => {
    const danger = threeCloses();
    const paid = week(pendingReceipt(danger, true));
    expect(paid.finances?.agencyPlacementAgreements?.[0].clauses[0].status).toBe("paid");
    expect(paid.finances?.agencySolvency?.status).toBe("cleared");
    const failed = week(pendingReceipt(danger, false));
    expect(failed.finances?.agencyPlacementAgreements?.[0].clauses[0].status).toBe("earned");
    const final = migrateSaveState(JSON.parse(JSON.stringify(failed)));
    expect(final.finances?.agencySolvency).toMatchObject({ status: "bankrupt", lastReviewed: { season: danger.currentSeason, week: danger.currentWeek } });
    expect(final.finances?.agencySolvency?.closes).toHaveLength(4);
    expect(final.finances!.balance).toBeLessThan(-10_000);
    expect(isCareerPlayEnded(final)).toBe(true);
    expect(hasRepresentedCareerCompletionState(final)).toBe(false);
    expect(final.reports).toEqual(failed.reports);
    expect(final.finances?.agencyPlacementAgreements).toEqual(failed.finances?.agencyPlacementAgreements);
    useGameStore.setState({ gameState: final, currentScreen: "dashboard", weekSimulation: null, batchSummary: null });
    const actions = useGameStore.getState();
    actions.requestWeekAdvance();
    actions.startWeekSimulation();
    expect(useGameStore.getState().weekSimulation).toBeNull();
    useGameStore.setState({ weekSimulation: { currentDay: 7, dayResults: [], pendingWorldTick: true } });
    actions.advanceWeek();
    await actions.advanceWeekAsync();
    await actions.advanceDay();
    await actions.fastForwardWeek();
    await actions.batchAdvance(8);
    expect(useGameStore.getState().gameState).toBe(final);
    expect(useGameStore.getState().batchSummary).toBeNull();
  }, 40_000);
});
