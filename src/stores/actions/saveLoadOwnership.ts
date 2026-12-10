import type { GetState, SetState } from "./types";
import { isPortraitOnlyStateChange } from "@/engine/players/portraits/portraitRuntime";

let saveLoadSequence = 0;

/** One owner across slot loads, recovery restores, and conflict resolution. */
export async function runOwnedSaveLoad(
  get: GetState,
  set: SetState,
  kind: "load" | "conflict",
  work: (isCurrent: () => boolean, assertCurrent: () => void) => Promise<void>,
): Promise<void> {
  const requestId = ++saveLoadSequence;
  const { gameState: source, weekSimulation: sourceWeek } = get();
  const ownsRequest = () => get().activeSaveLoadId === requestId;
  const isCurrent = () => {
    if (!ownsRequest() || get().weekSimulation !== sourceWeek) return false;
    const current = get().gameState;
    if (current === source) return true;
    // Save receipts and portrait allocations may arrive while a slot is loading.
    return !!source && !!current && isPortraitOnlyStateChange(
      { ...source, lastSaved: current.lastSaved }, current,
    );
  };
  set({
    activeSaveLoadId: requestId,
    isLoadingSave: kind === "load",
    isResolvingSaveConflict: kind === "conflict",
  });
  try {
    await work(isCurrent, () => {
      if (!isCurrent()) throw new Error("The active career changed while the save request was pending.");
    });
  } catch (error) {
    // A superseded request no longer owns the active screen's failure feedback.
    if (isCurrent()) throw error;
  } finally {
    if (ownsRequest()) {
      set({ activeSaveLoadId: null, isLoadingSave: false, isResolvingSaveConflict: false });
    }
  }
}
