import { captureObservationWorld, captureWatchTransition, readObservationSnapshot, type ObservationSaveSnapshot } from "@/lib/observationSaveSnapshot";
import type { GameState } from "@/engine/core/types";
import { getActiveSaveProvider } from "@/lib/activeSaveProvider";
import type { SaveOptions } from "@/lib/saveProvider";
import { createAutosaveQueue, scheduleCoalescedGameplayPersist } from "./autosaveQueue";
import type { SetState } from "./types";

interface AutosaveRequest {
  state: GameState;
  set: SetState;
  generation: number;
  options?: SaveOptions;
  watchCapture?: ObservationSaveSnapshot | { error: unknown };
}

let persistTail = Promise.resolve();
let committedSavedAt = 0;
let lastSnapshotSavedAt = 0;
let generation = 0;
let observationWorld: { source: GameState; capture: Pick<ObservationSaveSnapshot, "world" | "edits"> } | undefined;
let latestRequest: AutosaveRequest | null = null;

// A pagehide flush can be cut off while the browser is compressing or writing the career.
// The desktop shell already holds its window open until the save is acknowledged.
function holdUnsavedPage(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function guardBrowserSave(pending: boolean) {
  if (typeof window === "undefined" || window.electronAPI?.game?.onFlushSaveRequest) return;
  if (pending) window.addEventListener?.("beforeunload", holdUnsavedPage);
  else window.removeEventListener?.("beforeunload", holdUnsavedPage);
}

/** Return whether the previous career still has queued or in-flight work. */
export function resetGameplayAutosaveWatermark(restored?: GameState): boolean {
  const hadPendingAutosave = latestRequest !== null;
  generation += 1;
  committedSavedAt = 0;
  lastSnapshotSavedAt = 0;
  latestRequest = null;
  guardBrowserSave(false);
  observationWorld = undefined;
  if (restored && (restored.activeObservationSession?.fieldAccount || restored.activeFixtureWatch?.fieldwork)) {
    // A resumed watch is already on screen after load. Freeze its baseline here so the first mark stays responsive.
    try { observationWorld = { source: restored, capture: { world: captureObservationWorld(restored) } }; }
    catch { /* A real save retries capture and reports its error through the normal queue. */ }
  }
  return hadPendingAutosave;
}

async function persistAutosaveSnapshot(request: AutosaveRequest): Promise<void> {
  const { state, generation: requestedGeneration, options } = request;
  const run = persistTail.then(async () => {
    if (requestedGeneration !== generation) return;
    if (state.lastSaved > 0 && state.lastSaved < committedSavedAt) return;
    const [provider, { persistGameState }] = await Promise.all([
      getActiveSaveProvider(), import("@/lib/saveProvider"),
    ]);
    if (requestedGeneration !== generation) return;
    try {
      const capture = request.watchCapture;
      if (capture && "error" in capture) throw capture.error;
      if (capture && provider.saveCapturedGameplay) {
        await provider.saveCapturedGameplay(capture, options);
      } else {
        await persistGameState(provider, "autosave", capture ? await readObservationSnapshot(capture) : state, "Autosave", options);
      }
    } catch (error) {
      // An old career's failed write must not reject the new career's flush.
      if (requestedGeneration === generation) throw error;
      return;
    }
    if (requestedGeneration === generation) {
      committedSavedAt = Math.max(committedSavedAt, state.lastSaved);
    }
  });
  // Keep this tail across generations. A write already inside IndexedDB cannot
  // be cancelled, and the replacement career must always persist after it.
  persistTail = run.then(() => undefined, () => undefined);
  await run;
}

const autosaveQueue = createAutosaveQueue<AutosaveRequest>({
  schedule: scheduleCoalescedGameplayPersist,
  onRequest: (request) => {
    latestRequest = request;
    guardBrowserSave(true);
    request.set({ autosaveError: null });
  },
  persist: persistAutosaveSnapshot,
  onSuccess: (request) => {
    if (request.generation !== generation) return;
    if (latestRequest === request) {
      latestRequest = null;
      guardBrowserSave(false);
    }
    request.set({ autosaveError: null });
  },
  onError: (error, request) => {
    if (request.generation !== generation) return;
    if (latestRequest === request) latestRequest = null;
    const message = error instanceof Error ? error.message : String(error);
    console.warn("Autosave failed:", error);
    request.set({ autosaveError: message });
  },
});

export function snapshotPersistedGameState(
  gameState: GameState,
  activeSession?: GameState["activeObservationSession"] | null,
): GameState {
  // Wall time can move backwards after a clock correction. Fresh snapshots
  // must still sort after this career's earlier snapshots and committed save.
  // A loaded future-dated career keeps its own baseline; a new generation
  // starts from its own state instead of inheriting the previous career's time.
  const previousSavedAt = Number.isFinite(gameState.lastSaved)
    ? Math.max(0, gameState.lastSaved)
    : 0;
  lastSnapshotSavedAt = Math.max(
    Date.now(),
    Math.max(previousSavedAt, committedSavedAt, lastSnapshotSavedAt) + 1,
  );
  return {
    ...gameState,
    activeObservationSession: activeSession === undefined
      ? gameState.activeObservationSession ?? null
      : activeSession,
    lastSaved: lastSnapshotSavedAt,
  };
}

function captureRequest(
  state: GameState, source: GameState, set: SetState,
  options?: SaveOptions, visitParent?: GameState,
): AutosaveRequest {
  const request: AutosaveRequest = { state, set, options, generation };
  const watching = Boolean(state.activeObservationSession || state.activeFixtureWatch?.fieldwork);
  const exiting = !watching && Boolean(visitParent?.activeObservationSession?.fieldAccount || visitParent?.activeFixtureWatch?.fieldwork);
  if (!watching && !exiting) {
    observationWorld = undefined;
    return request;
  }
  try {
    const capture = observationWorld && visitParent && observationWorld.source === visitParent
      ? captureWatchTransition(visitParent, source, observationWorld.capture, exiting)
      : { world: captureObservationWorld(state) };
    request.watchCapture = { ...capture, session: JSON.stringify(state.activeObservationSession ?? null), lastSaved: state.lastSaved };
    observationWorld = watching ? { source, capture } : undefined;
  } catch (error) {
    observationWorld = undefined;
    request.watchCapture = { error };
  }
  return request;
}

export function queueGameplayAutosave(state: GameState, set: SetState, visitParent?: GameState): void {
  // Weekly commits can carry the previous timestamp; preserve monotonic ordering.
  autosaveQueue.request(captureRequest(snapshotPersistedGameState(state), state, set, undefined, visitParent));
}

export async function flushGameplayAutosave(
  state: GameState,
  set: SetState,
  options?: SaveOptions,
): Promise<void> {
  autosaveQueue.request(captureRequest(state, state, set, options));
  await autosaveQueue.flushNow();
}

export const queueWeeklyAutosave = queueGameplayAutosave;
