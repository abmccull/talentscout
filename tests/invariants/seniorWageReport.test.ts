import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { createRNG } from "@/engine/rng";
import { observePlayerLight } from "@/engine/scout/perception";
import type { Player, SeniorReportFiling } from "@/engine/core/types";
import { loadGame, saveGame } from "@/lib/db";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/demo", async (original) => ({
  ...await original<typeof import("@/lib/demo")>(), IS_YOUTH_EARLY_ACCESS: false,
}));

it("files, preserves and clears an authored senior wage estimate through normal reports, revisions and native saves", async () => {
  const desk = useGameStore.getState;
  await desk().startNewGame({
    scoutFirstName: "Ellis", scoutLastName: "Martin", scoutAge: 30, specialization: "firstTeam",
    difficulty: "normal", selectedCountries: ["england"], startingCountry: "england", worldSeed: "senior-wage-report",
    openingMode: "desk", skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const world = desk().gameState!;
  const [first, other] = Object.values(world.players).filter(player => player.age >= 18 && world.clubs[player.clubId]);
  function watch(player: Player, week: number) {
    const state = desk().gameState!;
    const observation = { ...observePlayerLight(createRNG(player.id + week), player, state.scout, "trainingGround", []),
      id: player.id + "-watch-" + week, season: state.currentSeason, week, sourceSessionId: player.id + "-session-" + week };
    useGameStore.setState({ gameState: { ...state, currentWeek: week, observations: { ...state.observations, [observation.id]: observation } } });
    desk().startReport(player.id);
  }
  function file(input?: SeniorReportFiling) {
    desk().submitReport("note", "Received on the turn under pressure.", [], [], undefined, undefined, input);
  }
  const reportsFor = (player: Player) => Object.values(desk().gameState!.reports).filter(r => r.playerId === player.id)
    .sort((a, b) => a.submittedWeek - b.submittedWeek);

  watch(first, 1);
  for (const amount of [0, -10, 2.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    file({ estimatedWeeklyWage: amount });
  }
  expect(reportsFor(first)).toHaveLength(0);
  file({ estimatedWeeklyWage: 1350 });
  file({ estimatedWeeklyWage: 9000 });
  expect(reportsFor(first).map(r => r.estimatedWeeklyWage)).toEqual([1350]);
  await saveGame(1, "Senior scouting dossier", desk().gameState!);
  desk().loadGame((await loadGame(1))!);
  expect(reportsFor(first)[0].estimatedWeeklyWage).toBe(1350);

  watch(other, 2);
  file();
  expect(reportsFor(other)[0]).not.toHaveProperty("estimatedWeeklyWage");
  watch(first, 3);
  file();
  watch(first, 4);
  file({ estimatedWeeklyWage: 1650 });
  watch(first, 5);
  file({ estimatedWeeklyWage: null, action: "pass" });
  const revisions = reportsFor(first);
  expect(revisions.map(r => r.estimatedWeeklyWage)).toEqual([1350, 1350, 1650, undefined]);
  expect(revisions[3]).toMatchObject({ supersedesReportId: revisions[2].id, recommendedAction: "pass" });
  expect(revisions[3]).not.toHaveProperty("estimatedWeeklyWage");
  await saveGame(1, "Revised dossier", desk().gameState!);
  desk().loadGame((await loadGame(1))!);
  expect(reportsFor(first)).toEqual(revisions);
}, 30_000);
