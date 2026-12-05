import "fake-indexeddb/auto";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import golden from "../fixtures/saves/v5-save-record.json";
import { db, saveGameWithResult, setPersistenceFaultInjectorForTests, loadGameWithRecovery } from "@/lib/db";
import { createSaveRecord, migrateSaveRecord, prepareGameplaySave } from "@/lib/localSaveCodec";
import { captureObservationWorld } from "@/lib/observationSaveSnapshot";
import { gzipBytes } from "@/lib/saveCompression";
import { serializeSaveEnvelope } from "@/lib/saveEnvelope";

it("keeps the slot’s newest format through a smaller manual save, gameplay worker, interrupted save and portable export", async () => {
  const slot = 3;
  const state = migrateSaveRecord(golden).state;
  const previous = createSaveRecord(slot, "My career", state, 121);
  const { state: body, ...meta } = previous;
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const head = { ...meta, schemaVersion: 7, fieldworkSlot: slot, storageRevision: 2, logicalBytes: bytes.length, compressedState: await gzipBytes(bytes) };
  await db.saves.put(head);
  const snapshot = { world: captureObservationWorld(body), session: "null", lastSaved: 121 };
  const prepared = await prepareGameplaySave({ slot, name: "Refiled", snapshot, savedAt: 124, playerExperience: previous.playerExperience!, previous: head });
  expect(prepared.record.schemaVersion).toBe(7);
  expect(prepared.packed?.schemaVersion).toBe(7);
  expect(JSON.parse(gunzipSync(prepared.packed!.compressedState).toString()).reflectionJournal).toEqual(body.reflectionJournal);
  setPersistenceFaultInjectorForTests(stage => { if (stage === "after-head-before-commit") throw Error("simulated interruption"); });
  try {
    await expect(saveGameWithResult(slot, "Refiled", body)).rejects.toThrow("simulated interruption");
    expect(await db.saves.get(slot)).toEqual(head);
  } finally { setPersistenceFaultInjectorForTests(null); }
  const saved = await saveGameWithResult(slot, "Refiled", body);
  expect(saved.record.schemaVersion).toBe(7);
  expect((await db.saveMetadata.get(slot))?.schemaVersion).toBe(7);
  expect((await loadGameWithRecovery(slot))?.state.reflectionJournal).toEqual(body.reflectionJournal);
  const portable = JSON.parse(serializeSaveEnvelope(saved.record));
  expect(portable.schemaVersion).toBe(7);
  expect(migrateSaveRecord(portable).state.reflectionJournal).toEqual(body.reflectionJournal);
});
