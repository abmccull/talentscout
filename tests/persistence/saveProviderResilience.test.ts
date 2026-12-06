import "fake-indexeddb/auto";

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Dexie from "dexie";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { GameState } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import { deleteSave, migrateSaveRecord, migrateSaveState } from "@/lib/db";
import * as experience from "@/lib/playerExperience";
import * as saveCodec from "@/lib/localSaveCodec";
import { createSaveEnvelope } from "@/lib/saveEnvelope";

const steamState = vi.hoisted(() => ({
  available: true,
  runtimeConfigured: true,
  failWrites: false,
  failDeletes: false,
  blobs: new Map<number, string>(),
}));

const steamMock = vi.hoisted(() => ({
  isAvailable: vi.fn(() => steamState.available),
  setCloudSave: vi.fn(async (slot: number, data: string) => {
    if (steamState.failWrites) throw new Error("steam offline");
    steamState.blobs.set(slot, data);
  }),
  listCloudSaveMetadata: vi.fn(async () => [...steamState.blobs.values()].map(raw => {
    const { slot, name, scoutName, season, week, specialization, reputation, savedAt, state, playerExperience } = JSON.parse(raw);
    const contentDigest = createHash("sha256").update(JSON.stringify([name, state, playerExperience ?? null])).digest("hex");
    return { slot, name, scoutName, season, week, specialization, reputation, savedAt, digest: createHash("sha256").update(raw).digest("hex"), contentDigest };
  })),
  getCloudSave: vi.fn(async (slot: number) => steamState.blobs.get(slot) ?? null),
  deleteCloudSave: vi.fn(async (slot: number) => {
    if (steamState.failDeletes) throw new Error("steam delete offline");
    steamState.blobs.delete(slot);
  }),
  unlockAchievement: vi.fn(),
  getPlayerName: vi.fn(() => null),
  setRichPresence: vi.fn(),
  resetAllAchievements: vi.fn(),
}));

vi.mock("@/lib/steam/steamInterface", () => ({
  getSteam: () => steamMock,
  isSteamRuntimeConfigured: () => steamState.runtimeConfigured,
}));

import { createSaveProvider } from "@/lib/saveProvider";

const goldenV5Path = fileURLToPath(
  new URL("../fixtures/saves/v5-save-record.json", import.meta.url),
);

function stateAt(week: number): GameState {
  const legacy = JSON.parse(readFileSync(goldenV5Path, "utf8")) as {
    state: Record<string, unknown>;
  };
  return migrateSaveState({ ...legacy.state, currentWeek: week });
}

function asRemoteRecord(
  slot: number,
  state: GameState,
  savedAt: number,
) {
  return migrateSaveRecord({
    ...createSaveEnvelope(state, savedAt),
    slot,
    name: "Remote branch",
    season: state.currentSeason,
    week: state.currentWeek,
    scoutName: `${state.scout.firstName} ${state.scout.lastName}`,
    specialization: state.scout.primarySpecialization,
    reputation: state.scout.reputation,
  });
}

async function overwriteHeadWithCorruptRecord(slot: number): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("TalentScoutDB");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction("saves", "readwrite");
    transaction.onerror = () => reject(transaction.error);
    transaction.oncomplete = () => resolve();
    const saves = transaction.objectStore("saves");
    const request = saves.get(slot);
    request.onsuccess = () => saves.put({ ...request.result, compressedState: Uint8Array.of(0xff) });
  });
  database.close();
}

