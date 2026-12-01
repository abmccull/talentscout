/// <reference lib="webworker" />
import { prepareGameplaySave, type GameplaySavePreparation } from "@/lib/localSaveCodec";

const scope = self as DedicatedWorkerGlobalScope;
scope.onmessage = async ({ data }: MessageEvent<GameplaySavePreparation>) => {
  try {
    const result = await prepareGameplaySave(data);
    const bytes = result.packed?.compressedState;
    scope.postMessage({ ok: true, result }, bytes ? [bytes.buffer as ArrayBuffer] : []);
  } catch (error) {
    scope.postMessage({ ok: false, message: error instanceof Error ? error.message : "Unable to prepare the career save." });
  }
};
