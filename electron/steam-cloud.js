"use strict";

const { createHash } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { packSaveRecord } = require("./save-rating-codec");
const { MAX_SAVE_PAYLOAD_BYTES, decodeUtf8SavePayload } = require("./save-transfer");

const STEAM_USER_QUOTA_BYTES = 12 * 1024 * 1024;
const INDEX_FILE = "talentscout_meta_index.json";
const INDEX_LIMIT = 4096;
const PREFIX = "TSGZ1:";

function assertCloudEnabled(cloud) {
  if (!cloud) throw new Error("Steam Cloud is unavailable.");
  if (cloud.isEnabledForAccount?.() === false || cloud.isEnabledForApp?.() === false) {
    throw new Error("Steam Cloud is disabled. Enable it for this game in Steam settings to sync.");
  }
  return cloud;
}

function slotFile(slot) {
  if (!/^[0-5]$/.test(String(slot))) throw new RangeError("Invalid Steam Cloud save slot");
  return `talentscout_${slot}.json`;
}

function inventory(cloud) {
  const files = new Map();
  for (const { name, size } of cloud.listFiles()) {
    const bytes = Number(size);
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("Invalid Steam Cloud file inventory.");
    files.set(name, bytes);
  }
  return files;
}

function digest(wire) {
  return createHash("sha256").update(wire, "utf8").digest("hex");
}

function revisionConflict(message) {
  return new Error(`STEAM_CLOUD_CONFLICT: ${message}`);
}

function assertExpectedDigest(value) {
  if (value !== undefined && (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value))) {
    throw new Error("Invalid expected Steam Cloud revision.");
  }
}

function readBounded(cloud, files, name, limit) {
  const size = files.get(name);
  if (size === undefined) return null;
  if (size < 1 || size > limit) throw new Error(`Steam Cloud file ${name} exceeds its storage limit.`);
  const text = cloud.readFile(name);
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") !== size) {
    throw revisionConflict(`Steam Cloud file ${name} changed while it was being read.`);
  }
  return text;
}

function unpack(input) {
  return gunzipSync(input, { maxOutputLength: MAX_SAVE_PAYLOAD_BYTES });
}

function readGzip(wire) {
  if (!wire.startsWith(PREFIX)) throw new Error("This Steam Cloud save requires a different save format.");
  const base64 = wire.slice(PREFIX.length);
  const gzip = Buffer.from(base64, "base64");
  if (!gzip.length || gzip.toString("base64") !== base64) throw new Error("Invalid Steam Cloud encoding.");
  return gzip;
}

function shortText(value, maxBytes) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid Steam Cloud save label.");
  // Only the preview has a byte budget. The complete name remains in the saved record.
  let result = "";
  let length = 0;
  for (const char of value.trim()) {
    if (char.codePointAt(0) < 32) continue;
    const bytes = Buffer.byteLength(char);
    if (length + bytes > maxBytes) break;
    result += char;
    length += bytes;
  }
  if (!result) throw new Error("Invalid Steam Cloud save label.");
  return result;
}

function slotMetadata(record, slot) {
  if (!record || record.slot !== slot || record.schemaVersion !== 5 ||
      !Number.isSafeInteger(record.savedAt) || record.savedAt < 0 ||
      !Number.isSafeInteger(record.season) || record.season < 1 ||
      !Number.isSafeInteger(record.week) || record.week < 1 ||
      !Number.isFinite(record.reputation) || record.reputation < 0 || record.reputation > 100) {
    throw new Error("Invalid Steam Cloud save metadata.");
  }
  return {
    slot, savedAt: record.savedAt, season: record.season, week: record.week, reputation: record.reputation,
    name: shortText(record.name, 64), scoutName: shortText(record.scoutName, 64),
    specialization: shortText(record.specialization, 24),
  };
}

function validateRow(row) {
  if (!row || !Number.isInteger(row.slot) || row.slot < 0 || row.slot > 5 ||
      typeof row.digest !== "string" || !/^[a-f0-9]{64}$/.test(row.digest) ||
      typeof row.contentDigest !== "string" || !/^[a-f0-9]{64}$/.test(row.contentDigest) || !Number.isSafeInteger(row.bytes) ||
      row.bytes < 1 || row.bytes > STEAM_USER_QUOTA_BYTES) throw new Error("Invalid Steam Cloud index entry.");
  return { ...slotMetadata({ ...row, schemaVersion: 5 }, row.slot), bytes: row.bytes, digest: row.digest,
    contentDigest: row.contentDigest, ...(row.requiresReview === true ? { requiresReview: true } : {}) };
}

