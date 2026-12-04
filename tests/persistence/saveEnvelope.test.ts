import { describe, expect, it } from "vitest";
import golden from "../fixtures/saves/v5-save-record.json";
import {
  CURRENT_SAVE_SCHEMA_VERSION, createSaveEnvelope, extractSaveStatePayload, migrateSaveEnvelope,
} from "@/lib/saveEnvelope";
import { migrateSaveRecord, migrateSaveState } from "@/lib/db";

describe("v5 and v6 career envelopes", () => {
  it("preserves a native golden career and isolates both the live state and a second load", () => {
    const record = migrateSaveRecord(golden);
    expect(record.schemaVersion).toBe(CURRENT_SAVE_SCHEMA_VERSION);
    expect(record.state.runManifest.rootSeed).toBe(record.state.seed);
    expect(record.state.runManifest.integrity).toBe("standard");
    expect(record.state).toEqual(golden.state);
    expect(migrateSaveState(extractSaveStatePayload(createSaveEnvelope(record.state)))).toEqual(record.state);
    expect(migrateSaveRecord(record)).toEqual(record);
    expect(record.state.scout).not.toBe(golden.state.scout);
  });

  it.each([undefined, 0, 1, 2, 3, 4])("rejects development schema %s before reading its payload", (schemaVersion) => {
    const raw = { schemaVersion, get state() { throw new Error("legacy data accessed"); } };
    expect(() => migrateSaveEnvelope(raw)).toThrowError(expect.objectContaining({code: "UNSUPPORTED_VERSION"}));
    expect(() => migrateSaveRecord(raw)).toThrow(/earlier development build/);
    expect(() => extractSaveStatePayload(golden.state)).toThrowError(expect.objectContaining({code: "UNSUPPORTED_VERSION"}));
  });

  it.each([-1, 1.5, "5", null])("rejects malformed schema %s", (schemaVersion) => {
    expect(() => migrateSaveEnvelope({...golden, schemaVersion})).toThrowError(expect.objectContaining({code: "INVALID_VERSION"}));
  });

  it("distinguishes a future schema from a damaged current envelope", () => {
    expect(() => migrateSaveRecord({...golden, schemaVersion: CURRENT_SAVE_SCHEMA_VERSION + 1})).toThrowError(expect.objectContaining({code: "FUTURE_VERSION"}));
    for (const invalid of [{state: null}, {savedAt: -1}, {buildVersion: ""}, {slot: 6}, {name: ""}]) {
      expect(() => migrateSaveRecord({...golden, ...invalid})).toThrowError(expect.objectContaining({code: "CORRUPT_SAVE"}));
    }
  });

  it("rejects relabelled old payloads, a changed seed and forged run identity without rewriting any evidence", () => {
    const base = golden.state;
    for (const invalid of [
      {seed: "replaced-root"}, {runManifest: {...base.runManifest, fingerprint: "changed"}},
      {runManifest: {...base.runManifest, integrity: "legacy-import"}},
      {scout: {...base.scout, skills: null}}, {assistantScouts: []}, {observations: []},
    ]) {
      const rejected = {...golden, state: {...base, ...invalid}};
      const original = structuredClone(rejected);
      expect(() => migrateSaveRecord(rejected)).toThrowError(expect.objectContaining({code: "CORRUPT_SAVE"}));
      expect(rejected).toEqual(original);
    }
  });

  it("uses career metadata from the validated state", () => {
    const record = migrateSaveRecord({...golden, season: 99, week: 45, scoutName: "Stale name", reputation: 99});
    expect(record).toMatchObject({season: golden.state.currentSeason, week: golden.state.currentWeek,
      reputation: golden.state.scout.reputation, scoutName: golden.scoutName});
  });
});
