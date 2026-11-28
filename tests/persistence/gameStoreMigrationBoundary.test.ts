import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { migrateSaveRecord } from "@/lib/db";
import { useGameStore } from "@/stores/gameStore";

const goldenV5Path = fileURLToPath(
  new URL("../fixtures/saves/v5-save-record.json", import.meta.url),
);

describe("game store migration boundary", () => {
  afterEach(() => {
    useGameStore.setState({
      gameState: null,
      isLoaded: false,
      activeSession: null,
      currentScreen: "mainMenu",
    });
  });

  it("produces the same runtime state for direct and provider-migrated legacy loads", () => {
    const legacyRecord = JSON.parse(readFileSync(goldenV5Path, "utf8")) as {
      state: Record<string, unknown>;
    } & Record<string, unknown>;
    const sourceSnapshot = structuredClone(legacyRecord.state);

    useGameStore.getState().loadGame(legacyRecord.state);
    const direct = structuredClone(useGameStore.getState().gameState);

    const providerState = migrateSaveRecord(legacyRecord).state;
    useGameStore.getState().loadGame(providerState);
    const fromProvider = structuredClone(useGameStore.getState().gameState);

    expect(legacyRecord.state).toEqual(sourceSnapshot);
    expect(fromProvider).toEqual(direct);
  });

  it("rejects unsupported career-era data without replacing the open career", () => {
    const record = JSON.parse(readFileSync(goldenV5Path, "utf8"));
    useGameStore.getState().loadGame(record.state);
    const current = useGameStore.getState().gameState;
    const damaged = { ...record.state, careerEraDirectorState: { version: 999 } };
    expect(() => useGameStore.getState().loadGame(damaged)).toThrow(/unsupported career era/);
    expect(() => migrateSaveRecord({ ...record, state: damaged })).toThrow(/unsupported career era/);
    expect(useGameStore.getState().gameState).toBe(current);
  });

  it("surfaces a controlled validation error for a malformed direct load", () => {
    expect(() => useGameStore.getState().loadGame({
      currentSeason: 1,
      currentWeek: 1,
      scout: null,
    })).toThrow("Invalid save data: scout must be an object");
  });
});
