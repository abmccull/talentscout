import "fake-indexeddb/auto";
import { createRequire } from "node:module";
import { gzipSync, gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import type { GameState, ScoutReport, ScoutingDecisionReceipt } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import {
  compactArchivedDecisionEvidence,
  readDecisionEvidenceObservationIds,
  readScoutingDecisionReceipt,
} from "@/engine/reports/archivedDecisionEvidence";
import { db, listSaveArchives, loadGame, saveGameWithResult } from "@/lib/db";
import { createSaveRecord, migrateSaveRecord } from "@/lib/localSaveCodec";
import { serializeSaveEnvelope } from "@/lib/saveEnvelope";
import { encodeSaveStateDirect } from "@/lib/saveStateEncoding";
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

function report(id: string, submittedSeason = 2): ScoutReport {
  const observationIds = ["dated-archival-observation-future-star-123", "different-verified-visit-equal-value", "dated-archival-observation-future-star-123"];
  const receipt = { id: `${id}-decision`, action: "pass", week: 5, season: submittedSeason, conviction: "note",
    evidenceCardIds: [], evidenceObservationIds: [...observationIds], summary: "Wait for an independent visit." } satisfies ScoutingDecisionReceipt;
  return { id, playerId: "academy-player", scoutId: "scout", submittedWeek: 5, submittedSeason,
    evidenceObservationIds: observationIds, decisionReceipt: receipt,
    attributeAssessments: [], strengths: [], weaknesses: [], conviction: "note", qualityScore: 71,
    summary: "May be ready after a second independent visit.", estimatedValue: 0 };
}

it("shares only an old receipt's exactly equal ordered evidence and retains all other facts", () => {
  const old = report("old");
  const current = report("current", 9);
  const distinct = report("distinct");
  const [first, second] = distinct.evidenceObservationIds!;
  (distinct.decisionReceipt as ScoutingDecisionReceipt).evidenceObservationIds = [second, first, first];
  const before = { old, current, distinct };
  const packed = compactArchivedDecisionEvidence(before, 10);
  expect(packed.current).toBe(current);
  expect(packed.distinct).toBe(distinct);
  expect(packed.old.decisionReceipt).toMatchObject({ sharesReportObservationIds: true });
  const restored = JSON.parse(JSON.stringify(packed.old)) as ScoutReport;
  expect(readScoutingDecisionReceipt(restored)).toStrictEqual(old.decisionReceipt);
  expect(readDecisionEvidenceObservationIds(restored)).toStrictEqual(old.evidenceObservationIds);
  expect(old.decisionReceipt?.evidenceObservationIds).toStrictEqual(old.evidenceObservationIds);
  expect(compactArchivedDecisionEvidence(packed, 10)).toBe(packed);
});

it("requires v10, preserves the exact v9 predecessor and rejects malformed shared evidence", async () => {
  const slot = 4;
  const base = migrateSaveRecord(golden).state;
  const rng = new RNG("report-upgrade-generated-signed-zero");
  const player = Array.from({ length: 32 }, () => generatePlayer(rng, {
    nationality: "English", clubId: "", position: "CM", ageRange: [25, 25], abilityRange: [100, 100],
  })).find(({ personalityProfile }) =>
    Object.is(personalityProfile?.bigMatchModifier, -0) || Object.is(personalityProfile?.dressingRoomImpact, -0)
  );
  if (!player) throw new Error("The upgrade fixture needs a generated signed-zero personality modifier.");
  const old: GameState = {
    ...base,
    currentSeason: 10,
    players: { ...base.players, [player.id]: player },
    reports: { test: report("test") },
  };
  const updated = { ...old, reports: compactArchivedDecisionEvidence(old.reports, old.currentSeason) };
  const previous = { ...createSaveRecord(slot, "Previous v9", old, 120), schemaVersion: 9 };
  const { state: previousBody, ...metadata } = previous;
  const head = { ...metadata, ...await encodeSaveStateDirect(previousBody), schemaVersion: 9, fieldworkSlot: slot, storageRevision: 2 };
  await db.saves.put(head);
  for (let index = 0; index < 5; index++) {
    expect((await saveGameWithResult(slot, `Compact v10 ${index}`, updated)).record.schemaVersion).toBe(10);
  }
  const retained = (await listSaveArchives(slot)).find(row => row.reason === "Original career before the loan and report archive upgrade");
  expect((await db.saveArchives.get(retained!.id))?.record).toMatchObject({ schemaVersion: 9, compressedState: head.compressedState });
  expect((await loadGame(slot))?.players[player.id].personalityProfile)
    .toEqual(JSON.parse(JSON.stringify(player.personalityProfile)));

  const cloud = account();
  const original = steam.commitRevision(cloud, slot, gzipSync(serializeSaveEnvelope(previous)), "gzip", "empty");
  const originalFiles = [...cloud.files].filter(([name]) => name.startsWith("tsv9_") && name.includes(original));
  expect(originalFiles.length).toBeGreaterThan(0);
  let parent = original;
  const portable = JSON.parse(serializeSaveEnvelope(createSaveRecord(slot, "Compact v10", updated, 200)));
  expect(portable.schemaVersion).toBe(10);
  expect(() => migrateSaveRecord({ ...portable, schemaVersion: 9 })).toThrow(/version 10 envelope/);
  for (const savedAt of [200, 300, 400]) {
    parent = steam.commitRevision(cloud, slot, gzipSync(JSON.stringify({ ...portable, savedAt })), "gzip", parent);
  }
  expect(cloud.files.has(`tsv10_base_${slot}_${original}.json`)).toBe(true);
  const current = migrateSaveRecord(JSON.parse(gunzipSync(steam.readRevision(cloud, slot, undefined, parent)).toString()));
  expect(readScoutingDecisionReceipt(current.state.reports.test)).toStrictEqual(old.reports.test.decisionReceipt);
  for (const [name, contents] of originalFiles) expect(cloud.files.get(name)).toBe(contents);

  const corrupt = { ...current.state.reports.test, evidenceObservationIds: [] };
  expect(() => migrateSaveRecord({ ...golden, schemaVersion: 10, state: { ...current.state, reports: { test: corrupt } } }))
    .toThrow(/invalid archived decision evidence/);
});
