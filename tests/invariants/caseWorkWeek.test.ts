import { expect, it, vi } from "vitest";
import { createWeekSchedule } from "@/engine/core/calendar";
import type { Obligation } from "@/engine/consequences/types";
import { buildCaseWorkActivity } from "@/engine/youth/caseWork";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined } },
}));

it("settles a booked welfare visit through the normal weekly simulation on its deadline", async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Case", scoutLastName: "Scout", scoutAge: 29, specialization: "youth",
    difficulty: "normal", worldSeed: "case-work-normal-week", selectedCountries: ["england"],
    startingCountry: "england", nationality: "English",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const game = useGameStore.getState().gameState!;
  const youth = Object.values(game.unsignedYouth)[0];
  const family = youth.player.lastName + " family";
  const promise: Obligation = {
    id: "welfare-in-season", kind: "welfareUpdate", creditor: { kind: "family", id: youth.player.id },
    debtor: { kind: "scout", id: game.scout.id }, sourceDecisionId: "school-and-relocation",
    status: "active", terms: "a private welfare check", createdAt: { season: 1, week: 1 },
    dueAt: { season: 1, week: 5 },
    metadata: { playerId: youth.player.id, caseId: "case-welfare", actorName: family, familyId: "education-versus-relocation" },
  };
  useGameStore.setState({ activeSession: null, currentScreen: "career", gameState: {
    ...game, currentWeek: 5, openingCase: undefined, activeObservationSession: undefined,
    schedule: createWeekSchedule(5, 1), consequenceState: { ...game.consequenceState, obligations: { [promise.id]: promise } },
  } });
  const activity = buildCaseWorkActivity(promise)!;
  useGameStore.getState().scheduleActivity(activity, 2);
  expect(useGameStore.getState().gameState?.schedule.activities[2]?.caseObligationId).toBe(promise.id);
  useGameStore.getState().startWeekSimulation();
  expect(useGameStore.getState().weekSimulation).toBeTruthy();
  await useGameStore.getState().fastForwardWeek();
  const end = useGameStore.getState().gameState!;
  expect(end.currentWeek).toBe(6);
  expect(end.consequenceState.obligations[promise.id].status).toBe("fulfilled");
  expect(end.inbox.filter(message => message.id === "case-work:" + promise.id)).toHaveLength(1);
}, 90_000);
