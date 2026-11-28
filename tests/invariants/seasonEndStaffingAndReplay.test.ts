import "fake-indexeddb/auto";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createUnlockRecord } from "@/engine/core/achievementEngine";
import { generateCompletedCareer, generateLegacyProfile } from "@/engine/career/legacy";
import { observePlayerLight } from "@/engine/scout/perception";
import { createRNG } from "@/engine/rng";
import { deriveYouthSeasonCaseReview } from "@/engine/youth/youthSeasonReview";
import { getSeasonLength } from "@/engine/core/gameDate";
import type { GameState, NewGameConfig } from "@/engine/core/types";
import * as experience from "@/lib/playerExperience";
import { useGameStore } from "@/stores/gameStore";
import { processWeeklySeasonRollover } from "@/stores/actions/weeklySeasonRollover";
import { processWeeklySpecializationSystems } from "@/stores/actions/weeklySpecializationSystems";

vi.mock("@/lib/demo", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/demo")>(),
  IS_YOUTH_EARLY_ACCESS: false,
}));

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

const config: NewGameConfig = {
  scoutFirstName: "Morgan", scoutLastName: "Grey", scoutAge: 32,
  worldSeed: "annual-recruitment-regression", specialization: "data", difficulty: "normal",
  skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  selectedCountries: ["england"], startingCountry: "england", openingMode: "desk",
};

function openNextSeason(state: GameState) {
  const finalWeek = getSeasonLength(state.fixtures, state.currentSeason);
  const before = { ...state, currentWeek: finalWeek };
  return processWeeklySeasonRollover({
    sourceState: before, beforeTick: before,
    state: { ...state, currentWeek: 1, currentSeason: state.currentSeason + 1 },
    predictionAccuracyBonus: 0, endOfSeasonTriggered: true,
  }).state;
}

afterEach(() => vi.restoreAllMocks());

describe("season-end case review, staffing, and deterministic career events", () => {
  it("takes a real season-end offer through assignment, payroll, and dismissal", async () => {
    await useGameStore.getState().startNewGame(config);
    const state = openNextSeason(useGameStore.getState().gameState!);
    const candidate = state.pendingAnalystCandidates![0];
    expect(candidate).toBeDefined();
    expect(state.inbox.find(message => message.title === "New Analyst Candidate Available")?.body).toContain(candidate.name);
    const leagueId = Object.keys(state.leagues)[0];
    useGameStore.setState({ gameState: state });
    const { hireDataAnalystAction: hire, dismissDataAnalystAction: dismiss } = useGameStore.getState();
    hire(candidate.id, "missing-league");
    expect(useGameStore.getState().gameState!.dataAnalysts).toHaveLength(0);
    hire(candidate.id, leagueId);
    hire(candidate.id, leagueId);
    const hired = useGameStore.getState().gameState!;
    expect(hired.pendingAnalystCandidates).toEqual([]);
    expect(hired.dataAnalysts).toEqual([{ ...candidate, assignedLeagueId: leagueId }]);

    const settle = (week: GameState) => processWeeklySpecializationSystems({
      state: week, analyticsTeamMeetingsExecuted: 0, predictionAccuracyBonus: 0,
    });
    const paid = settle(hired);
    expect(Object.values(paid.analystReports).some(report => report.analystId === candidate.id)).toBe(true);
    expect(paid.finances!.balance).toBe(hired.finances!.balance - candidate.salary);
    expect(settle(paid).finances!.transactions).toEqual(paid.finances!.transactions);
    useGameStore.setState({ gameState: paid });
    dismiss(candidate.id);
    const dismissed = useGameStore.getState().gameState!;
    expect(dismissed.dataAnalysts).toEqual([]);
    expect(settle({ ...dismissed, currentWeek: dismissed.currentWeek + 1 }).finances).toEqual(paid.finances);
  });

  it("reports the open case question from the just-completed season", async () => {
    await useGameStore.getState().startNewGame({ ...config, specialization: "youth" });
    const state = useGameStore.getState().gameState!;
    const player = Object.values(state.unsignedYouth)[0].player;
    const observation = {
      ...observePlayerLight(createRNG("last-look"), player, state.scout, "schoolMatch", []),
      week: 1,
      season: state.currentSeason,
    };
    const withEvidence = { ...state, observations: { [observation.id]: observation } };
    const review = deriveYouthSeasonCaseReview(withEvidence, state.currentSeason);
    const line = review.caseLines.find(entry => entry.playerId === player.id)!;
    expect(line.line).not.toContain("Built a scouting record this season.");
    const rolled = openNextSeason(withEvidence);
    expect(rolled.inbox.find(message => message.id === "review-s1")?.body).toContain(line.line);
  });

  // This replay builds and hashes two complete careers under different clocks.
  it("replays explicit-seed prologues and career events independently of the profile and wall clock", { timeout: 20_000 }, async () => {
    const seeded = { ...config, specialization: "youth", openingMode: "dynamic" } as const;
    await useGameStore.getState().startNewGame(seeded);
    const first = useGameStore.getState().gameState!;
    const templateId = first.veteranPrologue!.templateId;
    const initialExperience = experience.readPlayerExperience();
    const history = vi.spyOn(experience, "readPlayerExperience").mockReturnValue({
      ...initialExperience, recentVeteranPrologueTemplateIds: [templateId],
    });
    const before = [createUnlockRecord("season-1", 4, 2), generateCompletedCareer(first), generateLegacyProfile(first)];
    vi.spyOn(Date, "now").mockReturnValue(987654321);
    await useGameStore.getState().startNewGame(seeded);
    const second = useGameStore.getState().gameState!;
    expect(history).not.toHaveBeenCalled();
    expect(second.veteranPrologue).toEqual(first.veteranPrologue);
    // Persistence uses wall time for slot ordering and cloud conflict resolution.
    // All nested gameplay records remain part of the digest.
    const digest = (state: GameState) => createHash("sha256")
      .update(JSON.stringify({ ...state, createdAt: 0, lastSaved: 0 })).digest("hex");
    expect(digest(second)).toBe(digest(first));
    expect([createUnlockRecord("season-1", 4, 2), generateCompletedCareer(second), generateLegacyProfile(second)]).toEqual(before);
  });
});
