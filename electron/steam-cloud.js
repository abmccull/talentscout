"use strict";

const { createHash } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { CURRENT_SAVE_SCHEMA_VERSION, SUPPORTED_SAVE_SCHEMA_VERSIONS, supportsSaveSchema, packSaveRecord } = require("./save-rating-codec");
const { MAX_SAVE_PAYLOAD_BYTES, decodeUtf8SavePayload } = require("./save-transfer");

const STEAM_USER_QUOTA_BYTES = 12 * 1024 * 1024;
const INDEX_FILE = "talentscout_meta_index.json";
const INDEX_LIMIT = 4096;
const PREFIX = "TSGZ1:";

function cloudDisabled(cloud) {
  return cloud.isEnabledForAccount?.() === false || cloud.isEnabledForApp?.() === false;
}

function assertCloudEnabled(cloud) {
  if (!cloud) throw new Error("Steam Cloud is unavailable.");
  if (cloudDisabled(cloud)) {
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
  if (!record || record.slot !== slot || !supportsSaveSchema(record.schemaVersion) ||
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
      row.bytes < 1 || row.bytes > ACCOUNT_BYTES) throw new Error("Invalid Steam Cloud index entry.");
  return { ...slotMetadata({ ...row, schemaVersion: CURRENT_SAVE_SCHEMA_VERSION }, row.slot), bytes: row.bytes, digest: row.digest,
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

const legacy = { assertCloudEnabled, listMetadata, readSlot, commitSlot, unpack, STEAM_USER_QUOTA_BYTES, INDEX_FILE };

// Separate immutable filenames make a simultaneous Steam write recoverable even when
// two clients inspected the same slot before Steam propagated the other client's change.
const ACCOUNT_BYTES = 256 * 1024 * 1024;
const ACCOUNT_FILES = 64;
const REVISION_INDEX = "talentscout_revisions.json";
const HEX = "[a-f0-9]{64}";
const REVISION_NAME = new RegExp(`^tsv([1-9][0-9]*)_([0-5])_([sd])_(${HEX})_(root|${HEX}(?:-${HEX})?)\\.json$`);
const LEGACY_BASE = new RegExp(`^tsv(?:${SUPPORTED_SAVE_SCHEMA_VERSIONS.join("|")})_base_([0-5])_(${HEX})\\.json$`);

function readCache(cloud, files) {
  try {
    const raw = readBounded(cloud, files, REVISION_INDEX, INDEX_LIMIT - 1);
    const data = raw && JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(row => row && typeof row.digest === "string");
  } catch {
    // This file is a replaceable preview cache. Revision files remain authoritative.
    return [];
  }
}

function revisionInventory(cloud) {
  assertCloudEnabled(cloud);
  const files = inventory(cloud);
  const revisions = [];
  const hidden = new Set();
  const newerSlots = new Map();
  const cache = readCache(cloud, files);
  for (const [name, bytes] of files) {
    const base = LEGACY_BASE.exec(name);
    if (base) hidden.add(base[1] + ":" + base[2]);
    const match = REVISION_NAME.exec(name);
    if (!match) continue;
    const [, version, slot, kind, id, parentIds] = match;
    if (!supportsSaveSchema(Number(version))) {
      newerSlots.set(Number(slot), { version: Number(version), id });
      continue;
    }
    const parents = parentIds === "root" ? [] : parentIds.split("-");
    for (const parent of parents) hidden.add(slot + ":" + parent);
    revisions.push({ slot: Number(slot), name, bytes, kind, id, parents, version: Number(version) });
  }
  if ([...files.keys()].some(name => /^talentscout_[0-5]\.json$/.test(name))) {
    const legacyRows = readIndex(cloud, files).entries;
    for (let slot = 0; slot < 6; slot++) {
      const name = slotFile(slot);
      if (!files.has(name)) continue;
      const row = legacyRows.find(entry => entry.slot === slot);
      const meta = row && row.bytes === files.get(name) ? row : metadataFromWire(readBounded(cloud, files, name, ACCOUNT_BYTES), slot, true);
      revisions.push({ slot, name, bytes: files.get(name), kind: "legacy", id: meta.digest, parents: [], meta });
    }
  }
  return { files, revisions, newerSlots, heads: revisions.filter(node => !hidden.has(node.slot + ":" + node.id)), cache };
}

function verifiedWire(cloud, state, node, reserve = () => {}) {
  reserve(node.bytes);
  const wire = readBounded(cloud, state.files, node.name, ACCOUNT_BYTES);
  const actual = node.kind === "legacy" ? digest(wire) : revisionId(node.slot, node.kind, node.parents, wire);
  if (actual !== node.id) throw revisionConflict("The cloud revision changed during the read. Refresh your saves.");
  return wire;
}

function revisionId(slot, kind, parents, wire) {
  return digest([slot, kind, parents.join("-"), digest(wire)].join(":"));
}

function preview(cloud, state, node) {
  if (node.meta) return node.meta;
  const cached = state.cache.find(row => row.digest === node.id && row.slot === node.slot && !row.deleted && node.kind === "s");
  if (cached) {
    try { return { ...validateRow({ ...cached, bytes: node.bytes }) }; } catch { /* rebuild */ }
  }
  const wire = verifiedWire(cloud, state, node);
  if (node.kind === "d") {
    const { savedAt } = JSON.parse(wire);
    return { slot: node.slot, digest: node.id, deleted: true, savedAt, contentDigest: "",
      name: "Deleted from Steam", scoutName: "", season: 0, week: 0, specialization: "", reputation: 0 };
  }
  return { ...metadataFromWire(wire, node.slot, false), digest: node.id };
}

function listRevisions(cloud) {
  const state = revisionInventory(cloud);
  const result = state.heads.map(node => {
    const { bytes: _bytes, ...row } = preview(cloud, state, node);
    return { ...row, requiresReview: Boolean(row.requiresReview || state.heads.some(other => other.slot === node.slot && other !== node)) };
  });
  // A stolen or missing preview cache must not repeatedly download every mature save.
  // Publish validated metadata once. The inventory still owns the list of head IDs.
  const active = result.filter(row => !row.deleted && state.heads.some(node => node.id === row.digest && node.kind === "s"));
  const stale = active.some(row => !state.cache.some(cached => cached.digest === row.digest && cached.slot === row.slot &&
    cached.contentDigest === row.contentDigest && cached.savedAt === row.savedAt));
  if (stale) {
    const cache = JSON.stringify(active.map(({ requiresReview: _review, ...entry }) => entry));
    if (Buffer.byteLength(cache) < INDEX_LIMIT) {
      try {
        revisionBudget(state.files, [[REVISION_INDEX, Buffer.byteLength(cache)]], "index");
        cloud.writeFile(REVISION_INDEX, cache);
      } catch { /* A full or read-only cloud can still be browsed. */ }
    }
  }
  // The revision filename identifies an unreadable slot without downloading its payload.
  const visible = result.filter(row => !state.newerSlots.has(row.slot));
  for (const [slot, { version, id }] of state.newerSlots) {
    visible.push({ slot, digest: id, contentDigest: "", name: "Steam career", scoutName: "", savedAt: 0,
      season: 0, week: 0, reputation: 0, specialization: "", unavailable: version > CURRENT_SAVE_SCHEMA_VERSION
        ? { reason: "future-version", message: "This Steam career requires a newer version of Talent Scout." }
        : { reason: "incompatible-schema", message: "Open this Steam career with its original build." } });
  }
  return visible;
}

function readRevision(cloud, slot, reserve = () => {}, expectedDigest) {
  slotFile(slot);
  assertExpectedDigest(expectedDigest);
  const state = revisionInventory(cloud);
  if (state.newerSlots.has(slot)) throw revisionConflict("This Steam career requires a newer version of Talent Scout.");
  const options = state.heads.filter(node => node.slot === slot);
  if (expectedDigest === undefined && options.length > 1) throw revisionConflict("Choose which Steam career to open.");
  const node = expectedDigest === undefined ? options[0] : options.find(entry => entry.id === expectedDigest);
  if (!node && expectedDigest !== undefined) throw revisionConflict("The reviewed cloud career changed.");
  return !node || node.kind === "d" ? null : readGzip(verifiedWire(cloud, state, node, reserve));
}

function revisionBudget(files, additions, slot, reserveDeletion = false) {
  const staged = new Map(files);
  for (const [file, size] of additions) staged.set(file, size);
  // A normal full account can still stage one compact tombstone per logical slot.
  const reserveFiles = reserveDeletion ? 6 : 0;
  const reserveBytes = reserveDeletion ? INDEX_LIMIT : 0;
  if (staged.size + reserveFiles > ACCOUNT_FILES || [...staged.values()].reduce((sum, size) => sum + size, 0) + reserveBytes > ACCOUNT_BYTES) {
    throw new Error(`Steam Cloud capacity is full for slot ${slot}. Your career is safe on this device. Free space or keep playing locally.`);
  }
}


function commitRevision(cloud, slot, binary, encoding, guard, deletedAt) {
  slotFile(slot);
  const state = revisionInventory(cloud);
  if (state.newerSlots.has(slot)) throw revisionConflict("This Steam career requires a newer version of Talent Scout.");
  const heads = state.heads.filter(node => node.slot === slot);
  const reviewed = typeof guard === "string" && guard.startsWith("review:");
  const token = reviewed ? guard.slice(7) : guard;
  if (token !== undefined && token !== "empty" && !(typeof token === "string" && new RegExp(`^${HEX}(?:,${HEX})?$`).test(token))) {
    throw new Error("Invalid expected Steam Cloud revision.");
  }
  const parents = token && token !== "empty" ? [...new Set(token.split(","))].sort() : [];
  const kind = binary === null ? "d" : "s";
  let wire;
  let row;
  // v5 clients do not enumerate v6 files. An old installation can advance its
  // own branch while a new client retains both descendants for review.
  let version = Math.max(5, ...heads.map(head => head.version ?? 5));
  if (binary === null) {
    if (!Number.isSafeInteger(deletedAt) || deletedAt < 0) throw new Error("Invalid Steam deletion date.");
    wire = JSON.stringify({ savedAt: deletedAt });
  } else {
    if (encoding !== "gzip" && encoding !== "utf8") throw new Error("Invalid Steam Cloud transfer encoding.");
    const source = decodeUtf8SavePayload(encoding === "gzip" ? unpack(binary) : binary);
    const record = JSON.parse(source);
    const meta = slotMetadata(record, slot);
    const minimumVersion = version;
    if (!record.state || typeof record.state !== "object" || Array.isArray(record.state)) throw new Error("Missing Steam Cloud save state.");
    const packed = packSaveRecord(record);
    version = packed.schemaVersion;
    if (version < minimumVersion) {
      throw revisionConflict("This career requires a newer save format. Its current revision was preserved.");
    }
    wire = PREFIX + gzipSync(packed === record ? source : JSON.stringify(packed), { level: 6 }).toString("base64");
    row = { ...meta, contentDigest: contentDigest(packed) };
  }
  const id = revisionId(slot, kind, parents, wire);
  const name = `tsv${version}_${slot}_${kind}_${id}_${parents.join("-") || "root"}.json`;
  if (heads.some(node => node.id === id)) {
    if (heads.length > 1) throw revisionConflict("Two devices changed this slot. Both versions are preserved.");
    return id;
  }
  if (!heads.length && !parents.length && binary === null) return "empty";
  if (parents.some(parent => !heads.some(node => node.id === parent)) ||
      (!reviewed && parents.length !== heads.length) || (!parents.length && heads.length)) {
    throw revisionConflict("A different career is saved in this Steam slot. Review both versions.");
  }
  const bases = heads.filter(node => parents.includes(node.id));
  // A v5 fixed-name slot can be edited by an older installation; verify its bytes
  // and retain its acknowledged digest so a compacted descendant does not resurrect it.
  for (const base of bases.filter(node => node.kind === "legacy")) verifiedWire(cloud, state, base);
  const legacyMarkers = bases.filter(node => node.kind === "legacy" || (node.version && node.version < version))
    .map(node => `tsv${version}_base_${slot}_${node.id}.json`);
  revisionBudget(state.files, [[name, Buffer.byteLength(wire)], [REVISION_INDEX, INDEX_LIMIT - 1],
    ...legacyMarkers.map(marker => [marker, 1])], slot, binary !== null);
  if (!cloud.writeFile(name, wire)) throw new Error("Steam Cloud refused the new revision. The existing career is preserved.");
  // The payload itself commits the revision. Index writes are only an optimization.
  for (const marker of legacyMarkers) {
    if (!cloud.writeFile(marker, "1")) throw new Error("Steam Cloud could not finish indexing this revision.");
  }
  const published = revisionInventory(cloud);
  const added = published.heads.find(node => node.id === id);
  if (!added || verifiedWire(cloud, published, added) !== wire) throw revisionConflict("The published revision could not be verified.");
  // Remove only older, observed ancestors of the parents we actually reviewed.
  // Keep a generation of recovery and all leaves, including simultaneously published siblings.
  const obsolete = new Set(bases.flatMap(base => base.parents));
  for (const node of published.revisions) {
    // A power loss can interrupt legacy base-marker publication. Keep its first
    // descendant until the marker exists so replay cannot resurrect that root.
    const needsLegacyMarker = node.parents.some(parent => published.revisions.some(base =>
      base.slot === slot && base.kind === "legacy" && base.id === parent) &&
      !SUPPORTED_SAVE_SCHEMA_VERSIONS.some(v => published.files.has(`tsv${v}_base_${slot}_${parent}.json`)));
    const upgradeSource = SUPPORTED_SAVE_SCHEMA_VERSIONS.some(v => v > (node.version ?? 5) && published.files.has(`tsv${v}_base_${slot}_${node.id}.json`));
    if (!needsLegacyMarker && !upgradeSource && node.slot === slot && node.kind !== "legacy" && obsolete.has(node.id) &&
        !published.heads.some(head => head === node || head.parents.includes(node.id))) cloud.deleteFile(node.name);
  }
  const fork = published.heads.filter(node => node.slot === slot).length > 1;
  const cache = published.cache.filter(entry => published.heads.some(head => head.id === entry.digest && head.id !== id));
  if (row) cache.push({ ...row, digest: id });
  const serialized = JSON.stringify(cache);
  if (Buffer.byteLength(serialized) < INDEX_LIMIT) cloud.writeFile(REVISION_INDEX, serialized);
  if (fork && !reviewed) throw revisionConflict("Two devices changed this slot. Both revisions are preserved.");
  return id;
}

const DISMISSAL_LIMIT = 2048;

function dismissalFile(attemptId) {
  if (typeof attemptId !== "string" || !/^(?:career_[a-f0-9]{32}|legacy_[a-f0-9]{16})$/.test(attemptId)) {
    throw new Error("Invalid career attempt identity.");
  }
  return `talentscout_dismissal_${attemptId}.json`;
}

function dismissalRecord(receipt, attemptId) {
  if (!receipt || receipt.attemptId !== attemptId || receipt.reason !== "ironman-fired"
    || typeof receipt.scoutName !== "string" || !receipt.scoutName.length || receipt.scoutName.length > 128
    || typeof receipt.clubName !== "string" || !receipt.clubName.length || receipt.clubName.length > 128
    || !Number.isSafeInteger(receipt.season) || receipt.season < 1
    || !Number.isSafeInteger(receipt.week) || receipt.week < 1) throw new Error("Invalid Ironman dismissal receipt.");
  const { reason, scoutName, clubName, season, week } = receipt;
  return { attemptId, reason, scoutName, clubName, season, week };
}

function readCareerDismissal(cloud, attemptId) {
  const name = dismissalFile(attemptId);
  if (!cloud || cloudDisabled(cloud)) return null;
  const raw = readBounded(cloud, inventory(cloud), name, DISMISSAL_LIMIT);
  return raw === null ? null : dismissalRecord(JSON.parse(raw), attemptId);
}

function writeCareerDismissal(cloud, receipt) {
  assertCloudEnabled(cloud);
  const attemptId = receipt?.attemptId;
  const name = dismissalFile(attemptId);
  const files = inventory(cloud);
  const current = readBounded(cloud, files, name, DISMISSAL_LIMIT);
  if (current !== null) return dismissalRecord(JSON.parse(current), attemptId);
  const serialized = JSON.stringify(dismissalRecord(receipt, attemptId));
  const bytes = Buffer.byteLength(serialized);
  if (bytes > DISMISSAL_LIMIT || files.size >= ACCOUNT_FILES
    || [...files.values()].reduce((sum, size) => sum + size, bytes) > ACCOUNT_BYTES) {
    throw new Error("Steam Cloud is full for this Ironman receipt. It remains recorded on this device.");
  }
  if (!cloud.writeFile(name, serialized)) throw new Error("Steam Cloud refused the Ironman dismissal receipt.");
  const verified = readCareerDismissal(cloud, attemptId);
  if (!verified) throw new Error("The Ironman dismissal receipt could not be verified in Steam Cloud.");
  return verified;
}

module.exports = { ...legacy, commitRevision, readRevision, listRevisions, readCareerDismissal, writeCareerDismissal, ACCOUNT_BYTES, ACCOUNT_FILES };
