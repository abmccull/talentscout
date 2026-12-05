import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import driver from "../electron/steam-cloud.js";
import codec from "../electron/save-rating-codec.js";

// Inputs are expanded GameState exports from two consecutive mature career checkpoints.
// All writes stay in this process. No Steam session or local player profile is opened.
const [previousPath, currentPath, rolloverPath] = process.argv.slice(2);
if (!previousPath || !currentPath || !rolloverPath) {
  throw new Error("Provide paths to the prior, current and rollover GameState JSON files.");
}
const files = new Map();
const store = {
  listFiles: () => [...files].map(([name, value]) => ({ name, size: BigInt(Buffer.byteLength(value)) })),
  readFile: name => files.get(name),
  writeFile(name, value) { files.set(name, value); return true; },
  deleteFile: name => files.delete(name),
};
const heads = Array(6).fill("empty");
const versions = Array(6).fill(5);
const observations = [];
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

function checkpoint(file) {
  const bytes = readFileSync(file);
  const raw = JSON.parse((file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"));
  const encoded = codec.serializeRatingState(raw);
  const header = {
    schemaVersion: encoded.schemaVersion, season: raw.currentSeason, week: raw.currentWeek, scoutName: "Release Soak",
    name: "Mature capacity replay", specialization: "youth", reputation: raw.scout.reputation,
    savedAt: Date.UTC(2026, 0, 1) + (raw.currentSeason * 52 + raw.currentWeek) * 1000,
  };
  return { header, bytes(slot) {
    const schemaVersion = Math.max(versions[slot], header.schemaVersion);
    const prefix = JSON.stringify({ ...header, schemaVersion, slot }).slice(0, -1);
    return Buffer.from(prefix + ',"state":' + encoded.text + '}');
  }};
}

function replay(file, slots) {
  const career = checkpoint(file);
  let largest = 0;
  for (const slot of slots) {
    const bytes = career.bytes(slot);
    const id = driver.commitRevision(store, slot, bytes, "utf8", heads[slot]);
    const restored = gunzipSync(driver.readRevision(store, slot, undefined, id));
    assert.equal(sha(restored), sha(bytes));
    heads[slot] = id;
    versions[slot] = Math.max(versions[slot], career.header.schemaVersion);
    largest = Math.max(largest, files.get([...files.keys()].find(name => name.includes(id)))?.length ?? 0);
    globalThis.gc?.();
  }
  const entries = driver.listRevisions(store);
  for (const slot of slots) {
    const meta = entries.find(row => row.slot === slot);
    assert.equal(meta.week, career.header.week);
    assert.equal(meta.season, career.header.season);
  }
  const result = { season: career.header.season, week: career.header.week, slots, largestWireBytes: largest,
    totalBytes: store.listFiles().reduce((sum, file) => sum + Number(file.size), 0), totalFiles: files.size };
  observations.push(result);
  console.log(JSON.stringify(result));
}
replay(previousPath, [0,1,2,3,4,5]);
const recoveryIds = [...heads];
replay(currentPath, [0,1,2,3,4,5]);
assert.equal(files.size, 13);
for (const id of recoveryIds) assert([...files.keys()].some(name => name.split("_")[3] === id));
replay(rolloverPath, [0]);
assert.equal(files.size, 13);
const before = new Map(files);
const full = { ...store, listFiles: () => [...store.listFiles(), { name: "other", size: BigInt(driver.ACCOUNT_BYTES) }] };
assert.throws(() => driver.commitRevision(full, 0, null, "utf8", heads[0], Date.now()), /capacity is full/);
assert.deepEqual(files, before);
const exhausted = { ...store, listFiles: () => [...store.listFiles(), ...Array.from({ length: driver.ACCOUNT_FILES - files.size }, (_, i) => ({ name: "other" + i, size: 1n }))] };
assert.throws(() => driver.commitRevision(exhausted, 0, null, "utf8", heads[0], Date.now()), /capacity is full/);
assert.deepEqual(files, before);
console.log(JSON.stringify({ byteLimit: driver.ACCOUNT_BYTES, fileLimit: driver.ACCOUNT_FILES,
  blockedWritesPreservedAllFiles: true, successfulLocalDriverRoundTrips: 13, observations }));
