import "fake-indexeddb/auto";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { GameState } from "@/engine/core/types";
import golden from "../fixtures/saves/v5-save-record.json";

let fixtureId: string;
let playerId: string;
let suspended: GameState;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_YOUTH_EARLY_ACCESS", "false");
  const { useGameStore } = await import("@/stores/gameStore");
  const { fixturesIn } = await import("../release/openVacancyFieldwork");
  const store = useGameStore.getState;
  await store().startNewGame({
    scoutFirstName: "Ellis", scoutLastName: "Martin", scoutAge: 30, specialization: "firstTeam",
    difficulty: "normal", selectedCountries: ["england"], startingCountry: "england",
    worldSeed: "four-fixes-cold-midmatch-007", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  fixtureId = fixturesIn("england")[0].id;
  expect(store().scheduleMatch(fixtureId)).toBe(true);
  store().startMatch(fixtureId);
  store().advancePhase();
  playerId = store().activeMatch!.phases[1].involvedPlayerIds[0];
  store().setFocus(playerId, "technical");
  await store().flushGameplaySave();
  await store().saveToSlot(3, "Before the next phase");
  suspended = store().gameState!;
}, 60_000);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_YOUTH_EARLY_ACCESS", "false");
  vi.resetModules();
});
afterEach(() => {
  vi.doUnmock("@/stores/gameStore");
  vi.unstubAllEnvs();
});

it("continues an unplayed fixture with its phase and lens after a cold start", async () => {
  const { useMenuGameStore } = await import("@/stores/gameStoreCore");
  expect(useMenuGameStore.getState().gameState).toBeNull();
  await useMenuGameStore.getState().loadFromSlot(3);
  const { gameState, currentScreen, activeMatch } = useMenuGameStore.getState();
  expect(currentScreen).toBe("match");
  expect(activeMatch?.fixtureId).toBe(fixtureId);
  expect(activeMatch?.currentPhase).toBe(1);
  expect(activeMatch?.focusSelections.find(f => f.playerId === playerId)?.lens).toBe("technical");
  expect(gameState?.fixtures[fixtureId].played).toBe(false);
  expect(gameState?.matchRatings[fixtureId]).toBeUndefined();
}, 60_000);

it.each(["slot", "direct"] as const)("keeps a newer career selected while a cold %s resume loads match code", async entry => {
  let signalStart!: () => void;
  let release!: () => void;
  const started = new Promise<void>(resolve => { signalStart = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  vi.doMock("@/stores/gameStore", async (importOriginal) => {
    signalStart();
    await gate;
    return importOriginal<typeof import("@/stores/gameStore")>();
  });
  const { useMenuGameStore } = await import("@/stores/gameStoreCore");
  const store = useMenuGameStore.getState;
  const pending = entry === "slot" ? store().loadFromSlot(3) : store().loadGame(suspended);
  await started;
  try {
    expect(store().isLoadingSave).toBe(true);
    await store().loadGame(golden.state);
  } finally {
    release();
  }
  await pending;
  expect(store().gameState?.scout.id).toBe(golden.state.scout.id);
  expect(store().activeMatch).toBeNull();
  expect(store().activeSaveLoadId).toBeNull();
}, 60_000);

it("keeps a saved first-team watch intact if a Youth edition menu attempts to open it", async () => {
  vi.stubEnv("NEXT_PUBLIC_YOUTH_EARLY_ACCESS", "true");
  const { useMenuGameStore } = await import("@/stores/gameStoreCore");
  await expect(useMenuGameStore.getState().loadFromSlot(3)).rejects.toThrow("Youth Scout Early Access");
  expect(useMenuGameStore.getState().gameState).toBeNull();
  const { loadGame } = await import("@/lib/db");
  expect((await loadGame(3))?.activeFixtureWatch?.fixtureId).toBe(fixtureId);
}, 60_000);
