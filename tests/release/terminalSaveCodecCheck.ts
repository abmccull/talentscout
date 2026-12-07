import assert from "node:assert/strict";
import type { GameState } from "@/engine/core/types";
import { createSaveRecord, decodeSave } from "@/lib/localSaveCodec";
import { encodeSaveStateDirect } from "@/lib/saveStateEncoding";
import { persistentStateDigest } from "./portraitRetentionDiagnostics";

/** Exercise the same encoder and decoder as a real local slot without writing to the provider. */
export async function assertTerminalSaveCodecRoundTrip(state: GameState): Promise<void> {
  const { state: saveState, ...metadata } = createSaveRecord(0, "Release soak terminal state", { ...state }, state.lastSaved);
  const encoded = await encodeSaveStateDirect(saveState);
  const restored = await decodeSave({ ...metadata, ...encoded });
  assert.equal(persistentStateDigest(restored.state), persistentStateDigest(state),
    `${state.seed}: local save codec changed terminal gameplay state`);
  for (const key of ["players", "unsignedYouth"] as const) {
    assert.deepEqual(Object.keys(restored.state[key]), Object.keys(state[key]),
      `${state.seed}: local save codec changed terminal ${key} iteration order`);
  }
}
