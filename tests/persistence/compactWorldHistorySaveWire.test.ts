import "fake-indexeddb/auto";
import { createRequire } from "node:module";
import { gzipSync, gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import { packArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import type { PlayerSeasonHistory } from "@/engine/world/worldHistoryTypes";
import { db, listSaveArchives, loadGame, saveGameWithResult } from "@/lib/db";
import { createSaveRecord, migrateSaveRecord } from "@/lib/localSaveCodec";
import { encodeSaveStateDirect } from "@/lib/saveStateEncoding";
import { serializeSaveEnvelope } from "@/lib/saveEnvelope";
import golden from "../fixtures/saves/v5-save-record.json";

const require = createRequire(import.meta.url);
const steam = require("../../electron/steam-cloud.js") as {
  commitRevision(cloud: ReturnType<typeof account>, slot: number, bytes: Buffer, encoding: string, guard: string): string;
  readRevision(cloud: ReturnType<typeof account>, slot: number, reserve?: undefined, id?: string): Buffer;
};

function account() {
  const files = new Map<string, string>();
  return { files, listFiles: () => [...files].map(([name, value]) => ({ name, size: BigInt(Buffer.byteLength(value)) })),
    writeFile: (name: string, value: string) => { files.set(name, value); return true; },
    readFile: (name: string) => files.get(name), deleteFile: (name: string) => files.delete(name) };
}

function pair(): { old: GameState; packed: GameState } {
  const base = migrateSaveRecord(golden).state;
  const player = generatePlayer(new RNG("world-history-wire"), {
    nationality: "English", clubId: "", position: "CM", ageRange: [25, 25], abilityRange: [100, 100],
  });
  player.seasonRatings = [[1, 1, 6.2, 3, 0, 1, 0]];
  const summary: PlayerSeasonHistory = { playerId: player.id, firstName: player.firstName, lastName: player.lastName,
    nationality: "English", age: 24, position: "CM", currentAbility: 100, marketValue: 450000,
    status: "freeAgent", movementEventIds: [] };
  const year = { season: 1, recordedAfterTotalWeeks: 46, players: [summary], leagues: [], clubs: [] };
  const old: GameState = { ...base, currentSeason: 2, players: { [player.id]: player },
    worldHistory: { version: 1, latestRecordedSeason: 1, seasons: [year] } };
  const compact = packArchivedPlayerSeason(summary);
  expect(Array.isArray(compact)).toBe(true);
  return { old, packed: { ...old, worldHistory: { ...old.worldHistory!, seasons: [{ ...year, players: [compact] }] } } };
}

it("requires v9 only for compact history and protects the exact v8 copy in IndexedDB and Steam", async () => {
  const slot = 5;
  const { old, packed } = pair();
  const legacy: GameState = { ...old, players: Object.fromEntries(Object.entries(old.players)
    .map(([id, player]) => [id, { ...player, seasonRatings: [] }])) };
  const former = createSaveRecord(slot, "Original v7", legacy, 50);
  const { state: legacyBody, ...formerMeta } = former;
  const formerHead = { ...formerMeta, ...await encodeSaveStateDirect(legacyBody), schemaVersion: 7, fieldworkSlot: slot, storageRevision: 2 };
  await db.saves.put(formerHead);
  expect((await saveGameWithResult(slot, "Original v8", old)).record.schemaVersion).toBe(8);
  const previous = (await db.saves.get(slot))!;
  for (let index = 0; index < 5; index++) {
    expect((await saveGameWithResult(slot, `Compact v9 ${index}`, packed)).record.schemaVersion).toBe(9);
  }
  const recovery = await listSaveArchives(slot);
  const retained = recovery.find(row => row.reason === "Original career before the world history upgrade");
  const retainedV7 = recovery.find(row => row.reason === "Original career before the archive upgrade");
  expect((await db.saveArchives.get(retained!.id))?.record).toMatchObject({ schemaVersion: 8, compressedState: previous.compressedState });
  expect((await db.saveArchives.get(retainedV7!.id))?.record).toMatchObject({ schemaVersion: 7, compressedState: formerHead.compressedState });
  expect((await loadGame(slot))?.worldHistory).toEqual(packed.worldHistory);

  const cloud = account();
  const original = createSaveRecord(slot, "Original v8", old, 100);
  const oldest = steam.commitRevision(cloud, slot, gzipSync(serializeSaveEnvelope({ ...former, schemaVersion: 7 })), "gzip", "empty");
  const first = steam.commitRevision(cloud, slot, gzipSync(serializeSaveEnvelope(original)), "gzip", oldest);
  let parent = first;
  for (const savedAt of [200, 300, 400]) {
    const updated = createSaveRecord(slot, "Compact v9", packed, savedAt);
    const portable = JSON.parse(serializeSaveEnvelope(updated));
    expect(portable.schemaVersion).toBe(9);
    expect(() => migrateSaveRecord({ ...portable, schemaVersion: 8 })).toThrow(/version 9 envelope/);
    parent = steam.commitRevision(cloud, slot, gzipSync(JSON.stringify(portable)), "gzip", parent);
  }
  expect(cloud.files.has(`tsv9_base_${slot}_${first}.json`)).toBe(true);
  expect(cloud.files.has(`tsv8_base_${slot}_${oldest}.json`)).toBe(true);
  expect([...cloud.files.keys()].some(file => file.startsWith(`tsv7_${slot}_s_${oldest}_`))).toBe(true);
  expect([...cloud.files.keys()].some(file => file.startsWith(`tsv8_${slot}_s_${first}_`))).toBe(true);
  const restored = JSON.parse(gunzipSync(steam.readRevision(cloud, slot, undefined, parent)).toString());
  expect(migrateSaveRecord(restored)).toMatchObject({ schemaVersion: 9, state: { worldHistory: packed.worldHistory } });
  expect(() => steam.commitRevision(cloud, slot, gzipSync(serializeSaveEnvelope({ ...original, savedAt: 500 })), "gzip", parent)).toThrow(/newer save format/);
});

it("rejects corrupt tuple rows within a v9 history before returning the save", () => {
  const { packed } = pair();
  const year = packed.worldHistory!.seasons[0];
  const broken = { ...packed, worldHistory: { ...packed.worldHistory, seasons: [{ ...year, clubs: [[2]] }] } };
  expect(() => migrateSaveRecord({ ...golden, schemaVersion: 9, state: broken })).toThrow(/invalid archived world history snapshot/);
  expect(() => migrateSaveRecord({ ...golden, schemaVersion: 8, state: broken })).toThrow(/version 9 envelope/);
});
