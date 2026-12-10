import {
  createWeeklyTransactionJob,
  createWeeklyTransactionWorkerRequest,
  executeWeeklyTransactionWithFallback,
  isBrowserWorkerRuntimeAvailable,
  type WeeklyTransactionWorkerDispatcher,
  type WeeklyTransactionWorkerRequest,
  type WeeklyTransactionWorkerResponse,
} from "@/engine/core/weeklyTransactionProtocol";
import { createWeeklyWorkerWireState } from "@/stores/actions/weeklyWorkerSync";
import type {
  WeeklyHeadlessCommit,
  WeeklyWorkerCommit,
  WeeklyWorkerExecution,
  WeeklyWorkerInput,
  WeeklyWorkerMessage,
  WeeklyWorkerWireRequest,
} from "@/stores/actions/weeklyWorkerTypes";
import { getSeasonLength } from "@/engine/core/gameDate";
import { registerWeeklyWorkerTerminator } from "./weeklyWorkerLifecycle";

/**
 * A worker is an optimization, never a reason to strand the player on the
 * week-complete screen. Healthy weekly simulations finish comfortably inside
 * this budget; a stalled worker falls back to the authoritative main-thread
 * transaction while the result is still contextually immediate.
 */
export const WEEKLY_WORKER_TIMEOUT_MS = 8_000;
export const WEEKLY_WORKER_ROLLOVER_TIMEOUT_MS = 30_000;

export function getWeeklyWorkerTimeoutMs(input: WeeklyWorkerInput): number {
  const state = input.gameState;
  const seasonLength = getSeasonLength(state.fixtures, state.currentSeason);
  return state.currentWeek >= seasonLength
    ? WEEKLY_WORKER_ROLLOVER_TIMEOUT_MS
    : WEEKLY_WORKER_TIMEOUT_MS;
}

function monotonicNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

interface PendingTransaction {
  resolve: (response: WeeklyTransactionWorkerResponse<WeeklyWorkerCommit>) => void;
  reject: (error: Error) => void;
  timeoutId: ReturnType<typeof setTimeout>;
}

let worker: Worker | null = null;
let workerBaseState: WeeklyWorkerInput["gameState"] | null = null;
let transactionSequence = 0;
const pendingTransactions = new Map<string, PendingTransaction>();

function rejectAllPending(error: Error): void {
  for (const pending of pendingTransactions.values()) {
    clearTimeout(pending.timeoutId);
    pending.reject(error);
  }
  pendingTransactions.clear();
}

function disposeWorker(reason?: Error): void {
  worker?.terminate();
  worker = null;
  workerBaseState = null;
  if (reason) rejectAllPending(reason);
}

function getWorker(): Worker | null {
  if (!isBrowserWorkerRuntimeAvailable()) return null;
  if (worker) return worker;

  try {
    worker = new Worker(new URL("../workers/weeklySimulation.worker.ts", import.meta.url), {
      type: "module",
      name: "talentscout-weekly-simulation",
    });
  } catch {
    // A browser can expose Worker while refusing module workers in this window.
    return null;
  }
  worker.addEventListener("message", (event: MessageEvent<WeeklyWorkerMessage>) => {
    const message = event.data;
    const pending = pendingTransactions.get(message.jobId);
    if (!pending) return;
    clearTimeout(pending.timeoutId);
    pendingTransactions.delete(message.jobId);

    if (message.kind === "weekly-transaction-error") {
      const error = new Error(message.error.message);
      error.name = message.error.name;
      if (message.error.stack) error.stack = message.error.stack;
      pending.reject(error);
      return;
    }
    pending.resolve({
      protocolVersion: message.protocolVersion,
      kind: message.kind,
      jobId: message.jobId,
      source: message.source,
      state: message.state,
    });
  });
  worker.addEventListener("error", (event) => {
    disposeWorker(new Error(event.message || "Weekly simulation worker failed."));
  });
  worker.addEventListener("messageerror", () => {
    disposeWorker(new Error("Weekly simulation worker returned unreadable data."));
  });
  return worker;
}

/** Seed the worker while the player is at the desk. FIFO worker messages ensure
 * the snapshot arrives before the first patch, even during worker startup. */
export function primeWeeklySimulationWorker(state: WeeklyWorkerInput["gameState"]): void {
  if (workerBaseState || pendingTransactions.size) return;
  const activeWorker = getWorker();
  if (!activeWorker) return;
  try {
    activeWorker.postMessage({ kind: "weekly-prime", gameState: state });
    workerBaseState = state;
  } catch {
    disposeWorker();
  }
}

