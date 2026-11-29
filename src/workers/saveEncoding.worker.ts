/// <reference lib="webworker" />

import type { GameState } from "@/engine/core/types";
import { encodeSaveStateDirect, type SaveEncodingReply } from "@/lib/saveStateEncoding";

const workerScope = self as DedicatedWorkerGlobalScope;
workerScope.onmessage = async ({ data }: MessageEvent<GameState>) => {
  try {
    const payload = await encodeSaveStateDirect(data);
    workerScope.postMessage({ ok: true, payload } satisfies SaveEncodingReply, [payload.compressedState.buffer]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to encode the local save.";
    workerScope.postMessage({ ok: false, message } satisfies SaveEncodingReply);
  }
};
