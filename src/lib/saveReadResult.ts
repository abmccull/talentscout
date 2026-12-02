import type { GameState } from "@/engine/core/types";

/** The structured payload is optional on older string-only save adapters. */
export interface SaveReadPayload {
  readonly data: string;
  readonly state?: GameState;
}

/** Read a modern structured result, with a legacy JSON fallback for adapters. */
export function loadResultGameState(
  result: SaveReadPayload,
): unknown {
  return result.state ?? JSON.parse(result.data);
}
