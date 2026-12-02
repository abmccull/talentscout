import type { LoadResult } from "./saveProvider";

/** Read a modern structured result, with a legacy JSON fallback for adapters. */
export function loadResultGameState(
  result: Pick<LoadResult, "data"> & Partial<Pick<LoadResult, "state">>,
): unknown {
  return result.state ?? JSON.parse(result.data);
}
