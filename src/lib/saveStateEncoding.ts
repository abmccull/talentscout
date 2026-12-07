import type { GameState } from "@/engine/core/types";
import { serializeRatingState } from "../../electron/save-rating-codec";
import { gzipBytes } from "./saveCompression";

export interface EncodedSaveState {
  compressedState: Uint8Array<ArrayBuffer>;
  logicalBytes: number;
  schemaVersion: ReturnType<typeof serializeRatingState>["schemaVersion"];
}

export type SaveEncodingReply =
  | { ok: true; payload: EncodedSaveState }
  | { ok: false; message: string };

/** Both renderer and worker return the schema actually used for these bytes. */
export async function encodeSaveStateDirect(state: GameState): Promise<EncodedSaveState> {
  const { text, schemaVersion } = serializeRatingState(state);
  const bytes = new TextEncoder().encode(text);
  return { compressedState: await gzipBytes(bytes), logicalBytes: bytes.byteLength, schemaVersion };
}
