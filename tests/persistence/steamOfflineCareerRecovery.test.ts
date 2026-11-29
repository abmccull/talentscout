import "fake-indexeddb/auto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { deleteSave, getSaveSyncTask, loadGame, migrateSaveState } from "@/lib/db";
import { createSaveProvider } from "@/lib/saveProvider";
import type { SteamCloudSlotMeta } from "@/lib/steam/steamContract";

const runtime = vi.hoisted(() => ({ online: true, account: "account-A" }));
vi.mock("@/lib/steam/steamInterface", () => ({
  isSteamRuntimeConfigured: () => true,
  getSteam: () => ({
    isAvailable: () => runtime.online,
    getCloudAccount: async () => runtime.account,
    listCloudSaveMetadata: async () => driver.listRevisions(cloud),
    getCloudSave: async (slot: number, digest?: string) => {
      const bytes = driver.readRevision(cloud, slot, undefined, digest);
      return bytes && gunzipSync(bytes).toString();
    },
    setCloudSave: async (slot: number, data: string, guard: string) =>
      driver.commitRevision(cloud, slot, Buffer.from(data), "utf8", guard),
    deleteCloudSave: async (slot: number, guard: string, time: number) =>
      driver.commitRevision(cloud, slot, null, "utf8", guard, time),
  }),
}));

