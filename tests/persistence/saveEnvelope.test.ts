import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { generatePlayer } from "@/engine/players/generation";
import { compactSeasonRatings, readSeasonRatings } from "@/engine/players/seasonRatings";
import { RNG } from "@/engine/rng";
import golden from "../fixtures/saves/v5-save-record.json";
import {
  CURRENT_SAVE_SCHEMA_VERSION, createSaveEnvelope, extractSaveStatePayload, migrateSaveEnvelope, serializeSaveEnvelope,
} from "@/lib/saveEnvelope";
import { migrateSaveRecord, migrateSaveState } from "@/lib/db";
import { ratingStateSchemaVersion } from "../../electron/save-rating-codec";

const { packCareerTables } = createRequire(import.meta.url)("../../electron/save-career-tables.js") as { packCareerTables(state: unknown): unknown };

describe("v5 and v6 career envelopes", () => {
  it("preserves a native golden career and isolates both the live state and a second load", () => {
    const record = migrateSaveRecord(golden);
    expect(record.schemaVersion).toBe(6);
    expect(record.state.runManifest.rootSeed).toBe(record.state.seed);
    expect(record.state.runManifest.integrity).toBe("standard");
    expect(record.state).toEqual(golden.state);
    expect(migrateSaveState(extractSaveStatePayload(createSaveEnvelope(record.state)))).toEqual(record.state);
    expect(migrateSaveRecord(record)).toEqual(record);
    expect(record.state.scout).not.toBe(golden.state.scout);
  });

  it("retains mixed season histories and distinguishes recorded zero minutes from missing minutes", () => {
    const state = migrateSaveRecord(golden).state;
    const player = generatePlayer(new RNG("archive-rating-save"), {
      nationality: "English", position: "ST", clubId: "", ageRange: [25, 25], abilityRange: [120, 120],
    });
    const total = { season: 1, avgRating: 6.4, appearances: 3, goals: 1, assists: 0, cleanSheets: 0 };
    const legacy = { ...total, source: "earlier-career" };
    const withoutMinutes = { ...total, season: 2 };
    const withZeroMinutes = { ...total, season: 3, minutesPlayed: 0 };
    const rows = compactSeasonRatings([legacy, withoutMinutes, withZeroMinutes])!;
    expect(rows).toStrictEqual([legacy, [1, 2, 6.4, 3, 1, 0, 0], [1, 3, 6.4, 3, 1, 0, 0, 0]]);
    expect(compactSeasonRatings(rows)).toBe(rows);
    const input = { ...state, players: { [player.id]: { ...player, seasonRatings: rows } } };
    const record = { ...golden, ...createSaveEnvelope(input, golden.savedAt) };
    const serialized = JSON.parse(serializeSaveEnvelope(record));
    expect(serialized.schemaVersion).toBe(8);
    const loaded = migrateSaveRecord(serialized).state;
    const history = readSeasonRatings(loaded.players[player.id]);
    expect(history).toStrictEqual([legacy, withoutMinutes, withZeroMinutes]);
    expect(Object.hasOwn(history[1], "minutesPlayed")).toBe(false);
    expect(migrateSaveState(loaded)).toEqual(loaded);
    expect(() => migrateSaveRecord({ ...serialized, schemaVersion: 7 })).toThrow(/version 8 envelope/);

    const tablePacked = packCareerTables({ ...input, players: {
      ...input.players, second: { ...input.players[player.id], id: "second" },
    } });
    expect(ratingStateSchemaVersion(tablePacked)).toBe(7);
    expect(readSeasonRatings(migrateSaveRecord({ ...record, state: tablePacked }).state.players[player.id])).toStrictEqual(history);
    expect(() => migrateSaveRecord({ ...record, schemaVersion: 7, state: tablePacked })).toThrow(/version 8 envelope/);

    const corrupt = { ...input, players: { [player.id]: { ...player, seasonRatings: [[1, 3, 6.4, 3, 1, 0, 0, null]] } } };
    expect(() => migrateSaveState(corrupt)).toThrow(/invalid archived season rating/);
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