function contentDigest(record) {
  return digest(JSON.stringify([record.name, record.state, record.playerExperience ?? null]));
}

function metadataFromWire(wire, slot, requiresReview) {
  try {
    const record = JSON.parse(decodeUtf8SavePayload(unpack(readGzip(wire))));
    if (!record.state || typeof record.state !== "object" || Array.isArray(record.state)) throw new Error("Invalid save state.");
    return { ...slotMetadata(record, slot), bytes: Buffer.byteLength(wire), digest: digest(wire),
      contentDigest: contentDigest(record), ...(requiresReview ? { requiresReview: true } : {}) };
  } catch {
    throw revisionConflict("Another device changed this Steam Cloud slot and its contents could not be verified.");
  }
}

function withChange(entries, slot, next) {
  const result = entries.filter(row => row.slot !== slot);
  if (next) result.push(next);
  return result.sort((a, b) => a.slot - b.slot);
}

function readIndex(cloud, files) {
  const raw = readBounded(cloud, files, INDEX_FILE, INDEX_LIMIT - 1);
  if (raw === null) return { entries: [], raw };
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.entries) || data.entries.length > 6) throw new Error("Invalid Steam Cloud metadata index.");
  let entries = data.entries.map(validateRow);
  if (new Set(entries.map(row => row.slot)).size !== entries.length) throw new Error("Duplicate Steam Cloud index slot.");
  if (data.pending) {
    // Steam Remote Storage has no multi-file transaction. A journal written before
    // the slot lets a subsequent launch recover either complete generation.
    const { slot, next } = data.pending;
    if (!Number.isInteger(slot) || slot < 0 || slot > 5) throw new Error("Invalid Steam Cloud journal slot.");
    const wire = readBounded(cloud, files, slotFile(slot), STEAM_USER_QUOTA_BYTES);
    const actual = wire === null ? null : digest(wire);
    if (data.pending.removing !== undefined) {
      // A compact tombstone is smaller than the old row: deletion can free space
      // even when the account has no room to stage a second copy of the metadata.
      if (!/^[a-f0-9]{64}$/.test(data.pending.removing)) throw new Error("Invalid cloud deletion journal.");
      if (wire !== null) {
        entries = withChange(entries, slot, metadataFromWire(wire, slot, actual !== data.pending.removing));
      }
    } else {
      const after = validateRow(next);
      if (after.slot !== slot) throw new Error("Mismatched Steam Cloud journal slot.");
      const before = entries.find(row => row.slot === slot);
      if (actual === after.digest) entries = withChange(entries, slot, after);
      else if (actual !== (before?.digest ?? null)) {
        if (wire === null) throw revisionConflict("Another device removed the Steam Cloud slot during sync. Refresh after Steam finishes syncing.");
        entries = withChange(entries, slot, metadataFromWire(wire, slot, true));
      }
    }
  }
  return { entries, raw };
}

function encodedIndex(entries, pending) {
  const raw = JSON.stringify({ version: 1, entries, ...(pending ? { pending } : {}) });
  if (Buffer.byteLength(raw) >= INDEX_LIMIT) throw new Error("Steam Cloud metadata index is too large.");
  return raw;
}

function assertIndexUnchanged(cloud, expected) {
  const current = readBounded(cloud, inventory(cloud), INDEX_FILE, INDEX_LIMIT - 1);
  if (current !== expected) throw revisionConflict("The Steam Cloud index changed on another device. Refresh before syncing.");
}

function listMetadata(cloud) {
  assertCloudEnabled(cloud);
  const { entries } = readIndex(cloud, inventory(cloud));
  return entries.map(({ bytes, ...meta }) => meta);
}

function readSlot(cloud, slot, reserve = () => {}, expectedDigest) {
  assertExpectedDigest(expectedDigest);
  assertCloudEnabled(cloud);
  const name = slotFile(slot);
  const files = inventory(cloud);
  if (!files.has(name)) return null;
  reserve(files.get(name));
  const wire = readBounded(cloud, files, name, STEAM_USER_QUOTA_BYTES);
  if (expectedDigest !== undefined && digest(wire) !== expectedDigest) {
    throw revisionConflict("The Steam Cloud copy changed after the conflict was reviewed. Refresh the save list.");
  }
  return readGzip(wire);
}