/** Start loading the simulation bundle before the player advances their first week. */
export function warmWeeklySimulationWorker(): void {
  getWorker();
}

const dispatcher: WeeklyTransactionWorkerDispatcher<WeeklyWorkerInput, WeeklyWorkerCommit> = {
  run: (request: WeeklyTransactionWorkerRequest<WeeklyWorkerInput>) => {
    const activeWorker = getWorker();
    if (!activeWorker) {
      return Promise.reject(new Error("Weekly simulation worker is unavailable."));
    }

    return new Promise((resolve, reject) => {
      const timeoutMs = getWeeklyWorkerTimeoutMs(request.state);
      const timeoutId = setTimeout(() => {
        pendingTransactions.delete(request.job.id);
        reject(new Error("Weekly simulation worker timed out."));
        disposeWorker();
      }, timeoutMs);
      pendingTransactions.set(request.job.id, { resolve, reject, timeoutId });
      const wireRequest: WeeklyWorkerWireRequest = {
        kind: request.kind,
        protocolVersion: request.protocolVersion,
        job: request.job,
        state: createWeeklyWorkerWireState(workerBaseState, request.state),
      };
      activeWorker.postMessage(wireRequest);
    });
  },
};

export async function runWeeklyWorkerTransaction(
  input: WeeklyWorkerInput,
): Promise<WeeklyWorkerExecution> {
  const startedAt = monotonicNow();
  const { materializeWeeklyWorkerCommit, runHeadlessWeeklyTransaction } =
    await import("@/stores/actions/weeklyHeadlessTransaction");
  const baseJob = createWeeklyTransactionJob(input.gameState);
  transactionSequence += 1;
  const job = { ...baseJob, id: `${baseJob.id}:job${transactionSequence}` };
  const request = createWeeklyTransactionWorkerRequest(job, input);
  let localCommit: WeeklyHeadlessCommit | undefined;
  const computeLocally = (): WeeklyWorkerCommit => {
    const computeStartedAt = monotonicNow();
    localCommit = runHeadlessWeeklyTransaction(input);
    const { gameState, ...patch } = localCommit.patch;
    if (gameState === undefined) throw new Error("Weekly transaction completed without a state.");
    // Nothing crosses a worker boundary on this route. Keep the original
    // transaction (and its object references) for the store.
    return {
      patch,
      gameState: { kind: "replace", state: gameState },
      tutorialCommands: localCommit.tutorialCommands,
      metrics: {
        computeMs: monotonicNow() - computeStartedAt,
        changedFieldCount: 0,
        changedEntryCount: 0,
        totalFieldCount: Object.keys(input.gameState).length,
        responseBytes: 0,
        ...(localCommit.simulationPhases ? { phaseTimings: localCommit.simulationPhases } : {}),
      },
    } satisfies WeeklyWorkerCommit;
  };
  const result = await executeWeeklyTransactionWithFallback(
    request,
    computeLocally,
    isBrowserWorkerRuntimeAvailable() ? dispatcher : undefined,
  );
  let fallbackReason = result.fallbackReason === "synchronous-store-transaction"
    ? undefined
    : result.fallbackReason;
  let route: WeeklyWorkerExecution["route"] = result.route === "worker" ? "worker" : "main-thread-fallback";
  let commit = result.state;
  let materializedCommit = localCommit;
  if (!materializedCommit) {
    try {
      materializedCommit = materializeWeeklyWorkerCommit(input.gameState, commit);
    } catch {
      // A response can have the right job id but an inapplicable delta. Drop
      // that worker and reconstruct exactly once from the original input.
      disposeWorker();
      route = "main-thread-fallback";
      fallbackReason = "worker-failed";
      commit = computeLocally();
      materializedCommit = localCommit!;
    }
  }
  if (route === "worker") {
    workerBaseState = materializedCommit.patch.gameState ?? null;
  } else {
    disposeWorker();
  }
  return {
    commit,
    materializedCommit,
    route,
    fallbackReason,
    telemetry: {
      ...commit.metrics,
      route,
      fallbackReason,
      roundTripMs: Math.max(0, monotonicNow() - startedAt),
    },
  };
}

/** Cancel in-flight work when a save is replaced or the game is disposed. */
export function terminateWeeklySimulationWorker(): void {
  disposeWorker(new Error("Weekly simulation was cancelled because the active game changed."));
}

registerWeeklyWorkerTerminator(terminateWeeklySimulationWorker);
