import type { Page } from "@playwright/test";
import type { GameState } from "../../src/engine/core/types";
import { SUPPORTED_SAVE_SCHEMA_VERSIONS, unpackRatingState } from "../../electron/save-rating-codec";

// These fields can be encoded jointly on disk. Project them only after decoding.
const packedFields = new Set<keyof GameState>(["players", "fixtures", "matchRatings"]);

/** Read the physical IndexedDB row without invoking the store or triggering a save. */
export async function readNativeSave(page: Page, slot: number, fields?: (keyof GameState)[]) {
  const storedFields = fields?.some(field => packedFields.has(field)) ? undefined : fields;
  const saved = await page.evaluate(async ({ slot, fields, supportedVersions }) => {
    const row = await new Promise<any>((resolve, reject) => {
      const open = indexedDB.open("TalentScoutDB");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const database = open.result;
        const read = database.transaction("saves").objectStore("saves").get(slot);
        read.onerror = () => { database.close(); reject(read.error); };
        read.onsuccess = () => { database.close(); resolve(read.result); };
      };
    });
    if (!row) return null;
    if (!supportedVersions.includes(row.schemaVersion) || !(row.compressedState instanceof Uint8Array)) {
      throw new Error("Expected a supported compressed career save");
    }
    const { compressedState, ...metadata } = row;
    const decoded = new Blob([new Uint8Array(compressedState)]).stream().pipeThrough(new DecompressionStream("gzip"));
    const bytes = await new Response(decoded).arrayBuffer();
    if (bytes.byteLength !== metadata.logicalBytes) throw new Error("Invalid save length");
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!fields) return { ...metadata, state: json };
    const state = JSON.parse(json);
    return { ...metadata, state: Object.fromEntries(fields.map(key => [key, state[key]])) };
  }, { slot, fields: storedFields, supportedVersions: SUPPORTED_SAVE_SCHEMA_VERSIONS });
  // Full career rows already contain JSON. Carry the text through Playwright
  // without expanding every property into a separate protocol value.
  if (!saved || typeof saved.state !== "string") return saved;
  const state = unpackRatingState(JSON.parse(saved.state)) as GameState;
  return { ...saved, state: fields ? Object.fromEntries(fields.map(key => [key, state[key]])) : state };
}