function commitSlot(cloud, slot, binary, encoding, expectedDigest) {
  assertExpectedDigest(expectedDigest);
  assertCloudEnabled(cloud);
  const name = slotFile(slot);
  const files = inventory(cloud);
  const { entries, raw } = readIndex(cloud, files);
  const before = entries.find(row => row.slot === slot);
  const previous = readBounded(cloud, files, name, STEAM_USER_QUOTA_BYTES);
  if ((before?.digest ?? null) !== (previous === null ? null : digest(previous))) {
    throw revisionConflict("Steam Cloud contains a different save in this slot. Its existing copy was preserved.");
  }
  let wire = null;
  let next = null;
  if (binary !== null) {
    if (encoding !== "utf8" && encoding !== "gzip") throw new Error("Invalid Steam Cloud transfer encoding.");
    const json = decodeUtf8SavePayload(encoding === "gzip" ? unpack(binary) : binary);
    const record = JSON.parse(json);
    const metadata = slotMetadata(record, slot);
    if (!record.state || typeof record.state !== "object" || Array.isArray(record.state)) throw new Error("Missing Steam Cloud save state.");
    const packed = packSaveRecord(record);
    const wireJson = packed === record ? json : JSON.stringify(packed);
    wire = PREFIX + gzipSync(wireJson, { level: 6 }).toString("base64");
    next = { ...metadata, bytes: Buffer.byteLength(wire), digest: digest(wire), contentDigest: contentDigest(packed) };
    if (expectedDigest !== undefined && before?.digest !== next.digest && before?.digest !== expectedDigest) {
      throw revisionConflict("The Steam Cloud copy changed after the conflict was reviewed. Its existing copy was preserved.");
    }
    if (expectedDigest === undefined && before && !before.requiresReview && before.digest !== next.digest && before.savedAt >= next.savedAt) {
      throw new Error("Steam Cloud already contains a newer or divergent save. Review the conflict before syncing.");
    }
  }
  const finalEntries = withChange(entries, slot, next);
  const finalIndex = encodedIndex(finalEntries);
  if (before?.requiresReview && before.digest !== next?.digest && before.digest !== expectedDigest) {
    throw revisionConflict("The Steam Cloud slot changed on another device. Review its current copy before syncing.");
  }
  if ((!before && !next) || before?.digest === next?.digest) {
    if (raw !== null && raw !== finalIndex) {
      assertIndexUnchanged(cloud, raw);
      if (!cloud.writeFile(INDEX_FILE, finalIndex)) throw new Error("Steam Cloud index repair remains queued.");
    }
    return;
  }
  const journal = next ? encodedIndex(entries, { slot, next }) : encodedIndex(finalEntries, { slot, removing: before.digest });
  const otherBytes = [...files].reduce((sum, [file, size]) => sum + (file === name || file === INDEX_FILE ? 0 : size), 0);
  const peakSlot = Math.max(files.get(name) ?? 0, next?.bytes ?? 0);
  if (next && otherBytes + peakSlot + Math.max(Buffer.byteLength(journal), Buffer.byteLength(finalIndex)) > STEAM_USER_QUOTA_BYTES) {
    throw new Error("Steam Cloud's 12 MiB per-user quota is full. The save remains local and the existing cloud copies are unchanged.");
  }
  assertIndexUnchanged(cloud, raw);
  if (!cloud.writeFile(INDEX_FILE, journal)) throw new Error("Steam Cloud refused the metadata journal.");
  assertIndexUnchanged(cloud, journal);
  const latest = readBounded(cloud, inventory(cloud), name, STEAM_USER_QUOTA_BYTES);
  if (latest !== previous) throw revisionConflict("The Steam Cloud save changed during sync. Its existing copy was preserved.");
  const written = next ? cloud.writeFile(name, wire) : cloud.deleteFile(name);
  if (!written) throw new Error("Steam Cloud refused the slot change. The local sync remains queued.");
  // A failure here leaves a readable two-generation journal. A retry canonicalizes
  // it after checking the actual slot digest, including equal-size replacements.
  assertIndexUnchanged(cloud, journal);
  if (readBounded(cloud, inventory(cloud), name, STEAM_USER_QUOTA_BYTES) !== wire) {
    throw revisionConflict("Another device changed the cloud save before its index was committed. Refresh the save list.");
  }
  if (!cloud.writeFile(INDEX_FILE, finalIndex)) throw new Error("Steam Cloud metadata finalization remains queued.");
}

module.exports = { assertCloudEnabled, listMetadata, readSlot, commitSlot, unpack, STEAM_USER_QUOTA_BYTES, INDEX_FILE };
