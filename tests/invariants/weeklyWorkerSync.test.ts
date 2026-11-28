import { describe, expect, it } from "vitest";
import type { GameState, WeekSimulationState } from "@/engine/core/types";
import {
  createWeeklyWorkerWireState,
  materializeWeeklyWorkerWireState,
} from "@/stores/actions/weeklyWorkerSync";
import type { WeeklyWorkerInput } from "@/stores/actions/weeklyWorkerTypes";

function state(overrides: Partial<GameState> = {}): GameState {
  return {
    seed: "worker-cache",
    currentSeason: 2,
    currentWeek: 8,
    scout: { primarySpecialization: "youth" },
    schedule: { week: 8, season: 2, slots: [] },
    players: { stable: { id: "stable" } },
    ...overrides,
  } as unknown as GameState;
}

function input(gameState: GameState): WeeklyWorkerInput {
  return {
    gameState,
    weekSimulation: { currentDay: 7 } as WeekSimulationState,
    currentScreen: "weekSimulation",
    isLoaded: true,
    tutorial: {
      completedSequences: [],
      visitedScreens: [],
      dismissedHints: [],
      discoveredFeatures: [],
    },
  };
}

describe("weekly worker persistent state synchronization", () => {
  it("round-trips sparse edits without transferring untouched records or inbox bodies", () => {
    const rows = Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [
      `row${index}`, { id: `row${index}`, note: "Original entry ".repeat(20) },
    ]));
    const base = state({
      players: rows, observations: rows, reports: rows, inbox: Object.values(rows),
    } as unknown as Partial<GameState>);
    const edited = { ...rows.row501, note: "Changed" };
    const changedRows = { ...rows, row501: edited, newRow: { id: "newRow", note: "New" } };
    delete (changedRows as Record<string, unknown>).row700;
    const next = state({ ...base, players: changedRows, observations: changedRows, reports: changedRows,
      inbox: [changedRows.newRow, ...base.inbox.filter(message => message.id !== "row700")
        .map(message => message.id === edited.id ? edited : message)],
    } as unknown as Partial<GameState>);
    const wire = createWeeklyWorkerWireState(base, input(next));
    expect(wire.kind).toBe("patch");
    if (wire.kind !== "patch") throw new Error("Expected a sparse worker patch");
    expect(wire.gameState.changedFields).toEqual({});
    expect(wire.gameState.entities?.players?.removed).toEqual(["row700"]);
    expect(wire.gameState.inbox?.inserted).toEqual([{ index: 0, id: "newRow" }]);
    expect(JSON.stringify(wire)).not.toContain("Original entry");
    const workerBase = structuredClone(base);
    const restored = materializeWeeklyWorkerWireState(workerBase, structuredClone(wire)).gameState;
    expect(restored).toStrictEqual(next);
    expect(restored.players.row6).toBe(workerBase.players.row6);
    expect(restored.inbox[7]).toBe(workerBase.inbox[6]);
  });

  it("uses the complete branch for bulk changes or reordered entities and resets different careers", () => {
    const rows = Object.fromEntries(Array.from({ length: 200 }, (_, n) => [`id${n}`, { id: `id${n}` }]));
    const base = state({ players: rows, reports: rows, inbox: Object.values(rows) } as unknown as Partial<GameState>);
    const next = state({ ...base, players: structuredClone(rows),
      reports: Object.fromEntries(Object.entries(rows).reverse()), inbox: [...base.inbox].reverse(),
    } as unknown as Partial<GameState>);
    const wire = createWeeklyWorkerWireState(base, input(next));
    if (wire.kind !== "patch") throw new Error("Expected a weekly patch");
    expect(Object.keys(wire.gameState.changedFields)).toEqual(expect.arrayContaining(["players", "reports", "inbox"]));
    const restored = materializeWeeklyWorkerWireState(base, wire).gameState;
    expect(Object.keys(restored.reports)).toEqual(Object.keys(next.reports));
    expect(restored.inbox).toEqual(next.inbox);
    const differentCareer = { ...base, scout: { ...base.scout, id: "other" } };
    expect(createWeeklyWorkerWireState(differentCareer, input(base)).kind).toBe("replace");
    expect(() => materializeWeeklyWorkerWireState(differentCareer, wire)).toThrow("does not match");
  });
  it("sends a full input only when no matching worker base exists", () => {
    const source = state();
    expect(createWeeklyWorkerWireState(null, input(source))).toEqual({
      kind: "replace",
      input: input(source),
    });
    expect(createWeeklyWorkerWireState(
      source,
      input(state({ currentWeek: 9 })),
    ).kind).toBe("replace");
  });

  it("sends and materializes only changed top-level branches", () => {
    const base = state();
    const next = {
      ...base,
      schedule: { ...base.schedule, slots: [{ day: 1, activityId: "study" }] },
    } as GameState;
    const wire = createWeeklyWorkerWireState(base, input(next));

    expect(wire).toMatchObject({
      kind: "patch",
      gameState: {
        changedFields: { schedule: next.schedule },
        removedFields: [],
      },
    });
    const materialized = materializeWeeklyWorkerWireState(base, wire);
    expect(materialized.gameState).toEqual(next);
    expect(materialized.gameState.players).toBe(base.players);
  });

  it("rejects a patch against a stale worker cache", () => {
    const base = state();
    const wire = createWeeklyWorkerWireState(base, input({
      ...base,
      schedule: { ...base.schedule },
    }));
    expect(() => materializeWeeklyWorkerWireState(
      state({ currentWeek: 7 }),
      wire,
    )).toThrow(/does not match/);
  });
});
