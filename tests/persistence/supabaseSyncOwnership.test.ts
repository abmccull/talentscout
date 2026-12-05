import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { GameState } from "@/engine/core/types";
import { deleteSave, deleteSaveAndEnqueueRemoteDeletes, enqueueSaveSync, listSaveArchives, listSaveSyncQueue, migrateSaveState, saveGame } from "@/lib/db";
import { createSaveProvider } from "@/lib/saveProvider";

const storage = vi.hoisted(() => ({
  offline: new Set<string>(),
  careers: new Map<string, number>(),
  dispatch: [] as string[],
}));
vi.mock("@/lib/supabaseConfiguration", () => ({ SUPABASE_CONFIGURED: true }));
vi.mock("@/lib/supabaseCloudSave", () => ({
  SupabaseCloudSaveProvider: class {
    constructor(private account: string) {}
    async uploadSave(slot: number, state: GameState) {
      storage.dispatch.push(this.account);
      if (storage.offline.has(this.account)) throw Error("offline");
      storage.careers.set(this.account + "/" + slot, state.currentWeek);
    }
    async deleteCloudSave(slot: number) {
      storage.dispatch.push(this.account);
      if (storage.offline.has(this.account)) throw Error("offline");
      storage.careers.delete(this.account + "/" + slot);
    }
    async readCareer() { return null; }
    async listCloudSaves() { return []; }
  },
}));
const fixture = JSON.parse(readFileSync(new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8"));
const state = (week: number) => migrateSaveState({ ...fixture.state, currentWeek: week });
const provider = (account: string) => createSaveProvider({ userId: account, includeSteam: false });

describe("account ownership of offline Supabase changes", () => {
  beforeEach(async () => {
    await deleteSave(2);
    storage.offline.clear();
    storage.careers.clear();
    storage.dispatch.length = 0;
  });

  it("retries each user's own generation after a second user reuses and deletes the same device slot", async () => {
    const a = provider("A");
    const b = provider("B");
    storage.offline.add("A");
    await expect(a.saveState("slot_2", state(4), "A", { waitForCloud: true })).rejects.toThrow();
    storage.dispatch.length = 0;
    await b.retryPendingSync();
    expect(storage.dispatch).toEqual([]);
    for (const week of [8, 9, 10, 11, 12, 13]) {
      await b.saveState("slot_2", state(week), "B", { waitForCloud: true });
    }
    expect(storage.careers.get("B/2")).toBe(13);
    await b.delete("slot_2");
    storage.offline.clear();
    await provider("A").retryPendingSync();
    expect(storage.careers.get("A/2")).toBe(4);
    expect(storage.careers.has("B/2")).toBe(false);
    expect(await listSaveArchives(2)).toEqual([]);
    expect(await listSaveSyncQueue()).toEqual([]);
  });

  it("keeps a queued deletion with its owner while a second account uploads a career", async () => {
    const a = provider("A");
    await a.saveState("slot_2", state(5), "A", { waitForCloud: true });
    storage.offline.add("A");
    await a.delete("slot_2");
    storage.dispatch.length = 0;
    await provider("B").retryPendingSync();
    expect(storage.dispatch).toEqual([]);
    await provider("B").saveState("slot_2", state(7), "B", { waitForCloud: true });
    storage.offline.clear();
    await provider("A").retryPendingSync();
    expect(storage.careers.has("A/2")).toBe(false);
    expect(storage.careers.get("B/2")).toBe(7);
  });

  it("preserves the original offline head when another user deletes the shared slot before writing to it", async () => {
    storage.offline.add("A");
    await expect(provider("A").saveState("slot_2", state(4), "Original", { waitForCloud: true })).rejects.toThrow();
    await provider("B").delete("slot_2");
    expect(await listSaveArchives(2)).toHaveLength(1);
    storage.offline.clear();
    await provider("A").retryPendingSync();
    expect(storage.careers.get("A/2")).toBe(4);
    expect(await listSaveArchives(2)).toEqual([]);
  });

  it.each(["upload", "delete"])("requires a fresh account-owned operation before syncing an older unbound %s", async operation => {
    const old = await saveGame(2, "Offline", state(6));
    await enqueueSaveSync(old, "supabase");
    if (operation === "delete") await deleteSaveAndEnqueueRemoteDeletes(2, ["supabase"]);
    storage.careers.set("A/2", 2);
    const a = provider("A");
    await a.retryPendingSync();
    expect(storage.dispatch).toEqual([]);
    expect(storage.careers.get("A/2")).toBe(2);
    const before = await listSaveSyncQueue();
    expect(before[0]?.lastError).toMatch(/account/i);
    await a.saveState("slot_2", state(7), "Chosen", { waitForCloud: true });
    expect(storage.careers.get("A/2")).toBe(7);
    expect(await listSaveSyncQueue()).toEqual([]);
  });
});