function account() {
  const files = new Map<string, string>();
  return { files, listFiles: () => [...files].map(([name,data]) => ({ name, size: BigInt(Buffer.byteLength(data)) })),
    readFile: (name: string) => files.get(name), writeFile: (name: string, value: string) => { files.set(name,value); return true; },
    deleteFile: (name: string) => files.delete(name) };
}
const cloud = account();
const driver = createRequire(import.meta.url)(resolve("electron/steam-cloud.js")) as {
  commitRevision(account: typeof cloud, slot: number, bytes: Buffer | null, encoding: string, guard: string, time?: number): string;
  readRevision(account: typeof cloud, slot: number, reserve?: undefined, digest?: string): Buffer | null;
  listRevisions(account: typeof cloud): SteamCloudSlotMeta[];
};
const fixture = JSON.parse(readFileSync(resolve("tests/fixtures/saves/v5-save-record.json"), "utf8"));
const stateAt = (week: number) => migrateSaveState({ ...fixture.state, currentWeek: week });
function otherDevice(slot: number, base: string, store = cloud) {
  const branch = JSON.parse(gunzipSync(driver.readRevision(store, slot, undefined, base)!).toString());
  branch.week = 9;
  branch.state.currentWeek = 9;
  branch.savedAt += 100;
  return driver.commitRevision(store, slot, Buffer.from(JSON.stringify(branch)), "utf8", base);
}
describe.sequential("player recovery after Steam reconnects", () => {
  it.each([
    ["delete", "steam", 1], ["delete", "local", 2], ["upload", "steam", 3], ["upload", "local", 4],
  ] as const)("preserves both versions through %s and choosing %s", async (operation, choice, slot) => {
    const slotName = `slot_${slot}`;
    const provider = createSaveProvider();
    try {
      await provider.saveState(slotName, stateAt(2), "Shared", { waitForCloud: true });
      const base = driver.listRevisions(cloud).find(row => row.slot === slot)!.digest;
      runtime.online = false;
      if (operation === "delete") await provider.delete(slotName);
      else await provider.saveState(slotName, stateAt(3), "Local", { awaitCloudBestEffort: true });
      otherDevice(slot, base);
      runtime.online = true;
      const restarted = createSaveProvider();
      await restarted.retryPendingSync();
      const conflict = (await restarted.checkConflict(slotName))!;
      expect(conflict.cloud.preview).toContain("9");
      expect(await getSaveSyncTask("steam",slot)).toMatchObject({ status: "failed", expectedSteamDigest: base });
      if (operation === "delete") await restarted.resolveBranchChoice(slotName, choice, conflict);
      else await restarted.resolveConflict(slotName, choice, conflict);
      const expectedWeek = choice === "steam" ? 9 : operation === "delete" ? undefined : 3;
      expect((await loadGame(slot))?.currentWeek).toBe(expectedWeek);
      const remote = driver.listRevisions(cloud).find(row => row.slot === slot)!;
      expect(remote.deleted ? undefined : remote.week).toBe(expectedWeek);
      if (operation === "upload" || choice === "local") {
        const losingWeek = choice === "steam" ? 3 : 9;
        expect(await restarted.listRecoveryCopies(slotName)).toEqual(expect.arrayContaining([expect.objectContaining({ week: losingWeek })]));
      }
      expect(await restarted.checkConflict(slotName)).toBeNull();
      expect(await getSaveSyncTask("steam",slot)).toBeNull();
    } finally { runtime.online = true; await deleteSave(slot); }
  });
  it("offers two remote branches even when this installation has no local slot", async () => {
    const slot = 1;
    const slotName = "slot_1";
    cloud.files.clear();
    const original = createSaveProvider();
    try {
      await original.saveState(slotName, stateAt(2), "Shared", { waitForCloud: true });
      const common = driver.listRevisions(cloud)[0].digest;
      const second = account();
      for (const [name, data] of cloud.files) second.files.set(name, data);
      otherDevice(slot, common, second);
      await original.saveState(slotName, stateAt(3), "Other device", { waitForCloud: true });
      for (const [name, data] of second.files) cloud.files.set(name, data);
      await deleteSave(slot);
      const fresh = createSaveProvider();
      const conflict = (await fresh.checkConflict(slotName))!;
      expect(conflict.local.steamDigest).toBeTruthy();
      expect(conflict.reviewedSteamHeads).toHaveLength(2);
      const previews = [conflict.local.preview, conflict.cloud.preview];
      expect(previews).toEqual(expect.arrayContaining([expect.stringContaining("Week 3"), expect.stringContaining("Week 9")]));
      const preferred = conflict.local.preview.includes("Week 9") ? "local" : "steam";
      await fresh.resolveBranchChoice(slotName, preferred, conflict);
      expect(driver.listRevisions(cloud)).toHaveLength(1);
      expect((await loadGame(slot))?.currentWeek).toBe(9);
      expect(await fresh.listRecoveryCopies(slotName)).toEqual(expect.arrayContaining([expect.objectContaining({ week: 3 })]));
    } finally { await deleteSave(slot); cloud.files.clear(); }
  });
  it("offers a recoverable choice if an older client physically removed the acknowledged slot", async () => {
    const provider = createSaveProvider();
    const slot = 2;
    try {
      await provider.saveState("slot_2", stateAt(2), "Shared", { waitForCloud: true });
      runtime.online = false;
      await provider.saveState("slot_2", stateAt(4), "Device", { awaitCloudBestEffort: true });
      cloud.files.clear();
      runtime.online = true;
      const fresh = createSaveProvider();
      await fresh.retryPendingSync();
      const conflict = (await fresh.checkConflict("slot_2"))!;
      expect(conflict.cloud).toMatchObject({ digest: "empty", deleted: true });
      await fresh.resolveBranchChoice("slot_2", "local", conflict);
      expect(driver.listRevisions(cloud)[0].week).toBe(4);
    } finally { runtime.online = true; await deleteSave(slot); cloud.files.clear(); }
  });

  it("asks before binding an unidentified offline career to a Steam account, even when that slot is empty", async () => {
    const provider = createSaveProvider();
    const slotName = "slot_1";
    cloud.files.clear();
    try {
      runtime.online = false;
      await provider.saveState(slotName, stateAt(5), "Offline", { awaitCloudBestEffort: true });
      runtime.online = true;
      runtime.account = "account-B";
      const fresh = createSaveProvider();
      await fresh.saveState(slotName, stateAt(6), "Offline", { awaitCloudBestEffort: true });
      await fresh.retryPendingSync();
      expect(cloud.files.size).toBe(0);
      const conflict = (await fresh.checkConflict(slotName))!;
      expect(conflict.cloud.digest).toBe("empty");
      await fresh.resolveBranchChoice(slotName, "local", conflict);
      expect(driver.listRevisions(cloud)[0].week).toBe(6);
    } finally { runtime.online = true; runtime.account = "account-A"; await deleteSave(1); cloud.files.clear(); }
  });
  it("keeps a queued change with the original Steam account across a restart", async () => {
    const slot = 5;
    const provider = createSaveProvider();
    try {
      await provider.saveState("slot_5", stateAt(2), "Shared", { waitForCloud: true });
      runtime.online = false;
      await provider.saveState("slot_5", stateAt(4), "Queued", { awaitCloudBestEffort: true });
      runtime.online = true;
      runtime.account = "account-B";
      await createSaveProvider().retryPendingSync();
      expect(driver.listRevisions(cloud).find(row => row.slot === slot)?.week).toBe(2);
      expect(await getSaveSyncTask("steam",slot)).toMatchObject({ status: "failed", steamAccount: "account-A" });
      runtime.account = "account-A";
      await createSaveProvider().retryPendingSync();
      expect(driver.listRevisions(cloud).find(row => row.slot === slot)?.week).toBe(4);
    } finally { runtime.online = true; runtime.account = "account-A"; await deleteSave(slot); }
  });
});
