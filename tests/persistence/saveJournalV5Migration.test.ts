import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, deleteSave, listSaves, listSaveSyncQueue, loadGameWithRecovery, processSaveSyncTask } from "@/lib/db";

const previous = {
  slot: 1, name: "Previous build", schemaVersion: 4, rulesVersion: "ea", buildVersion: "previous", savedAt: 1000,
  week: 3, season: 1, scoutName: "River Vale", specialization: "youth", reputation: 10,
  state: { currentWeek: 3, currentSeason: 1, marker: "preserve these bytes" },
};

describe("local journal format break", () => {
  beforeAll(async () => {
    await Dexie.delete("TalentScoutDB");
    const old = new Dexie("TalentScoutDB");
    old.version(5).stores({
      saves: "slot", saveArchives: "id, slot, kind, [slot+kind], createdAt, conflictId, [slot+recordRevision]",
      saveSyncQueue: "id, slot, target, status, [target+slot], updatedAt",
      leaderboard: "++id, score, season, scoutName, submittedAt", mods: "countryKey",
    });
    await old.table("saves").put(previous);
    await old.table("saveSyncQueue").put({ id: "sync:steam:1", slot: 1, operation: "delete", status: "pending", target: "steam" });
    await old.table("mods").put({ countryKey: "local", importedAt: 1000 });
    old.close();
    await db.open();
  });
  afterAll(async () => { await db.delete(); });

  it("indexes incompatible slots without rewriting them or replaying their remote mutations", async () => {
    expect(db.verno).toBe(13);
    expect(await listSaves()).toMatchObject([{ slot: 1, name: previous.name, unavailable: { reason: "incompatible-schema" } }]);
    await expect(loadGameWithRecovery(1)).rejects.toThrow(/schema 4/i);
    expect(await db.saves.get(1)).toEqual({ ...previous, fieldworkSlot: 1 });
    expect(await db.mods.get("local")).toBeDefined();
    expect(await listSaveSyncQueue()).toEqual([]);
    const remote = vi.fn();
    await expect(processSaveSyncTask("sync:steam:1", remote)).resolves.toBe("missing");
    expect(remote).not.toHaveBeenCalled();
  });

  it("removes an incompatible slot when explicitly deleted", async () => {
    await deleteSave(1);
    expect(await db.saves.get(1)).toBeUndefined();
    expect(await listSaves()).toEqual([]);
  });
});
