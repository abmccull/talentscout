import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import golden from "../fixtures/saves/v5-save-record.json";

const loadObservationRuntime = vi.hoisted(() => vi.fn());
const loadStrategicActivities = vi.hoisted(() => vi.fn());
const loadMatchPhases = vi.hoisted(() => vi.fn());
const loadWeeklyActions = vi.hoisted(() => vi.fn());
vi.mock("@/stores/actions/weeklyActions", async (importOriginal) => {
  loadWeeklyActions();
  return importOriginal<typeof import("@/stores/actions/weeklyActions")>();
});
vi.mock("@/engine/match/phases", async (importOriginal) => {
  loadMatchPhases();
  return importOriginal<typeof import("@/engine/match/phases")>();
});
vi.mock("@/engine/observation/quickInteraction", async (importOriginal) => {
  loadStrategicActivities();
  return importOriginal<typeof import("@/engine/observation/quickInteraction")>();
});
vi.mock("@/stores/actions/observationRuntime", async (importOriginal) => {
  loadObservationRuntime();
  return importOriginal<typeof import("@/stores/actions/observationRuntime")>();
});

it("resumes a save from the menu and starts a synchronous investigation on the same career", async () => {
  const { useMenuGameStore } = await import("@/stores/gameStoreCore");
  useMenuGameStore.getState().loadGame(golden.state);
  const menuSnapshot = useMenuGameStore.getState();
  expect(menuSnapshot.gameState?.scout.id).toBe(golden.state.scout.id);
  expect(loadObservationRuntime).not.toHaveBeenCalled();
  expect(loadStrategicActivities).not.toHaveBeenCalled();
  expect(loadMatchPhases).not.toHaveBeenCalled();
  expect(loadWeeklyActions).not.toHaveBeenCalled();

  const { useGameStore } = await import("@/stores/gameStore");
  expect(loadObservationRuntime).toHaveBeenCalledOnce();
  expect(loadStrategicActivities).toHaveBeenCalledOnce();
  expect(loadMatchPhases).toHaveBeenCalledOnce();
  expect(loadWeeklyActions).toHaveBeenCalledOnce();
  expect(useGameStore).toBe(useMenuGameStore);
  expect(useGameStore.getState()).toBe(menuSnapshot);

  useGameStore.getState().startObservationSession("parentCoachMeeting", [
    { playerId: "lead", name: "Ari Prospect", position: "CM" },
  ], "lead");
  const { currentScreen, activeSession } = useMenuGameStore.getState();
  expect(currentScreen).toBe("observation");
  expect(activeSession?.mode).toBe("investigation");
  expect(activeSession?.phases[0].dialogueNodes?.length).toBeGreaterThan(0);
  await useGameStore.getState().flushGameplaySave();
}, 60_000);
