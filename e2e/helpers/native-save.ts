import type { Page } from "@playwright/test";
import type { GameState } from "../../src/engine/core/types";

/** Read a physical v5 row without invoking the store or triggering a save. */
export async function readNativeSave(page: Page, slot: number, fields?: (keyof GameState)[]) {
  return page.evaluate(async ({ slot, fields }) => {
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
    if (![5, 6].includes(row.schemaVersion) || !(row.compressedState instanceof Uint8Array)) {
      throw new Error("Expected a supported compressed career save");
    }
    const { compressedState, ...metadata } = row;
    const decoded = new Blob([new Uint8Array(compressedState)]).stream().pipeThrough(new DecompressionStream("gzip"));
    const bytes = await new Response(decoded).arrayBuffer();
    if (bytes.byteLength !== metadata.logicalBytes) throw new Error("Invalid save length");
    const state = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return { ...metadata, state: fields ? Object.fromEntries(fields.map(key => [key, state[key]])) : state };
  }, { slot, fields });
}
