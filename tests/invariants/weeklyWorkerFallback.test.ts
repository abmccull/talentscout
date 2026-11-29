import { afterEach, describe, expect, it, vi } from "vitest";
import { primeWeeklySimulationWorker, warmWeeklySimulationWorker, runWeeklyWorkerTransaction, terminateWeeklySimulationWorker } from "@/lib/weeklySimulationWorkerClient";
import type { WeeklyHeadlessCommit, WeeklyWorkerInput, WeeklyWorkerWireRequest } from "@/stores/actions/weeklyWorkerTypes";
import { runHeadlessWeeklyTransaction } from "@/stores/actions/weeklyHeadlessTransaction";

vi.mock("@/stores/actions/weeklyHeadlessTransaction", async importOriginal => ({
  ...await importOriginal<typeof import("@/stores/actions/weeklyHeadlessTransaction")>(),
  runHeadlessWeeklyTransaction: vi.fn(),
}));

const input = { gameState: { seed: "fallback", scout: { id: "a", primarySpecialization: "youth" },
  currentSeason: 1, currentWeek: 3, players: {}, fixtures: {} } } as unknown as WeeklyWorkerInput;

afterEach(() => {
  terminateWeeklySimulationWorker();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("weekly worker local recovery", () => {
  it("primes one immutable state before the first request and tolerates a blocked worker", () => {
    class BlockedWorker { constructor() { throw new Error("Unavailable here"); } }
    vi.stubGlobal("Worker", BlockedWorker);
    expect(() => warmWeeklySimulationWorker()).not.toThrow();
    expect(() => primeWeeklySimulationWorker(input.gameState)).not.toThrow();

    const messages: unknown[] = [];
    class ReadyWorker extends EventTarget {
      terminate() {}
      postMessage(message: unknown) { messages.push(message); }
    }
    vi.stubGlobal("Worker", ReadyWorker);
    warmWeeklySimulationWorker();
    primeWeeklySimulationWorker(input.gameState);
    primeWeeklySimulationWorker(input.gameState);
    expect(messages).toEqual([{ kind: "weekly-prime", gameState: input.gameState }]);
  });

  it.each(["unavailable", "invalid delta"])("returns the original transaction when the worker is %s", async reason => {
    const full: WeeklyHeadlessCommit = {
      patch: { gameState: { ...input.gameState, currentWeek: 4 } }, tutorialCommands: [],
    };
    vi.mocked(runHeadlessWeeklyTransaction).mockReturnValue(full);
    class InvalidDeltaWorker extends EventTarget {
      terminate() {}
      postMessage(request: WeeklyWorkerWireRequest) {
        this.dispatchEvent(new MessageEvent("message", { data: {
          kind: "weekly-transaction-result", protocolVersion: request.protocolVersion,
          source: request.job.source, jobId: request.job.id,
          state: { gameState: { kind: "delta", changedFields: {}, removedFields: [],
            recordDeltas: { currentWeek: { changedEntries: {}, removedEntries: [] } }, arrayDeltas: {} },
            patch: {}, tutorialCommands: [], metrics: {} },
        } }));
      }
    }
    vi.stubGlobal("Worker", reason === "unavailable" ? undefined : InvalidDeltaWorker);
    const execution = await runWeeklyWorkerTransaction(input);
    expect(runHeadlessWeeklyTransaction).toHaveBeenCalledTimes(1);
    expect(execution.materializedCommit).toBe(full);
    expect(execution.route).toBe("main-thread-fallback");
    expect(execution.fallbackReason).toBe(reason === "unavailable" ? "worker-unavailable" : "worker-failed");
    expect(execution.telemetry.responseBytes).toBe(0);
  });
});
