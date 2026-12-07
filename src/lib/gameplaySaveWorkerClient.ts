import { MAX_SAVE_LOGICAL_BYTES } from "./saveCompression";
import { prepareGameplaySave, type GameplaySavePreparation, type PreparedSave } from "./localSaveCodec";
import { supportsSaveSchema } from "./saveEnvelope";

function usableResult(result: PreparedSave | undefined, input: GameplaySavePreparation): result is PreparedSave {
  if (!result?.record || result.record.slot !== input.slot || typeof result.previousValid !== "boolean") return false;
  if (!supportsSaveSchema(result.record.schemaVersion) || result.record.schemaVersion < 6
    || result.record.schemaVersion < (input.previous?.schemaVersion ?? 0)) return false;
  if (!result.packed) {
    return Boolean(result.previousValid && input.previous && result.record.savedAt === input.previous.savedAt
      && result.record.storageRevision === input.previous.storageRevision && result.record.schemaVersion === input.previous.schemaVersion);
  }
  const row = result.packed;
  return row.schemaVersion === result.record.schemaVersion && row.slot === input.slot && row.savedAt === input.savedAt && result.record.savedAt === input.savedAt
    && row.compressedState instanceof Uint8Array && row.compressedState.length > 0
    && Number.isSafeInteger(row.logicalBytes) && row.logicalBytes > 0 && row.logicalBytes <= MAX_SAVE_LOGICAL_BYTES;
}

/** Never give a worker write authority. A failed transport falls back to the original immutable capture. */
export async function prepareGameplaySaveInBackground(input: GameplaySavePreparation): Promise<PreparedSave> {
  if (typeof window === "undefined" || typeof Worker !== "function") return prepareGameplaySave(input);
  let worker: Worker;
  try {
    worker = new Worker(new URL("../workers/gameplaySave.worker.ts", import.meta.url), {
      name: "talentscout-gameplay-save", type: "module",
    });
  } catch {
    return prepareGameplaySave(input);
  }
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let prepared: PreparedSave | null;
  try {
    prepared = await new Promise<PreparedSave | null>((resolve, reject) => {
      timeout = setTimeout(() => resolve(null), 20_000);
      worker.onerror = event => { event.preventDefault(); resolve(null); };
      worker.onmessageerror = () => resolve(null);
      worker.onmessage = ({ data }) => {
        if (data?.ok === false) reject(new Error(data.message));
        else resolve(data?.ok && usableResult(data.result, input) ? data.result : null);
      };
      try { worker.postMessage(input); } catch { resolve(null); }
    });
  } finally {
    clearTimeout(timeout);
    worker.terminate();
  }
  return prepared ?? prepareGameplaySave(input);
}