describe.sequential("save provider resilience", () => {
  beforeAll(async () => {
    await Dexie.delete("TalentScoutDB");
    steamState.available = true;
    steamState.runtimeConfigured = true;
    steamState.failWrites = false;
    steamState.failDeletes = false;
    steamState.blobs.clear();
  });

  afterAll(async () => {
    steamState.failWrites = false;
    steamState.failDeletes = false;
    await Promise.all([1, 2, 3].map((slot) => deleteSave(slot)));
  });

  it.each(["upload", "delete"] as const)("preserves a newer Steam career on ordinary offline %s retry", async operation => {
    const provider = createSaveProvider({ includeSteam: true });
    const slot = operation === "upload" ? 4 : 5;
    const slotName = `slot_${slot}`;
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      await provider.saveState(slotName, stateAt(2), "Shared career", { waitForCloud: true });
      steamState.available = false;
      clock.mockReturnValue(now + 200);
      if (operation === "delete") await provider.delete(slotName);
      else await provider.saveState(slotName, stateAt(3), "Device A", { awaitCloudBestEffort: true });
      const remote = asRemoteRecord(slot, stateAt(9), now + 100);
      steamState.blobs.set(slot, JSON.stringify(remote));
      steamState.available = true;
      const restarted = createSaveProvider({ includeSteam: true });
      await restarted.retryPendingSync();
      expect(JSON.parse(steamState.blobs.get(slot) ?? "null")?.week).toBe(9);
      expect(await restarted.checkConflict(slotName)).toMatchObject({ cloud: { source: "steam" } });
      expect(await restarted.getSyncStatus()).toMatchObject({ failedCount: 1 });
    } finally {
      clock.mockRestore();
      steamState.available = true;
      await deleteSave(slot);
      steamState.blobs.delete(slot);
    }
  });

  it("keeps conflicting and unselected careers out of the active tutorial profile", async () => {
    const slot = 1;
    const slotName = "slot_1";
    const provider = createSaveProvider();
    const published = vi.spyOn(experience, "mergePersistedPlayerExperience");
    try {
      const local = await provider.saveState(slotName, stateAt(2), "Local", { waitForCloud: true });
      const remote = asRemoteRecord(slot, stateAt(4), local.record.savedAt + 1000);
      remote.playerExperience = experience.migratePlayerExperience({
        dismissed: true, recentVeteranPrologueTemplateIds: ["remote-opening"],
      });
      steamState.blobs.set(slot, JSON.stringify(remote));
      published.mockClear();

      expect(await provider.checkConflict(slotName)).toMatchObject({ cloud: { source: "steam" } });
      expect(published).not.toHaveBeenCalled();

      const pending = await createSaveProvider({ deferPlayerExperience: true }).load(slotName);
      expect(pending?.playerExperience).toEqual(remote.playerExperience);
      expect(published).not.toHaveBeenCalled();

      expect((await provider.load(slotName))?.source).toBe("steam");
      expect(published.mock.calls).toEqual([[remote.playerExperience]]);
    } finally {
      published.mockRestore();
      await deleteSave(slot);
      steamState.blobs.delete(slot);
    }
  });

  it("rejects non-canonical slot names instead of overwriting slot 5", async () => {
    const provider = createSaveProvider({ includeSteam: false });
    await expect(provider.load("slot_6")).rejects.toThrow("Unknown save slot");
    await expect(provider.load("slot_0")).rejects.toThrow("Unknown save slot");
    await expect(provider.load("manual")).rejects.toThrow("Unknown save slot");
  });

  it("uses a structured state boundary and keeps legacy load JSON lazy", async () => {
    steamState.available = true;
    steamState.runtimeConfigured = true;
    steamMock.setCloudSave.mockClear();
    const provider = createSaveProvider({ includeSteam: true });
    await provider.delete("slot_3");

    const first = await provider.saveState(
      "slot_3",
      stateAt(17),
      "Structured local",
      { waitForCloud: true },
    );
    const duplicate = await provider.saveState(
      "slot_3",
      { ...stateAt(17), lastSaved: 123_456 },
      "Structured local",
      { waitForCloud: true },
    );
    const loaded = await provider.load("slot_3");

    expect(first.wrote).toBe(true);
    expect(duplicate.wrote).toBe(false);
    expect(steamMock.setCloudSave).toHaveBeenCalledTimes(1);
    expect(loaded?.state.currentWeek).toBe(17);
    expect(Object.getOwnPropertyDescriptor(loaded!, "data")?.get).toBeTypeOf(
      "function",
    );
    expect(JSON.parse(loaded!.data)).toMatchObject({ currentWeek: 17 });
  });

  it("commits locally before a failed cloud write and retries the persisted queue", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    await provider.save(
      "slot_1",
      JSON.stringify(stateAt(7)),
      "Safe local",
      { waitForCloud: true },
    );
    expect((await provider.getSyncStatus()).pendingCount).toBe(0);

    steamState.failWrites = true;
    await expect(
      provider.save(
        "slot_1",
        JSON.stringify(stateAt(8)),
        "Offline local",
        { waitForCloud: true },
      ),
    ).rejects.toThrow("safe locally");
    await expect(provider.loadFromSource("slot_1", "local")).resolves.toMatchObject({
      name: "Offline local",
    });
    await expect(provider.getSyncStatus()).resolves.toMatchObject({
      pendingCount: 1,
      failedCount: 1,
      lastError: "steam offline",
    });

    steamState.failWrites = false;
    await expect(provider.retryPendingSync()).resolves.toMatchObject({
      pendingCount: 0,
      failedCount: 0,
    });
  });

  it("queues Steam writes while the packaged client is unavailable", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    steamState.available = false;
    const decode = vi.spyOn(saveCodec, "decodeSave");

    await expect(
      provider.save(
        "slot_1",
        JSON.stringify(stateAt(11)),
        "Steam client offline",
        { waitForCloud: true },
      ),
    ).rejects.toThrow("safe locally");
    await expect(provider.getSyncStatus()).resolves.toMatchObject({
      pendingCount: 1,
      failedCount: 1,
    });
    expect(decode.mock.calls.some(([head]) => head.name === "Steam client offline")).toBe(false);

    steamState.available = true;
    await expect(provider.retryPendingSync()).resolves.toMatchObject({
      pendingCount: 0,
      failedCount: 0,
    });
    expect(
      migrateSaveRecord(JSON.parse(steamState.blobs.get(1)!) as unknown)
        .state.currentWeek,
    ).toBe(11);
    expect(decode.mock.calls.some(([head]) => head.name === "Steam client offline")).toBe(true);
    decode.mockRestore();
  });

  it("serializes same-slot mirrors so an older slow upload cannot win", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    let releaseFirst: (() => void) | undefined;
    let writeCount = 0;
    steamMock.setCloudSave.mockImplementation(async (slot: number, data: string) => {
      writeCount += 1;
      if (writeCount === 1) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      steamState.blobs.set(slot, data);
    });

    await provider.save("slot_1", JSON.stringify(stateAt(9)), "Slow old");
    await vi.waitFor(() => expect(releaseFirst).toBeTypeOf("function"));
    await provider.save("slot_1", JSON.stringify(stateAt(10)), "Newer queued");
    releaseFirst?.();

    await vi.waitFor(async () => {
      expect((await provider.getSyncStatus()).pendingCount).toBe(0);
    });
    const remote = migrateSaveRecord(JSON.parse(steamState.blobs.get(1)!) as unknown);
    expect(remote.state.currentWeek).toBe(10);

    steamMock.setCloudSave.mockImplementation(async (slot: number, data: string) => {
      if (steamState.failWrites) throw new Error("steam offline");
      steamState.blobs.set(slot, data);
    });
  });

  it("archives both possible conflict losers before overwriting Steam", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    await provider.save(
      "slot_2",
      JSON.stringify(stateAt(7)),
      "Local branch",
      { waitForCloud: true },
    );
    const mirrored = migrateSaveRecord(JSON.parse(steamState.blobs.get(2)!) as unknown);
    const firstRemote = asRemoteRecord(2, stateAt(12), mirrored.savedAt + 120_000);
    steamState.blobs.set(2, JSON.stringify(firstRemote));

    const keptLocal = await provider.resolveConflict("slot_2", "local");
    expect(keptLocal.archived).toMatchObject({
      kind: "conflict-loser",
      source: "steam",
    });

    const nowLocal = migrateSaveRecord(JSON.parse(steamState.blobs.get(2)!) as unknown);
    const secondRemote = asRemoteRecord(2, stateAt(15), nowLocal.savedAt + 240_000);
    steamState.blobs.set(2, JSON.stringify(secondRemote));

    const keptCloud = await provider.resolveConflict("slot_2", "steam");
    expect(keptCloud.archived).toMatchObject({
      kind: "conflict-loser",
      source: "local",
    });
    expect(JSON.parse(keptCloud.data)).toMatchObject({ currentWeek: 15 });

    const conflictCopies = (await provider.listRecoveryCopies("slot_2")).filter(
      (copy) => copy.kind === "conflict-loser",
    );
    expect(conflictCopies.map((copy) => copy.source).sort()).toEqual([
      "local",
      "steam",
    ]);

    const restored = await provider.restoreRecoveryCopy(keptCloud.archived.id);
    expect(JSON.parse(restored.data)).toMatchObject({ currentWeek: 7 });
    await vi.waitFor(async () => {
      const remote = migrateSaveRecord(
        JSON.parse(steamState.blobs.get(2)!) as unknown,
      );
      expect(remote.state.currentWeek).toBe(7);
      expect(await provider.getSyncStatus()).toMatchObject({
        pendingCount: 0,
        failedCount: 0,
      });
    });
  });

  it("keeps a failed remote deletion queued and suppresses stale cloud resurrection", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    await provider.save(
      "slot_1",
      JSON.stringify(stateAt(16)),
      "Delete offline",
      { waitForCloud: true },
    );
    expect(steamState.blobs.has(1)).toBe(true);

    steamState.failDeletes = true;
    await expect(provider.delete("slot_1")).resolves.toBeUndefined();
    await expect(provider.loadFromSource("slot_1", "local")).resolves.toBeNull();
    await expect(provider.loadFromSource("slot_1", "steam")).resolves.toBeNull();
    expect((await provider.listSaves()).some((save) => save.slot === 1)).toBe(false);
    await expect(provider.getSyncStatus()).resolves.toMatchObject({
      pendingCount: 1,
      failedCount: 1,
      lastError: "steam delete offline",
    });
    expect(steamState.blobs.has(1)).toBe(true);

    steamState.failDeletes = false;
    await expect(provider.retryPendingSync()).resolves.toMatchObject({
      pendingCount: 0,
      failedCount: 0,
    });
    expect(steamState.blobs.has(1)).toBe(false);
  });

  it("keeps the local save and remote generation when the account quota refuses an upload", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    await provider.saveState("slot_2", stateAt(6), "Cloud generation", { waitForCloud: true });
    const remote = steamState.blobs.get(2);
    steamMock.setCloudSave.mockRejectedValueOnce(new Error("Steam Cloud's 12 MiB per-user quota is full."));
    await provider.saveState("slot_2", stateAt(7), "New local generation", { awaitCloudBestEffort: true });
    expect((await provider.loadFromSource("slot_2", "local"))?.state.currentWeek).toBe(7);
    expect(steamState.blobs.get(2)).toBe(remote);
    expect(await provider.getSyncStatus()).toMatchObject({ failedCount: 1, lastError: expect.stringContaining("per-user quota") });
    await provider.retryPendingSync();
    expect((await provider.loadFromSource("slot_2", "steam"))?.state.currentWeek).toBe(7);
    await provider.delete("slot_2");
  });

  it("uses indexed previews to check for conflicts and honors the exact prompt the player saw", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    await provider.saveState("slot_3", stateAt(3), "Same generation", { waitForCloud: true });
    steamMock.listCloudSaveMetadata.mockClear();
    steamMock.getCloudSave.mockClear();
    expect(await provider.checkConflict("slot_3")).toBeNull();
    expect(steamMock.listCloudSaveMetadata).toHaveBeenCalledTimes(1);
    expect(steamMock.getCloudSave).not.toHaveBeenCalled();
    steamMock.listCloudSaveMetadata.mockRejectedValueOnce(new Error("STEAM_CLOUD_CONFLICT: Another device changed the save."));
    await expect(provider.checkConflict("slot_3")).rejects.toThrow(/Another device/);
    const sameTime = JSON.parse(steamState.blobs.get(3)!);
    sameTime.state.scout.firstName = "Different";
    steamState.blobs.set(3, JSON.stringify(sameTime));
    expect(await provider.checkConflict("slot_3")).toMatchObject({
      local: { timestamp: sameTime.savedAt }, cloud: { timestamp: sameTime.savedAt },
    });
    expect(steamMock.getCloudSave).not.toHaveBeenCalled();
    const savedAt = Date.now() + 1000;
    steamState.blobs.set(3, JSON.stringify(asRemoteRecord(3, stateAt(5), savedAt)));
    const conflict = (await provider.checkConflict("slot_3"))!;
    expect(conflict.cloud.timestamp).toBe(savedAt);
    expect(steamMock.getCloudSave).not.toHaveBeenCalled();
    steamState.blobs.set(3, JSON.stringify(asRemoteRecord(3, stateAt(8), savedAt + 1000)));
    await expect(provider.resolveConflict("slot_3", "local", conflict)).rejects.toThrow(/prompt opened/);
    expect((await provider.loadFromSource("slot_3", "steam"))?.state.currentWeek).toBe(8);
    await provider.delete("slot_3");
  });

  it("compares the original v5 player discipline mirror before normalizing a loaded career", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    const original = stateAt(3);
    const player = generatePlayer(new RNG("old-v5-player"), {
      position: "CM", ageRange: [18, 18], abilityRange: [90, 90], nationality: "English", clubId: "",
    });
    const id = player.id;
    const record = {
      playerId: id, season: original.currentSeason, yellowCards: 2, redCards: 0,
      suspensionWeeksRemaining: 0, cardHistory: [],
    };
    original.players[id] = { ...player, disciplinaryRecord: record };
    original.disciplinaryRecords[id] = record;
    await provider.saveState("slot_3", original, "Prior v5 career", { waitForCloud: true });
    const remote = JSON.parse(steamState.blobs.get(3)!);
    remote.state.players[id].disciplinaryRecord = record;
    steamState.blobs.set(3, JSON.stringify(remote));
    steamMock.getCloudSave.mockClear();
    expect(await provider.checkConflict("slot_3")).toBeNull();
    remote.state.disciplinaryRecords[id].yellowCards++;
    steamState.blobs.set(3, JSON.stringify(remote));
    expect(await provider.checkConflict("slot_3")).toMatchObject({
      local: { timestamp: remote.savedAt }, cloud: { timestamp: remote.savedAt },
    });
    expect(steamMock.getCloudSave).not.toHaveBeenCalled();
    await provider.delete("slot_3");
  });

  it("lists every occupied Steam slot without exceeding transfer capacity", async () => {
    const provider = createSaveProvider({ includeSteam: true });
    steamState.blobs.clear();
    for (const slot of [0, 1, 2, 3]) {
      steamState.blobs.set(
        slot,
        JSON.stringify(asRemoteRecord(slot, stateAt(20 + slot), Date.now() + slot)),
      );
    }

    steamMock.listCloudSaveMetadata.mockClear();
    steamMock.getCloudSave.mockClear();
    const steamEntries = (await provider.listSaves()).filter(entry => entry.source === "steam");
    expect(steamEntries.map(entry => entry.slot).sort()).toEqual([0, 1, 2, 3]);
    expect(steamMock.listCloudSaveMetadata).toHaveBeenCalledTimes(1);
    expect(steamMock.getCloudSave).not.toHaveBeenCalled();
  });

  it("restores a verified local generation before resolving its divergent cloud branch", async () => {
    // The previous test deliberately installed four independent remote careers.
    steamState.blobs.delete(3);
    await deleteSave(3);
    const provider = createSaveProvider({ includeSteam: true });
    await provider.save(
      "slot_3",
      JSON.stringify(stateAt(7)),
      "Verified local",
      { waitForCloud: true },
    );
    await provider.save(
      "slot_3",
      JSON.stringify(stateAt(8)),
      "Damaged head",
      { waitForCloud: true },
    );
    const mirrored = migrateSaveRecord(JSON.parse(steamState.blobs.get(3)!) as unknown);
    const remote = asRemoteRecord(3, stateAt(14), mirrored.savedAt + 120_000);
    steamState.blobs.set(3, JSON.stringify(remote));
    await overwriteHeadWithCorruptRecord(3);

    await expect(provider.checkConflict("slot_3")).resolves.toMatchObject({
      local: { preview: expect.stringContaining("Week 7") },
      cloud: { preview: expect.stringContaining("Week 14"), source: "steam" },
    });
    const resolved = await provider.resolveConflict("slot_3", "local");

    expect(JSON.parse(resolved.data)).toMatchObject({ currentWeek: 7 });
    expect(resolved.archived).toMatchObject({
      kind: "conflict-loser",
      source: "steam",
    });
    await expect(provider.loadFromSource("slot_3", "local")).resolves.toMatchObject({
      recovery: undefined,
    });
    const remoteAfter = migrateSaveRecord(
      JSON.parse(steamState.blobs.get(3)!) as unknown,
    );
    expect(remoteAfter.state.currentWeek).toBe(7);
  });
});
