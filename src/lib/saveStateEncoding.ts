import type { GameState } from "@/engine/core/types";
import { packRatingState } from "../../electron/save-rating-codec";
import { gzipBytes } from "./saveCompression";

export interface EncodedSaveState {
  compressedState: Uint8Array<ArrayBuffer>;
  logicalBytes: number;
}

export type SaveEncodingReply =
  | { ok: true; payload: EncodedSaveState }
  | { ok: false; message: string };

/** Both renderer and worker write exactly the same v5 wire representation. */
export async function encodeSaveStateDirect(state: GameState): Promise<EncodedSaveState> {
  const bytes = new TextEncoder().encode(JSON.stringify(packRatingState(state)));
  return { compressedState: await gzipBytes(bytes), logicalBytes: bytes.byteLength };
}
