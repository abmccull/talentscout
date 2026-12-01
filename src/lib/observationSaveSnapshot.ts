import type { GameState } from "@/engine/core/types";

/** Blobs are immutable and cross the worker boundary without cloning the game world again. */
export interface ObservationSaveSnapshot {
  world: Blob;
  session: string;
  lastSaved: number;
}

export function captureObservationWorld(state: GameState): Blob {
  return new Blob([JSON.stringify({ ...state, activeObservationSession: null })], { type: "application/json" });
}

export async function readObservationSnapshot(snapshot: ObservationSaveSnapshot): Promise<GameState> {
  const state: GameState = JSON.parse(await snapshot.world.text());
  state.activeObservationSession = JSON.parse(snapshot.session);
  state.lastSaved = snapshot.lastSaved;
  return state;
}
