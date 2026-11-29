import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { initializeWorld } from "@/engine/world/init";
import { createRNG } from "@/engine/rng";
import { getCountryOptions } from "@/data";
import {
  db, deleteSave, enqueueSaveSync, getSaveSyncTask, listSaveArchives, listSaves,
  loadGameWithRecovery, migrateSaveRecord, processSaveSyncTask, saveGameWithResult,
} from "@/lib/db";
import { gzipBytes, gunzipBytes, MAX_SAVE_LOGICAL_BYTES } from "@/lib/saveCompression";

let queriedStores: Set<string> | undefined;
db.use({
  stack: "dbcore",
  name: "metadata-read-verification",
  create(core) {
    return { ...core, transaction(stores, mode, options) {
      for (const store of stores) queriedStores?.add(store);
      return core.transaction(stores, mode, options);
    } };
  },
});

function seed() {
  return migrateSaveRecord(JSON.parse(readFileSync(
    new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8",
  ))).state;
}

describe("schema v5 local saves", () => {
  it("round-trips UTF-8 and rejects truncated, invalid, or over-budget inflated bytes", async () => {
    const bytes = new TextEncoder().encode("東京 · Atlético Campinas · Dakar".repeat(300));
    const gzip = await gzipBytes(bytes);
    expect(Array.from(gzip.slice(0, 2))).toEqual([0x1f, 0x8b]);
    expect(await gunzipBytes(gzip)).toEqual(bytes);
    await expect(gunzipBytes(gzip, bytes.length - 1)).rejects.toThrow();
    await expect(gunzipBytes(gzip.slice(0, -5))).rejects.toThrow();
    await expect(gunzipBytes(new Uint8Array([1, 2, 3]))).rejects.toThrow();
    vi.stubGlobal("CompressionStream", undefined);
    vi.stubGlobal("DecompressionStream", undefined);
    try {
      expect(await gunzipBytes(await gzipBytes(bytes))).toEqual(bytes);
      await expect(gunzipBytes(gzip, bytes.length - 1)).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("retains both generations of concurrent changes and deduplicates concurrent identical requests", async () => {
    await deleteSave(2);
    const starting = seed();
    const requests = await Promise.all([saveGameWithResult(2, "Concurrent", starting), saveGameWithResult(2, "Concurrent", starting)]);
    expect(requests.map(result => result.wrote).sort()).toEqual([false, true]);
    const dates = await Promise.all([4, 5].map(currentWeek => saveGameWithResult(2, "Concurrent", { ...starting, currentWeek })));
    expect(dates.map(result => result.record.storageRevision).sort()).toEqual([2, 3]);
    const current = await loadGameWithRecovery(2);
    const archived = await listSaveArchives(2);
    expect([current?.state.currentWeek, ...archived.map(item => item.week)].sort()).toEqual([4, 5, starting.currentWeek].sort());
  });

  it("verifies the prior compressed bytes before archiving a played week", async () => {
    await deleteSave(4);
    const starting = seed();
    await saveGameWithResult(4, "Verified", { ...starting, currentWeek: 1 });
    await saveGameWithResult(4, "Verified", { ...starting, currentWeek: 2 });
    const head = await db.saves.get(4);
    if (!head) throw new Error("Missing test career");
    const damaged = head.compressedState.slice();
    damaged[0] ^= 255;
    await db.saves.update(4, { compressedState: damaged });
    await saveGameWithResult(4, "Verified", { ...starting, currentWeek: 3 });
    expect((await listSaveArchives(4)).map(row => row.week)).toEqual([1]);
    expect((await loadGameWithRecovery(4))?.state.currentWeek).toBe(3);
  });

  it.each(["changed", "oversized"] as const)("rejects a head with %s byte length before hashing an untrusted head", async mode => {
    await deleteSave(4);
    const initial = seed();
    await saveGameWithResult(4, "Verified", { ...initial, currentWeek: 1 });
    await saveGameWithResult(4, "Verified", { ...initial, currentWeek: 2 });
    const head = (await db.saves.get(4))!;
    const length = mode === "changed" ? head.compressedState.byteLength + 173 : MAX_SAVE_LOGICAL_BYTES + 1;
    // Return a damaged read with its real database token. Keep the oversized blob out of IDB.
    const read = vi.spyOn(db.saves, "get").mockResolvedValueOnce({ ...head, compressedState: new Uint8Array(length) });
    const hash = vi.spyOn(crypto.subtle, "digest");
    try {
      await saveGameWithResult(4, "Verified", { ...initial, currentWeek: 3 });
      expect(hash.mock.calls.map(([, bytes]) => bytes.byteLength)).not.toContain(length);
      expect((await listSaveArchives(4)).map(row => row.week)).toEqual([1]);
      expect((await loadGameWithRecovery(4))?.state.currentWeek).toBe(3);
    } finally { hash.mockRestore(); read.mockRestore(); }
  });

  it("pins Steam conflict approval to exactly one head revision across retries", async () => {
    await deleteSave(3);
    const source = seed();
    const first = await saveGameWithResult(3, "First", source);
    await enqueueSaveSync(first.record, "steam", "reviewed-digest");
    const retry = await enqueueSaveSync(first.record, "steam");
    expect(retry).toMatchObject({ expectedSteamDigest: "reviewed-digest" });
    await expect(processSaveSyncTask(retry.id, async () => { throw new Error("offline"); })).resolves.toBe("failed");
    expect(await getSaveSyncTask("steam", 3)).toMatchObject({ expectedSteamDigest: "reviewed-digest" });
    await saveGameWithResult(3, "Second", { ...source, currentWeek: source.currentWeek + 1 });
    const run = vi.fn(async (task: unknown) => { expect(task).not.toHaveProperty("expectedSteamDigest"); });
    await expect(processSaveSyncTask(retry.id, run)).resolves.toBe("synced");
    expect(run).toHaveBeenCalledOnce();
  });

  it("stores a complete first-season world under six MiB and lists six slots without reading any payload store", async () => {
    const core = getCountryOptions().map(country => country.key);
    const world = await initializeWorld(createRNG("save-v5-size"), core);
    const state = { ...seed(), ...world, countries: core, currentSeason: 1, currentWeek: 1 };
    const saved = await saveGameWithResult(0, "World", state);
    const row = (await db.saves.get(0))!;
    expect(Object.keys(world.clubs).length).toBeGreaterThan(400);
    expect(row.compressedState.length).toBeLessThan(6 * 1024 * 1024);
    expect(row.logicalBytes).toBeGreaterThan(12 * 1024 * 1024);
    expect(row).not.toHaveProperty("state");
    expect((await loadGameWithRecovery(0))?.record.week).toBe(1);
    const small = seed();
    await saveGameWithResult(1, "Previous", { ...small, currentWeek: small.currentWeek + 1 });
    for (let slot = 1; slot <= 5; slot++) await saveGameWithResult(slot, "Slot " + slot, small);
    const archive = await db.saveArchives.where("slot").equals(1).first();
    expect(archive?.record.compressedState).toBeInstanceOf(Uint8Array);
    expect(archive?.record).not.toHaveProperty("state");
    queriedStores = new Set();
    let samples: number[] = [];
    try {
      for (let sample = 0; sample < 15; sample++) {
        const started = performance.now();
        const list = await listSaves();
        samples.push(performance.now() - started);
        expect(list).toHaveLength(6);
        expect(list.find(entry => entry.slot === 0)?.logicalBytes).toBe(saved.payloadBytes);
        expect(list.some(entry => "compressedState" in entry || "state" in entry)).toBe(false);
      }
      expect([...queriedStores]).toEqual(["saveMetadata"]);
    } finally {
      queriedStores = undefined;
    }
    samples = samples.sort((a, b) => a - b);
    console.info(`Schema v5 first-season size: ${row.logicalBytes} logical, ${row.compressedState.byteLength} gzip bytes. Six-slot median list: ${samples[7].toFixed(2)} ms.`);
    expect(samples[7]).toBeLessThan(5);
  }, 120_000);
});
