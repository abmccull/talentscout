import type { GameState } from "@/engine/core/types";
import { MAX_SAVE_LOGICAL_BYTES } from "./saveCompression";
import { encodeSaveStateDirect, type EncodedSaveState, type SaveEncodingReply } from "./saveStateEncoding";
import { supportsSaveSchema } from "./saveEnvelope";

let queue: Promise<void> = Promise.resolve();
const WORKER_TIMEOUT_MS = 20_000;

function isLargeCareer(state: GameState): boolean {
  if (state.currentSeason > 1) return true;
  let count = 0;
  for (const id in state.players) {
    if (Object.hasOwn(state.players, id) && ++count >= 512) return true;
  }
  return false;
}

async function encodeWithWorker(state: GameState): Promise<EncodedSaveState | null> {
  let worker: Worker;
  try {
    worker = new Worker(new URL("../workers/saveEncoding.worker.ts", import.meta.url), {
      type: "module",
      name: "talentscout-save-encoding",
    });
  } catch {
    return null;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<EncodedSaveState | null>((resolve, reject) => {
      timer = setTimeout(() => resolve(null), WORKER_TIMEOUT_MS);
      worker.onerror = (event) => {
        event.preventDefault();
        resolve(null);
      };
      worker.onmessageerror = () => resolve(null);
      worker.onmessage = ({ data }: MessageEvent<SaveEncodingReply>) => {
        if (data?.ok === false) {
          reject(new Error(data.message));
          return;
        }
        const encoded = data?.ok ? data.payload : undefined;
        resolve(encoded && supportsSaveSchema(encoded.schemaVersion) && encoded.schemaVersion >= 6 && encoded.compressedState instanceof Uint8Array && encoded.compressedState.byteLength > 0 &&
          Number.isSafeInteger(encoded.logicalBytes) && encoded.logicalBytes > 0 &&
          encoded.logicalBytes <= MAX_SAVE_LOGICAL_BYTES ? encoded : null);
      };
      try {
        worker.postMessage(state);
      } catch {
        resolve(null);
      }
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}

/** The caller owns this immutable snapshot. Only one large save is encoded at a time. */
export function encodeSaveState(state: GameState): Promise<EncodedSaveState> {
  if (typeof window === "undefined" || typeof Worker !== "function" || !isLargeCareer(state)) {
    return encodeSaveStateDirect(state);
  }
  const job = queue.then(async () => (await encodeWithWorker(state)) ?? encodeSaveStateDirect(state));
  queue = job.then(() => undefined, () => undefined);
  return job;
}
