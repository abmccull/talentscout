import "fake-indexeddb/auto";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import golden from "../fixtures/saves/v5-save-record.json";
import { db, saveGameWithResult, setPersistenceFaultInjectorForTests, loadGameWithRecovery, listSaveArchives } from "@/lib/db";
import { createSaveRecord, migrateSaveRecord, prepareGameplaySave } from "@/lib/localSaveCodec";
import { captureObservationWorld } from "@/lib/observationSaveSnapshot";
import { gzipBytes } from "@/lib/saveCompression";
import { serializeSaveEnvelope } from "@/lib/saveEnvelope";

it.each([7, 8, 9, 10])("keeps slot format %s through smaller saves, the gameplay worker, interruption and portable export", async (schemaVersion) => {
  const slot = schemaVersion - 7;
  const state = migrateSaveRecord(golden).state;
  const previous = createSaveRecord(slot, "My career", state, 121);
  const { state: body, ...meta } = previous;
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const head = { ...meta, schemaVersion, fieldworkSlot: slot, storageRevision: 2, logicalBytes: bytes.length, compressedState: await gzipBytes(bytes) };
  await db.saves.put(head);
  const snapshot = { world: captureObservationWorld(body), session: "null", lastSaved: 121 };
  const prepared = await prepareGameplaySave({ slot, name: "Refiled", snapshot, savedAt: 124, playerExperience: previous.playerExperience!, previous: head });
  expect(prepared.record.schemaVersion).toBe(schemaVersion);
  expect(prepared.packed?.schemaVersion).toBe(schemaVersion);
  expect(JSON.parse(gunzipSync(prepared.packed!.compressedState).toString()).reflectionJournal).toEqual(body.reflectionJournal);
  setPersistenceFaultInjectorForTests(stage => { if (stage === "after-head-before-commit") throw Error("simulated interruption"); });
  try {
    await expect(saveGameWithResult(slot, "Refiled", body)).rejects.toThrow("simulated interruption");
    expect(await db.saves.get(slot)).toEqual(head);
  } finally { setPersistenceFaultInjectorForTests(null); }
  const saved = await saveGameWithResult(slot, "Refiled", body);
  expect(saved.record.schemaVersion).toBe(schemaVersion);
  expect((await db.saveMetadata.get(slot))?.schemaVersion).toBe(schemaVersion);
  expect((await loadGameWithRecovery(slot))?.state.reflectionJournal).toEqual(body.reflectionJournal);
  const portable = JSON.parse(serializeSaveEnvelope(saved.record));
  expect(portable.schemaVersion).toBe(schemaVersion);
  expect(migrateSaveRecord(portable).state.reflectionJournal).toEqual(body.reflectionJournal);
});

it("preserves the verified v7 backup after upgrading and resaving a compact v8 career", async () => {
  const slot = 5;
  const state = migrateSaveRecord(golden).state;
  const previous = createSaveRecord(slot, "Before compact archive", state, 121);
  const { state: body, ...meta } = previous;
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const source = { ...meta, schemaVersion: 7, fieldworkSlot: slot, storageRevision: 2, logicalBytes: bytes.length, compressedState: await gzipBytes(bytes) };
  await db.saves.put(source);
  const player = generatePlayer(new RNG("compact-persistence-player"), {
    nationality: "English", clubId: "", position: "CM", ageRange: [26, 26], abilityRange: [90, 90],
  });
  player.seasonRatings = [[1, 1, 6, 2, 1, 0, 0]];
  const expanded = { ...state, players: { [player.id]: player } };
  for (let index = 0; index < 5; index++) {
    expect((await saveGameWithResult(slot, `Compact career ${index}`, expanded)).record.schemaVersion).toBe(8);
  }
  const retained = (await listSaveArchives(slot)).find(entry => entry.reason === "Original career before the archive upgrade");
  expect(retained).toMatchObject({ savedAt: 121, reason: "Original career before the archive upgrade" });
  expect((await db.saveArchives.get(retained!.id))?.record).toMatchObject({ schemaVersion: 7, compressedState: source.compressedState });
  expect((await loadGameWithRecovery(slot))?.state.players[player.id].seasonRatings).toEqual(player.seasonRatings);
});
