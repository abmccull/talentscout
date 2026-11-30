/**
 * IndexedDB persistence layer using Dexie.js.
 *
 * Stores full game saves as serialized blobs keyed by slot number.
 * Supports up to 5 save slots plus 1 autosave slot.
 */

import Dexie, { type EntityTable } from "dexie";
import { unpackRatingState } from "../../electron/save-rating-codec";
import { gunzipBytes, MAX_SAVE_LOGICAL_BYTES } from "./saveCompression";
import { encodeSaveState } from "./saveEncodingWorkerClient";
import type { GameState, LeaderboardEntry } from "@/engine/core/types";
import { WATCHLIST_TAGS } from "@/engine/core/types";
import { ALL_POSITIONS } from "@/engine/core/types/player";
import { getSeasonLength } from "@/engine/core/gameDate";
import { reconcileScenarioAuthority } from "@/engine/scenarios/scenarioAuthority";
import { captureLegacyPlacementMandates } from "@/engine/youth/placementOffers";
import { closeOrphanedWorldConditionArcDecisions, reconcileWorldConditionArcDecisions } from "@/engine/world/worldConditionArcs";
import { RUN_MANIFEST_VERSION, validateRunManifest } from "@/engine/run";
import type { CountryData } from "@/data/types";
import {
  createSaveEnvelope,
  assertSaveSchemaVersion,
  CURRENT_SAVE_SCHEMA_VERSION,
  migrateSaveEnvelope,
  SaveMigrationError,
  type SaveEnvelope,
} from "@/lib/saveEnvelope";
import { mergePersistedPlayerExperience } from "@/lib/playerExperience";
import {
  recordSavePersistenceTelemetry,
} from "@/lib/saveTelemetry";
import {
  areEquivalentSaveMetadata,
  areEquivalentSaveStates,
} from "@/lib/saveStateComparison";

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

export interface SaveRecord extends SaveEnvelope<GameState> {
  slot: number; // 0 = autosave, 1-5 = manual saves
  name: string;
  season: number;
  week: number;
  scoutName: string;
  specialization: string;
  reputation: number;
  /** Monotonic local journal revision. Legacy and cloud records may omit it. */
  storageRevision?: number;
}

/** Outcome of one local save request before optional cloud mirroring begins. */
export interface SaveGameCommit {
  record: SaveRecord;
  /** False when this request matched the authoritative revision exactly. */
  wrote: boolean;
  /** JSON bytes measured only for a real write, never for a dedupe check. */
  payloadBytes: number | null;
  /** Bytes appended to the local recovery journal by this request. */
  archivedBytes: number;
}

export type SaveArchiveKind = "previous-generation" | "conflict-loser";
export type SaveArchiveSource = "local" | "steam" | "supabase";

/**
 * Immutable, player-recoverable save generation. The complete canonical
 * record is retained so recovery passes through the same migration boundary
 * as an ordinary load.
 */
export interface SaveArchiveRecord {
  id: string;
  slot: number;
  kind: SaveArchiveKind;
  source: SaveArchiveSource;
  createdAt: number;
  reason: string;
  conflictId?: string;
  selectedSource?: SaveArchiveSource;
  /** UTF-8 bytes occupied by the serialized SaveRecord payload. */
  logicalBytes?: number;
  /** Cached journal revision so routine revision allocation avoids payload scans. */
  recordRevision?: number;
  /** The payload was validated before archiving. */
  verified?: boolean;
  record: SaveRecord;
}

export interface SaveArchiveSummary {
  id: string;
  slot: number;
  kind: SaveArchiveKind;
  source: SaveArchiveSource;
  createdAt: number;
  reason: string;
  conflictId?: string;
  selectedSource?: SaveArchiveSource;
  name: string;
  season: number;
  week: number;
  scoutName: string;
  savedAt: number;
  logicalBytes?: number;
}

export interface SaveRecoveryNotice {
  archiveId: string;
  slot: number;
  reason: "newest-corrupt";
  recoveredSavedAt: number;
  message: string;
}

export interface SaveUnavailableNotice {
  reason: "unrecoverable-corruption" | "incompatible-schema";
  message: string;
}

export interface LocalSaveLoadResult {
  state: GameState;
  record: SaveRecord;
  recovery?: SaveRecoveryNotice;
}

export type SaveSyncTarget = "steam" | "supabase";
export type SaveSyncTaskStatus = "pending" | "failed";

export interface SteamSyncBase {
  slot: number;
  account: string;
  digest: string;
}

interface SaveSyncQueueRecordBase {
  /** Authenticated owner of a Supabase mutation. Older intents may be unbound. */
  supabaseUserId?: string;
  /** Remote generation on which this mutation was based, independent of wall-clock ordering. */
  expectedSteamDigest?: string;
  steamGuardReviewed?: boolean;
  steamAccount?: string;
  id: string;
  slot: number;
  target: SaveSyncTarget;
  status: SaveSyncTaskStatus;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  lastError?: string;
  /** Guards completion so an older in-flight operation cannot clear newer intent. */
  mutationId: string;
}

export interface SaveUploadSyncQueueRecord extends SaveSyncQueueRecordBase {
  operation: "upload";
  /** Revision observed when this coalescing mirror intent was last updated. */
  sourceStorageRevision: number;
  sourceSavedAt: number;

}

export interface SaveDeleteSyncQueueRecord extends SaveSyncQueueRecordBase {
  operation: "delete";
  deletedAt: number;
  previousPreview?: Pick<SaveListEntry, "scoutName" | "season" | "week" | "reputation">;
}

/** One coalescing upload or delete intent per backend and slot. */
export type SaveSyncQueueRecord =
  | SaveUploadSyncQueueRecord
  | SaveDeleteSyncQueueRecord;

/** Executable uploads are hydrated from the authoritative local head on demand. */
export interface ExecutableSaveUploadSyncTask
  extends SaveUploadSyncQueueRecord {
  record: SaveRecord;
}

export type ExecutableSaveSyncTask =
  | ExecutableSaveUploadSyncTask
  | SaveDeleteSyncQueueRecord;

/**
 * Stored leaderboard entry. `id` is the auto-incremented primary key
 * (the `++id` Dexie sugar); all other fields mirror LeaderboardEntry exactly.
 */
export type LeaderboardRecord = LeaderboardEntry;

export interface ModRecord {
  countryKey: string;
  data: CountryData;
  importedAt: number;
}

type StoredSaveRecord = Omit<SaveRecord, "state"> & { compressedState: Uint8Array; logicalBytes: number; headToken?: string };
type StoredSaveArchive = Omit<SaveArchiveRecord, "record"> & { record: StoredSaveRecord };
type ArchiveMetadata = SaveArchiveSummary & { recordRevision: number };

const db = new Dexie("TalentScoutDB") as Dexie & {
  saves: EntityTable<StoredSaveRecord, "slot">;
  saveMetadata: EntityTable<SaveListEntry, "slot">;
  saveArchives: EntityTable<StoredSaveArchive, "id">;
  archiveMetadata: EntityTable<ArchiveMetadata, "id">;
  steamSyncBases: EntityTable<SteamSyncBase, "slot">;
  saveSyncIntents: EntityTable<SaveSyncQueueRecord, "id">;
  leaderboard: EntityTable<LeaderboardRecord, "id">;
  mods: EntityTable<ModRecord, "countryKey">;
};

db.version(1).stores({
  saves: "slot", // primary key is slot number
});

// Version 2: add leaderboard table.
// Index on score (for sorted queries), season, scoutName, and submittedAt.
db.version(2).stores({
  saves: "slot",
  leaderboard: "++id, score, season, scoutName, submittedAt",
});

// Version 3: add mods table for user-imported country data.
db.version(3).stores({
  saves: "slot",
  leaderboard: "++id, score, season, scoutName, submittedAt",
  mods: "countryKey",
});

// Version 4: transactional save generations, conflict recovery archives, and
// a persistent offline-first remote sync queue.
db.version(4).stores({
  saves: "slot",
  saveArchives: "id, slot, kind, [slot+kind], createdAt, conflictId",
  saveSyncQueue: "id, slot, target, status, [target+slot], updatedAt",
  leaderboard: "++id, score, season, scoutName, submittedAt",
  mods: "countryKey",
});

// Version 5 keeps the portable save-envelope schema at version 4. Only the
// local journal changes: upload intents are revision pointers and archives
// carry lazily populated retention metadata.
db.version(5).stores({
  saves: "slot",
  saveArchives:
    "id, slot, kind, [slot+kind], createdAt, conflictId, [slot+recordRevision]",
  saveSyncQueue: "id, slot, target, status, [target+slot], updatedAt",
  leaderboard: "++id, score, season, scoutName, submittedAt",
  mods: "countryKey",
});

// Old bytes stay in their original stores until the player deletes or replaces a slot.
db.version(6).stores({
  saves: "slot, &headToken",
  saveMetadata: "slot",
  saveSyncIntents: "id, slot, [target+slot], updatedAt",
  archiveMetadata: "id, slot, [slot+kind], [slot+recordRevision]",
}).upgrade(async transaction => {
  const entries: SaveListEntry[] = [];
  await transaction.table("saves").each(raw => {
    const entry = unavailableSaveEntry(raw, new Error("This pre-release slot requires the earlier build."));
    if (entry) {
      entry.unavailable = { reason: "incompatible-schema", message: "This save predates schema v5. Start a new career or open it with its original build." };
      entries.push(entry);
    }
  });
  await transaction.table("saveMetadata").bulkPut(entries);
});

// Remote acknowledgement metadata only. All portable careers remain schema v5.
db.version(7).stores({ steamSyncBases: "slot" });

export async function rememberSteamBase(slot: number, account: string, digest: string): Promise<void> {
  await db.steamSyncBases.put({ slot, account, digest });
}


// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const AUTOSAVE_SLOT = 0;
export const MAX_MANUAL_SLOTS = 5;
export const MAX_PREVIOUS_GENERATIONS_PER_SLOT = 3;
export const MAX_CONFLICT_ARCHIVES_PER_SLOT = 10;
export const MAX_ARCHIVE_LOGICAL_BYTES_PER_SLOT = 128 * 1024 * 1024;

type PersistenceFaultStage =
  | "after-archive-before-head"
  | "after-head-before-commit"
  | "after-sync-head-normalization-before-intent";

let persistenceFaultInjector: ((stage: PersistenceFaultStage) => void) | null = null;
let archiveLogicalByteBudgetOverride: number | null = null;

/**
 * Fault-injection seam for transaction tests. Production code cannot enable
 * it, which keeps recovery behavior deterministic in shipped builds.
 */
export function setPersistenceFaultInjectorForTests(
  injector: ((stage: PersistenceFaultStage) => void) | null,
): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Persistence fault injection is available only in tests.");
  }
  persistenceFaultInjector = injector;
}

export function setArchiveLogicalByteBudgetForTests(
  bytes: number | null,
): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Archive retention overrides are available only in tests.");
  }
  if (
    bytes !== null
    && (!Number.isSafeInteger(bytes) || bytes < 0)
  ) {
    throw new Error("Archive retention override must be a non-negative integer.");
  }
  archiveLogicalByteBudgetOverride = bytes;
}

function createSaveRecord(
  slot: number,
  name: string,
  persistedState: GameState,
  savedAt = Date.now(),
): SaveRecord {
  // This clone is owned by the persistence boundary. Keeping the timestamp
  // here makes `lastSaved` truthful for direct DB callers as well as the UI.
  persistedState.lastSaved = savedAt;
  const envelope = createSaveEnvelope(persistedState, savedAt);
  return {
    ...envelope,
    slot,
    name,
    season: persistedState.currentSeason,
    week: persistedState.currentWeek,
    scoutName: `${persistedState.scout.firstName} ${persistedState.scout.lastName}`,
    specialization: persistedState.scout.primarySpecialization,
    reputation: persistedState.scout.reputation,
    state: persistedState,
  };
}

function archiveIdForPrevious(record: Pick<SaveRecord, "slot" | "storageRevision" | "savedAt">): string {
  return `previous:${record.slot}:${record.storageRevision ?? 0}:${record.savedAt}`;
}

/** Native streams yield outside IndexedDB's request queue. Keep journaling transactions alive. */
function waitForCodec<T>(work: Promise<T>): PromiseLike<T> {
  return Dexie.currentTransaction ? Dexie.waitFor(work, 60_000) : work;
}

async function packSave(record: SaveRecord): Promise<StoredSaveRecord> {
  const { state, ...metadata } = record;
  const encoded = await waitForCodec(encodeSaveState(state));
  return { ...metadata, ...encoded };
}

async function unpackSave(raw: StoredSaveRecord): Promise<SaveRecord> {
  assertSaveSchemaVersion(raw.schemaVersion);
  if (!(raw.compressedState instanceof Uint8Array) || !Number.isSafeInteger(raw.logicalBytes) || raw.logicalBytes < 1) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid compressed save payload.");
  }
  const { compressedState, logicalBytes, headToken: _headToken, ...metadata } = raw;
  const bytes = await waitForCodec(gunzipBytes(compressedState, logicalBytes));
  if (bytes.length !== logicalBytes) throw new SaveMigrationError("CORRUPT_SAVE", "The save length does not match its metadata.");
  // JSON.parse owns the entire tree. Preserve validation and normalization without
  // copying a mature career a second time just to read or journal it.
  return normalizeSaveRecord({ ...metadata, state: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) }, true);
}

// Six fingerprints suffice, even for a 30-season career. On a new week we
// can archive the exact previously validated bytes without materializing the
// whole earlier world solely to discover that the simulation dates differ.
type VerifiedSaveHead = { token: string; metadata: string; byteLength: number; digest: Promise<string | null> };
const verifiedHeads = new Map<number, VerifiedSaveHead>();

function saveHeadMetadata(row: StoredSaveRecord): string {
  const { compressedState: _bytes, headToken: _token, ...metadata } = row;
  return JSON.stringify(metadata);
}

async function saveHeadDigest(bytes: Uint8Array): Promise<string | null> {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_SAVE_LOGICAL_BYTES ||
        !globalThis.crypto?.subtle || !(bytes.buffer instanceof ArrayBuffer)) return null;
    const view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", view);
    return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

function rememberVerifiedHead(row: StoredSaveRecord): void {
  if (!row.headToken) return;
  verifiedHeads.set(row.slot, {
    token: row.headToken,
    metadata: saveHeadMetadata(row),
    byteLength: row.compressedState.byteLength,
    digest: saveHeadDigest(row.compressedState),
  });
}

async function isVerifiedPriorWeek(row: StoredSaveRecord, candidate: SaveRecord): Promise<boolean> {
  if (row.week === candidate.week && row.season === candidate.season) return false;
  const known = verifiedHeads.get(row.slot);
  if (!known || known.token !== row.headToken || !(row.compressedState instanceof Uint8Array) ||
      known.byteLength !== row.compressedState.byteLength || known.metadata !== saveHeadMetadata(row)) return false;
  const [expected, actual] = await Promise.all([known.digest, saveHeadDigest(row.compressedState)]);
  return expected !== null && expected === actual;
}

async function putSave(row: StoredSaveRecord): Promise<void> {
  const { compressedState: _compressedState, headToken: _headToken, ...metadata } = row;
  const head = { ...row, headToken: globalThis.crypto.randomUUID() };
  await db.saves.put(head);
  rememberVerifiedHead(head);
  await db.saveMetadata.put(metadata);
}

function recordsHaveEquivalentPersistentContent(
  current: SaveRecord,
  candidate: SaveRecord,
): boolean {
  return current.name === candidate.name
    && current.schemaVersion === candidate.schemaVersion
    && current.rulesVersion === candidate.rulesVersion
    && current.buildVersion === candidate.buildVersion
    && areEquivalentSaveMetadata(current.playerExperience, candidate.playerExperience)
    && areEquivalentSaveStates(current.state, candidate.state);
}

function persistenceClock(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

async function putArchive(
  info: Omit<SaveArchiveRecord, "record" | "logicalBytes" | "recordRevision" | "verified">,
  record: StoredSaveRecord,
): Promise<ArchiveMetadata> {
  const row = { ...info, record, logicalBytes: record.logicalBytes, recordRevision: record.storageRevision ?? 0, verified: true };
  const summary = { ...archiveSummary(row), recordRevision: row.recordRevision };
  await db.saveArchives.put(row);
  await db.archiveMetadata.put(summary);
  return summary;
}

async function nextStorageRevision(slot: number, current?: Pick<SaveRecord, "storageRevision">): Promise<number> {
  const revision = current?.storageRevision;
  if (revision !== undefined && Number.isSafeInteger(revision) && revision >= 0) return revision + 1;
  const latest = await db.archiveMetadata.where("[slot+recordRevision]").between([slot, 0], [slot, Infinity], true, true).last();
  const head = await db.saveMetadata.get(slot);
  return Math.max(latest?.recordRevision ?? 0, head?.storageRevision ?? 0) + 1;
}

function newestArchiveFirst(left: ArchiveMetadata, right: ArchiveMetadata): number {
  if (left.kind === "conflict-loser") {
    return right.createdAt - left.createdAt || right.savedAt - left.savedAt
      || right.recordRevision - left.recordRevision || right.id.localeCompare(left.id);
  }
  return right.savedAt - left.savedAt || right.createdAt - left.createdAt
    || right.recordRevision - left.recordRevision || right.id.localeCompare(left.id);
}

function currentArchiveByteBudget(): number {
  return archiveLogicalByteBudgetOverride
    ?? MAX_ARCHIVE_LOGICAL_BYTES_PER_SLOT;
}

async function queuedSupabaseArchives(slot: number): Promise<Set<string>> {
  const tasks = await db.saveSyncIntents.where("slot").equals(slot).toArray();
  return new Set(tasks.flatMap(task =>
    task.target === "supabase" && task.supabaseUserId && task.operation === "upload"
      ? [archiveIdForPrevious({ slot, storageRevision: task.sourceStorageRevision, savedAt: task.sourceSavedAt })]
      : []));
}

/** Preserve an owned upload when a different account or a conflict decision removes its local head. */
async function archivePendingSupabaseHead(slot: number, pins: Set<string>): Promise<void> {
  if (!pins.size) return;
  const head = await db.saveMetadata.get(slot);
  if (!head) return;
  const id = archiveIdForPrevious(head);
  if (!pins.has(id) || await db.archiveMetadata.get(id)) return;
  const packed = await db.saves.get(slot);
  if (packed) await putArchive({ id, slot, kind: "previous-generation", source: "local", createdAt: Date.now(),
    reason: "Pending account cloud sync" }, packed);
}

/**
 * Enforce count caps and one aggregate logical-byte budget across both archive
 * kinds. One newest verified previous generation and one newest verified
 * conflict loser are protected even when those two recovery guarantees alone
 * exceed the budget. Queued account revisions stay recoverable until their owner syncs.
 */
async function pruneArchives(slot: number): Promise<void> {
  const archives = await db.archiveMetadata.where("slot").equals(slot).toArray();
  const protectedIds = await queuedSupabaseArchives(slot);
  const deleteIds = new Set<string>();
  for (const kind of ["previous-generation", "conflict-loser"] as const) {
    const matching = archives.filter(archive => archive.kind === kind).sort(newestArchiveFirst);
    if (matching[0]) protectedIds.add(matching[0].id);
    const cap = kind === "previous-generation" ? MAX_PREVIOUS_GENERATIONS_PER_SLOT : MAX_CONFLICT_ARCHIVES_PER_SLOT;
    for (const archive of matching.slice(cap)) {
      if (!protectedIds.has(archive.id)) deleteIds.add(archive.id);
    }
  }
  const remaining = archives.filter(archive => !deleteIds.has(archive.id));
  let bytes = remaining.reduce((sum, archive) => sum + (archive.logicalBytes ?? 0), 0);
  remaining.sort((a, b) => a.createdAt - b.createdAt || a.savedAt - b.savedAt || a.recordRevision - b.recordRevision || a.id.localeCompare(b.id));
  for (const archive of remaining) {
    if (bytes <= currentArchiveByteBudget()) break;
    if (protectedIds.has(archive.id)) continue;
    deleteIds.add(archive.id);
    bytes -= archive.logicalBytes ?? 0;
  }
  if (deleteIds.size) {
    const ids = [...deleteIds];
    await db.saveArchives.bulkDelete(ids);
    await db.archiveMetadata.bulkDelete(ids);
  }
}

const pendingSlotWrites = new Map<number, Promise<unknown>>();

/** Keep invocation order within this tab while the codec yields to the event loop. */
async function orderedSlotWrite<T>(slot: number, write: () => Promise<T>): Promise<T> {
  const previous = pendingSlotWrites.get(slot);
  const pending = previous ? previous.catch(() => undefined).then(write) : write();
  pendingSlotWrites.set(slot, pending);
  try {
    return await pending;
  } finally {
    if (pendingSlotWrites.get(slot) === pending) pendingSlotWrites.delete(slot);
  }
}

/**
 * Commit a canonical local save as gzip JSON.
 *
 * The journal revision is only advanced when gameplay-relevant content changes.
 * A checkpoint followed by an identical autosave therefore retains the same
 * head, recovery history, and cloud revision instead of manufacturing churn.
 */
export async function saveGameWithResult(
  slot: number,
  name: string,
  state: unknown,
): Promise<SaveGameCommit> {
  const startedAt = persistenceClock();
  if (!Number.isInteger(slot) || slot < 0 || slot > MAX_MANUAL_SLOTS || !name.trim()) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Choose a slot between 0 and 5 and a nonempty save name.");
  }
  // Capture the call-time state, even when another write to this slot is pending.
  const persistedState = migrateSaveState(state);
  const candidate = createSaveRecord(slot, name, persistedState);
  return orderedSlotWrite(slot, () => commitCandidate(candidate, startedAt));
}

async function commitCandidate(candidate: SaveRecord, startedAt: number): Promise<SaveGameCommit> {
  const slot = candidate.slot;
  let packed: StoredSaveRecord | undefined;
  let commit: SaveGameCommit | null = null;
  while (!commit) {
    // Codec and structural comparison work runs outside a write transaction. A head token
    // is rechecked under the write lock so competing tabs cannot displace an unseen save.
    const previous = await db.saves.get(slot);
    let current: SaveRecord | undefined;
    const verifiedPriorWeek = previous && await isVerifiedPriorWeek(previous, candidate);
    if (previous && !verifiedPriorWeek) {
      try {
        current = await unpackSave(previous);
      } catch {
        // An explicit overwrite may replace damaged or pre-release data.
      }
    }
    const unchanged = current && recordsHaveEquivalentPersistentContent(current, candidate);
    if (!unchanged) packed ??= await packSave(candidate);
    commit = await db.transaction("rw", [db.saves, db.saveMetadata, db.saveArchives, db.archiveMetadata, db.saveSyncIntents], async (): Promise<SaveGameCommit | null> => {
      if (previous?.headToken) {
        if (!await db.saves.where("headToken").equals(previous.headToken).count()) {
          if (!await db.saves.where(":id").equals(slot).count()) throw new Error("This slot was deleted while saving.");
          return null;
        }
      } else if (previous) {
        const present = await db.saves.get(slot);
        if (!present) throw new Error("This slot was deleted while saving.");
        if (present.headToken || present.savedAt !== previous.savedAt || present.schemaVersion !== previous.schemaVersion) return null;
      } else if (await db.saves.where(":id").equals(slot).count()) {
        return null;
      }
      if (unchanged && current) return { record: current, wrote: false, payloadBytes: null, archivedBytes: 0 };
      let archivedBytes = 0;
      if (previous && (current || verifiedPriorWeek)) {
        const archive = await putArchive({
          id: archiveIdForPrevious(current ?? previous), slot, kind: "previous-generation", source: "local",
          createdAt: candidate.savedAt, reason: "Replaced by a newer local save",
        }, previous);
        archivedBytes = archive.logicalBytes ?? 0;
        persistenceFaultInjector?.("after-archive-before-head");
      }
      const storageRevision = await nextStorageRevision(slot, current ?? previous);
      await putSave({ ...packed!, storageRevision });
      persistenceFaultInjector?.("after-head-before-commit");
      await pruneArchives(slot);
      return { record: { ...candidate, storageRevision }, wrote: true, payloadBytes: packed!.logicalBytes, archivedBytes };
    });
  }

  recordSavePersistenceTelemetry({
    recordedAt: Date.now(),
    slot,
    storageRevision: commit.record.storageRevision ?? null,
    disposition: commit.wrote ? "written" : "deduplicated",
    durationMs: persistenceClock() - startedAt,
    payloadBytes: commit.payloadBytes,
    archivedBytes: commit.archivedBytes,
  });
  return commit;
}

/** Backward-compatible record-only API for direct local/cloud adapters. */
export async function saveGame(
  slot: number,
  name: string,
  state: unknown,
): Promise<SaveRecord> {
  return (await saveGameWithResult(slot, name, state)).record;
}

export async function loadGame(slot: number): Promise<GameState | null> {
  return (await loadGameWithRecovery(slot))?.state ?? null;
}

/**
 * Load the newest valid generation. If the head row is corrupt, the newest
 * valid backup is returned with an explicit recovery notice instead of
 * silently pretending the slot is empty.
 */
export async function loadGameWithRecovery(
  slot: number,
): Promise<LocalSaveLoadResult | null> {
  const rawRecord = await db.saves.get(slot);
  if (!rawRecord) return null;

  try {
    const record = await unpackSave(rawRecord);
    if (rawRecord.week === record.state.currentWeek && rawRecord.season === record.state.currentSeason) rememberVerifiedHead(rawRecord);
    mergePersistedPlayerExperience(record.playerExperience);
    return { state: record.state, record };
  } catch (headError) {
    if (rawRecord.schemaVersion !== CURRENT_SAVE_SCHEMA_VERSION) throw headError;
    const archives = await db.archiveMetadata
      .where("[slot+kind]")
      .equals([slot, "previous-generation"])
      .toArray();
    archives.sort((a, b) =>
      b.savedAt - a.savedAt || b.createdAt - a.createdAt,
    );

    for (const archive of archives) {
      try {
        const row = await db.saveArchives.get(archive.id);
        if (!row) continue;
        const record = await unpackSave(row.record);
        mergePersistedPlayerExperience(record.playerExperience);
        const recovery: SaveRecoveryNotice = {
            archiveId: archive.id,
            slot,
            reason: "newest-corrupt",
            recoveredSavedAt: record.savedAt,
            message:
              `The newest local save was damaged. The backup is from season ${record.season}, week ${record.week}.`,
        };
        const { state, ...metadata } = record;
        await updateReadStatus(rawRecord, { ...metadata, recovery });
        return { state, record, recovery };
      } catch {
        // Continue to the next immutable generation.
      }
    }

    const reason = headError instanceof Error ? headError.message : String(headError);
    const unavailable = unavailableSaveEntry(rawRecord, reason);
    if (unavailable) await updateReadStatus(rawRecord, unavailable);
    throw new SaveMigrationError(
      "CORRUPT_SAVE",
      `The newest save is corrupt and no valid local recovery generation exists (${reason}).`,
    );
  }
}

export type SaveListEntry = Omit<SaveRecord, "state"> & {
  logicalBytes?: number;
  recovery?: SaveRecoveryNotice;
  unavailable?: SaveUnavailableNotice;
};

/** A slow recovery read must not change the listing for a newer save. */
async function updateReadStatus(head: StoredSaveRecord, entry: SaveListEntry): Promise<void> {
  await db.transaction("rw", db.saves, db.saveMetadata, async () => {
    const current = await db.saves.get(head.slot);
    if (current && current.savedAt === head.savedAt && current.storageRevision === head.storageRevision && current.headToken === head.headToken) {
      await db.saveMetadata.put(entry);
    }
  });
}

function unavailableSaveEntry(
  raw: unknown,
  error: unknown,
): SaveListEntry | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const slot = Number.isInteger(record.slot) ? record.slot as number : -1;
  if (slot < 0 || slot > MAX_MANUAL_SLOTS) return null;
  const message = error instanceof Error ? error.message : String(error);
  const specialization = typeof record.specialization === "string"
    ? record.specialization
    : "unknown";
  return {
    schemaVersion: typeof record.schemaVersion === "number" ? record.schemaVersion : 0,
    rulesVersion: typeof record.rulesVersion === "string" ? record.rulesVersion : "unknown",
    buildVersion: typeof record.buildVersion === "string" ? record.buildVersion : "unknown",
    savedAt: typeof record.savedAt === "number" && Number.isFinite(record.savedAt)
      ? record.savedAt
      : 0,
    slot,
    name: typeof record.name === "string" ? record.name : "Damaged save",
    season: Number.isInteger(record.season) && (record.season as number) > 0
      ? record.season as number
      : 1,
    week: Number.isInteger(record.week) && (record.week as number) > 0
      ? record.week as number
      : 1,
    scoutName: typeof record.scoutName === "string"
      ? record.scoutName
      : "Unknown scout",
    specialization,
    reputation: typeof record.reputation === "number" && Number.isFinite(record.reputation)
      ? record.reputation
      : 0,
    unavailable: {
      reason: "unrecoverable-corruption",
      message: `This save is damaged and no verified recovery generation is available. ${message}`,
    },
  };
}

export async function listSaves(): Promise<SaveListEntry[]> {
  const entries = await db.saveMetadata.toArray();
  return entries.sort((a, b) => b.savedAt - a.savedAt);
}

export async function deleteSave(slot: number): Promise<void> {
  await orderedSlotWrite(slot, () => db.transaction(
    "rw",
    [db.saves, db.saveMetadata, db.saveArchives, db.archiveMetadata, db.saveSyncIntents, db.steamSyncBases, db.table("saveSyncQueue")],
    async () => {
      await db.saves.delete(slot);
      await db.saveMetadata.delete(slot);
      await db.saveArchives.where("slot").equals(slot).delete();
      await db.archiveMetadata.where("slot").equals(slot).delete();
      await db.table("saveSyncQueue").where("slot").equals(slot).delete();
      await db.saveSyncIntents.where("slot").equals(slot).delete();
      await db.steamSyncBases.delete(slot);
    },
  ));
}

export async function autosave(state: GameState): Promise<void> {
  await saveGame(AUTOSAVE_SLOT, "Autosave", state);
}

function archiveSummary(archive: StoredSaveArchive): SaveArchiveSummary {
  return {
    id: archive.id,
    slot: archive.slot,
    kind: archive.kind,
    source: archive.source,
    createdAt: archive.createdAt,
    reason: archive.reason,
    conflictId: archive.conflictId,
    selectedSource: archive.selectedSource,
    name: archive.record.name,
    season: archive.record.season,
    week: archive.record.week,
    scoutName: archive.record.scoutName,
    savedAt: archive.record.savedAt,
    logicalBytes: archive.logicalBytes,
  };
}

export async function listSaveArchives(
  slot?: number,
): Promise<SaveArchiveSummary[]> {
  const archives = slot === undefined
    ? await db.archiveMetadata.toArray()
    : await db.archiveMetadata.where("slot").equals(slot).toArray();
  return archives.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
}

export interface ConflictResolutionCommit {
  conflictId: string;
  slot: number;
  expectedLocalTimestamp: number;
  steam?: { account: string; guard: string };
  selectedSource: SaveArchiveSource;
  losingSource: SaveArchiveSource;
  selected: SaveRecord;
  losing: SaveRecord;
}

export interface ConflictResolutionCommitResult {
  sync?: SaveSyncQueueRecord;
  applied: boolean;
  selected: SaveRecord;
  archive: SaveArchiveSummary;
}

/**
 * Atomically archives the losing branch and promotes the chosen branch.
 * `conflictId` is the exact-once key, so retries cannot duplicate archives or
 * apply a second branch after the first resolution committed.
 */
export async function commitConflictResolution(
  input: ConflictResolutionCommit,
): Promise<ConflictResolutionCommitResult> {
  const archiveId = `conflict:${input.conflictId}`;
  const selected = migrateSaveRecord({ ...input.selected, slot: input.slot });
  const losing = migrateSaveRecord({ ...input.losing, slot: input.slot });

  return orderedSlotWrite(input.slot, () => db.transaction("rw", [db.saves, db.saveMetadata, db.saveArchives, db.archiveMetadata, db.saveSyncIntents, db.steamSyncBases], async () => {
    const pending = input.steam ? await db.saveSyncIntents.get(syncTaskId("steam", input.slot)) : undefined;
    if (pending?.steamAccount && pending.steamAccount !== input.steam?.account) throw new Error("Sign in to the original Steam account.");
    const priorArchive = await db.saveArchives.get(archiveId);
    if (priorArchive) {
      const currentRaw = await db.saves.get(input.slot);
      if (!currentRaw) {
        throw new Error("Resolved conflict archive exists but the selected save is missing.");
      }
      return {
        applied: false,
        sync: pending,
        selected: await unpackSave(currentRaw),
        archive: archiveSummary(priorArchive),
      };
    }

    const currentRaw = await db.saves.get(input.slot);
    if (!currentRaw) throw new Error("The local save disappeared before conflict resolution.");
    const current = await unpackSave(currentRaw);
    const reviewedLocal = input.selectedSource === "local" ? selected : losing;
    if (current.savedAt !== input.expectedLocalTimestamp || (reviewedLocal.storageRevision !== undefined
      && reviewedLocal.storageRevision !== current.storageRevision)) {
      throw new Error(
        "This save changed after the conflict prompt opened. Review the updated versions before choosing again.",
      );
    }

    const archive = await putArchive({
      id: archiveId,
      slot: input.slot,
      kind: "conflict-loser",
      source: input.losingSource,
      createdAt: Date.now(),
      reason: `Preserved when ${input.selectedSource} was chosen during conflict resolution`,
      conflictId: input.conflictId,
      selectedSource: input.selectedSource,
    }, await packSave(losing));
    const promoted: SaveRecord = {
      ...selected,
      storageRevision: await nextStorageRevision(input.slot, current),
    };
    await archivePendingSupabaseHead(input.slot, await queuedSupabaseArchives(input.slot));
    await putSave(await packSave(promoted));
    const sync = input.steam ? await enqueueSaveSync(promoted, "steam", input.steam.guard, input.steam.account) : undefined;
    await pruneArchives(input.slot);

    return {
      applied: true,
      sync,
      selected: promoted,
      archive,
    };
  }));
}

/** Restore a recovery generation while preserving the displaced current row. */
export async function restoreSaveArchive(id: string): Promise<SaveRecord> {
  const snapshot = await db.archiveMetadata.get(id);
  if (!snapshot) throw new Error("That recovery copy is no longer available.");
  return orderedSlotWrite(snapshot.slot, () => db.transaction("rw", [db.saves, db.saveMetadata, db.saveArchives, db.archiveMetadata, db.saveSyncIntents], async () => {
    const archive = await db.saveArchives.get(id);
    if (!archive) throw new Error("That recovery copy is no longer available.");
    const recovered = await unpackSave(archive.record);
    const currentRaw = await db.saves.get(archive.slot);
    let current: SaveRecord | undefined;
    if (currentRaw) {
      try {
        current = await unpackSave(currentRaw);
      } catch {
        // Replacing a corrupt head is safe; the corrupt bytes are not copied.
      }
    }
    if (current && currentRaw) {
      await putArchive({
        id: archiveIdForPrevious(current),
        slot: archive.slot,
        kind: "previous-generation",
        source: "local",
        createdAt: Date.now(),
        reason: "Displaced by an explicit recovery restore",
      }, currentRaw);
    }
    const restored: SaveRecord = {
      ...createSaveRecord(archive.slot, recovered.name, recovered.state),
      playerExperience: recovered.playerExperience,
      storageRevision: await nextStorageRevision(archive.slot, current),
    };
    await putSave(await packSave(restored));
    await pruneArchives(archive.slot);
    return restored;
  }));
}

function syncTaskId(target: SaveSyncTarget, slot: number, owner?: string): string {
  if (target === "supabase" && owner) return `sync:supabase:${slot}:${encodeURIComponent(owner)}`;
  return `sync:${target}:${slot}`;
}

let syncMutationSequence = 0;

function createSyncMutationId(
  operation: SaveSyncQueueRecord["operation"],
  target: SaveSyncTarget,
  slot: number,
  timestamp: number,
): string {
  syncMutationSequence += 1;
  return `${operation}:${target}:${slot}:${timestamp}:${syncMutationSequence}`;
}

export async function enqueueSaveSync(
  record: SaveRecord,
  target: SaveSyncTarget,
  expectedSteamDigest?: string,
  targetAccount?: string,
): Promise<SaveSyncQueueRecord> {
  const slot = record.slot;
  const supabaseUserId = target === "supabase" ? targetAccount : undefined;
  if (!Number.isInteger(slot) || slot < 0 || slot > MAX_MANUAL_SLOTS) {
    throw new Error("A cloud upload must reference a valid local save slot.");
  }

  return db.transaction(
    "rw",
    [db.saveMetadata, db.saveSyncIntents, db.steamSyncBases],
    async () => {
      const head = await db.saveMetadata.get(slot);
      if (!head || head.unavailable || !Number.isSafeInteger(head.storageRevision)) {
        throw new Error("The queued cloud upload requires an authoritative local save revision.");
      }
      persistenceFaultInjector?.("after-sync-head-normalization-before-intent");
      const now = Date.now();
      const id = syncTaskId(target, slot, supabaseUserId);
      const existing = await db.saveSyncIntents.get(id);
      const exactRevision = record.storageRevision === head.storageRevision && record.savedAt === head.savedAt;
      if (supabaseUserId) {
        if (!Number.isSafeInteger(record.storageRevision) || record.storageRevision! < 1) {
          throw new Error("A cloud upload requires an owned local save revision.");
        }
        if (!exactRevision && existing && (existing.operation === "delete" ||
            existing.sourceStorageRevision >= record.storageRevision!)) return existing;
      }
      const base = target === "steam" ? await db.steamSyncBases.get(slot) : undefined;
      const account = expectedSteamDigest ? targetAccount
        : existing ? existing.steamAccount : base?.account ?? targetAccount;
      const sameRequest = existing?.operation === "upload" && existing.sourceStorageRevision === head.storageRevision;
      const reuse = existing && (!existing.steamGuardReviewed || sameRequest);
      const digest = (exactRevision ? expectedSteamDigest : undefined) ?? (reuse ? existing.expectedSteamDigest : base?.digest);
      const reviewed = Boolean(exactRevision && expectedSteamDigest || sameRequest && existing?.steamGuardReviewed);
      const task: SaveUploadSyncQueueRecord = {
        id,
        slot,
        target,
        status: "pending",
        attempts: 0,
        createdAt: existing?.operation === "delete"
          ? now
          : existing?.createdAt ?? now,
        updatedAt: now,
        operation: "upload",
        mutationId: createSyncMutationId("upload", target, slot, now),
        sourceStorageRevision: supabaseUserId ? record.storageRevision! : head.storageRevision!,
        sourceSavedAt: supabaseUserId ? record.savedAt : head.savedAt,
        ...(supabaseUserId ? { supabaseUserId } : {}),
        ...(target === "steam" ? { ...(digest ? { expectedSteamDigest: digest } : {}), steamGuardReviewed: reviewed, steamAccount: account } : {}),
      };
      if (supabaseUserId) await db.saveSyncIntents.delete(syncTaskId("supabase", slot));
      await db.saveSyncIntents.put(task);
      return task;
    },
  );
}

/**
 * Commit deletion locally and replace every known remote write with a durable
 * delete tombstone in the same transaction. Existing tombstones are reused so
 * repeated delete requests remain idempotent.
 */
export async function deleteSaveAndEnqueueRemoteDeletes(
  slot: number,
  requestedTargets: readonly SaveSyncTarget[],
  steamAccount?: string,
  supabaseUserId?: string,
): Promise<SaveDeleteSyncQueueRecord[]> {
  return orderedSlotWrite(slot, () => db.transaction(
    "rw",
    [db.saves, db.saveMetadata, db.saveArchives, db.archiveMetadata, db.saveSyncIntents, db.steamSyncBases, db.table("saveSyncQueue")],
    async () => {
      const existing = await db.saveSyncIntents.where("slot").equals(slot).toArray();
      const previous = await db.saveMetadata.get(slot);
      const targets = new Set<SaveSyncTarget>(requestedTargets);
      for (const task of existing) {
        if (task.target !== "supabase" || task.supabaseUserId === supabaseUserId) targets.add(task.target);
      }

      const now = Date.now();
      const tombstones: SaveDeleteSyncQueueRecord[] = [];
      for (const target of targets) {
        const id = syncTaskId(target, slot, supabaseUserId);
        const priorStored = existing.find((task) => task.id === id);
        const base = target === "steam" ? await db.steamSyncBases.get(slot) : undefined;
        const tombstone: SaveDeleteSyncQueueRecord = priorStored?.operation === "delete"
          ? {
              ...priorStored,
              status: "pending",
              updatedAt: now,
              lastError: undefined,
            }
          : {
              id,
              slot,
              target,
              operation: "delete",
              ...(target === "supabase" && supabaseUserId ? { supabaseUserId } : {}),
              mutationId: createSyncMutationId("delete", target, slot, now),
              deletedAt: now,
              ...(previous ? { previousPreview: { scoutName: previous.scoutName, season: previous.season, week: previous.week, reputation: previous.reputation } } : {}),
              ...(target === "steam" ? {
                expectedSteamDigest: priorStored && !priorStored.steamGuardReviewed ? priorStored.expectedSteamDigest : base?.digest,
                steamAccount: priorStored ? priorStored.steamAccount : base?.account ?? steamAccount,
              } : {}),
              status: "pending",
              attempts: 0,
              createdAt: now,
              updatedAt: now,
            };
        await db.saveSyncIntents.put(tombstone);
        tombstones.push(tombstone);
      }

      if (supabaseUserId) await db.saveSyncIntents.delete(syncTaskId("supabase", slot));
      const pins = await queuedSupabaseArchives(slot);
      await archivePendingSupabaseHead(slot, pins);
      await db.saves.delete(slot);
      await db.saveMetadata.delete(slot);
      const archives = await db.archiveMetadata.where("slot").equals(slot).primaryKeys();
      const discarded = archives.filter(id => !pins.has(id));
      await db.saveArchives.bulkDelete(discarded);
      await db.archiveMetadata.bulkDelete(discarded);
      await db.table("saveSyncQueue").where("slot").equals(slot).delete();
      return tombstones;
    },
  ));
}

export async function listSaveSyncQueue(): Promise<SaveSyncQueueRecord[]> {
  return db.saveSyncIntents.orderBy("updatedAt").toArray();
}

export async function getSaveSyncTask(target: SaveSyncTarget, slot: number, owner?: string): Promise<SaveSyncQueueRecord | null> {
  return (await db.saveSyncIntents.get(syncTaskId(target, slot, owner))) ?? null;
}

export async function markSaveSyncTaskPending(taskId: string): Promise<SaveSyncQueueRecord | null> {
  return db.transaction("rw", db.saveSyncIntents, async () => {
    const task = await db.saveSyncIntents.get(taskId);
    if (!task) return null;
    const pending: SaveSyncQueueRecord = { ...task, status: "pending", updatedAt: Date.now(), lastError: undefined };
    await db.saveSyncIntents.put(pending);
    return pending;
  });
}

type SyncTaskHydrationResult =
  | { status: "ready"; task: ExecutableSaveSyncTask }
  | { status: "missing" | "superseded" };

async function hydrateSaveSyncTask(
  taskId: string,
  expectedMutationId: string,
): Promise<SyncTaskHydrationResult> {
  const result = await db.transaction("rw", [db.saves, db.saveArchives, db.saveSyncIntents], async () => {
    const task = await db.saveSyncIntents.get(taskId);
    if (!task) return { status: "missing" as const };
    if (task.mutationId !== expectedMutationId) return { status: "superseded" as const };
    if (task.target === "supabase" && !task.supabaseUserId) {
      throw new Error("This earlier cloud change has no account attached. Save or delete the slot again while signed in.");
    }
    if (task.operation === "delete") return { status: "delete" as const, task };
    const head = await db.saves.get(task.slot);
    if (task.target === "supabase" && task.supabaseUserId &&
        (head?.storageRevision !== task.sourceStorageRevision || head.savedAt !== task.sourceSavedAt)) {
      const id = archiveIdForPrevious({ slot: task.slot, storageRevision: task.sourceStorageRevision, savedAt: task.sourceSavedAt });
      const archived = await db.saveArchives.get(id);
      if (!archived) throw new Error("The queued account save is unavailable. Choose a local career to save again.");
      return { status: "upload" as const, task, head: archived.record };
    }
    if (!head) throw new Error("The queued cloud upload has no authoritative local save.");
    if (head.schemaVersion !== CURRENT_SAVE_SCHEMA_VERSION || !Number.isSafeInteger(head.storageRevision)
      || !Number.isSafeInteger(task.sourceStorageRevision) || task.sourceStorageRevision < 1
      || head.storageRevision! < task.sourceStorageRevision) {
      throw new Error("The local save journal is older than the queued cloud revision or its revision is invalid.");
    }
    if (head.storageRevision === task.sourceStorageRevision && head.savedAt !== task.sourceSavedAt) {
      throw new Error("The queued cloud revision does not match the authoritative save timestamp.");
    }
    let pointer = task;
    if (head.storageRevision !== task.sourceStorageRevision) {
      const { expectedSteamDigest, ...prior } = task;
      pointer = { ...prior, ...(!task.steamGuardReviewed && task.steamAccount && expectedSteamDigest ? { expectedSteamDigest } : {}),
        steamGuardReviewed: false, sourceStorageRevision: head.storageRevision!, sourceSavedAt: head.savedAt };
      await db.saveSyncIntents.put(pointer);
    }
    return { status: "upload" as const, task: pointer, head };
  });
  if (result.status === "delete") return { status: "ready", task: result.task };
  if (result.status !== "upload") return result;
  return { status: "ready", task: { ...result.task, record: await unpackSave(result.head) } };
}

/**
 * Run one persisted task with an injected uploader. Completion/failure writes
 * are revision-guarded so an older in-flight upload cannot clear newer work.
 */
export async function processSaveSyncTask(
  taskId: string,
  execute: (task: ExecutableSaveSyncTask) => Promise<SteamSyncBase | void>,
): Promise<"synced" | "failed" | "superseded" | "missing"> {
  const stored = await db.saveSyncIntents.get(taskId);
  if (!stored) return "missing";
  const mutationId = stored.mutationId;
  try {
    const hydration = await hydrateSaveSyncTask(taskId, mutationId);
    if (hydration.status !== "ready") return hydration.status;
    const task = hydration.task;
    const ack = await execute(task);
    return db.transaction("rw", [db.saveMetadata, db.saveSyncIntents, db.steamSyncBases, db.saveArchives, db.archiveMetadata], async () => {
      const latestStored = await db.saveSyncIntents.get(taskId);
      if (ack) await db.steamSyncBases.put(ack);
      if (!latestStored) return "missing" as const;
      const latest = latestStored;
      if (latest.mutationId !== mutationId) {
        if (ack && latest.expectedSteamDigest === task.expectedSteamDigest &&
            (!latest.steamAccount || latest.steamAccount === ack.account)) {
          await db.saveSyncIntents.update(taskId, { expectedSteamDigest: ack.digest, steamAccount: ack.account });
        }
        return "superseded" as const;
      }

      // Supabase acknowledged the exact owned revision. Changes by another account are separate intents.
      if (task.operation === "upload" && !task.supabaseUserId) {
        if (latest.operation !== "upload") return "superseded" as const;
        const rawHead = await db.saveMetadata.get(task.slot);
        if (!rawHead) {
          throw new Error(
            "The authoritative local save disappeared during cloud upload.",
          );
        }
        const currentRevision = rawHead.storageRevision;
        if (
          currentRevision === undefined
          || !Number.isSafeInteger(currentRevision)
          || currentRevision < task.sourceStorageRevision
        ) {
          throw new Error(
            "The local save journal changed incompatibly during cloud upload.",
          );
        }
        if (currentRevision > task.sourceStorageRevision) {
          const rebased: SaveUploadSyncQueueRecord = {
            ...latest,
            ...(ack ? { expectedSteamDigest: ack.digest, steamAccount: ack.account } : {}),
            status: "pending",
            sourceStorageRevision: currentRevision,
            sourceSavedAt: rawHead.savedAt,
            updatedAt: Date.now(),
            lastError: undefined,
          };
          await db.saveSyncIntents.put(rebased);
          return "superseded" as const;
        }
        if (rawHead.savedAt !== task.sourceSavedAt) {
          throw new Error(
            "The local save timestamp changed without a journal revision.",
          );
        }
      }
      await db.saveSyncIntents.delete(taskId);
      if (task.operation === "upload" && task.supabaseUserId && !await db.saveMetadata.get(task.slot)) {
        // Local deletion retained this generation only to finish another account's upload.
        const id = archiveIdForPrevious({ slot: task.slot, storageRevision: task.sourceStorageRevision, savedAt: task.sourceSavedAt });
        if (!(await queuedSupabaseArchives(task.slot)).has(id)) {
          await db.saveArchives.delete(id);
          await db.archiveMetadata.delete(id);
        }
      }
      return "synced" as const;
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return db.transaction("rw", db.saveSyncIntents, async () => {
      const latestStored = await db.saveSyncIntents.get(taskId);
      if (!latestStored) return "missing" as const;
      const latest = latestStored;
      if (latest.mutationId !== mutationId) return "superseded" as const;
      await db.saveSyncIntents.put({
        ...latestStored,
        mutationId: latest.mutationId,
        status: "failed",
        attempts: latest.attempts + 1,
        updatedAt: Date.now(),
        lastError: message,
      });
      return "failed" as const;
    });
  }
}

/** Validate a complete v5 record and derive its display metadata from the career. */
export function migrateSaveRecord(raw: unknown): SaveRecord {
  return normalizeSaveRecord(raw, false);
}

function normalizeSaveRecord(raw: unknown, ownsData: boolean): SaveRecord {
  const envelope = migrateSaveEnvelope(raw);
  const requiredMetadata = [
    "slot",
    "name",
    "season",
    "week",
    "scoutName",
    "specialization",
    "reputation",
  ] as const;

  for (const key of requiredMetadata) {
    if (!(key in envelope)) {
      throw new SaveMigrationError("CORRUPT_SAVE", `Invalid save data: missing record metadata ${key}`);
    }
  }

  const record = envelope as unknown as SaveRecord;
  if (!Number.isInteger(record.slot) || record.slot < 0 || record.slot > MAX_MANUAL_SLOTS) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: slot must be between 0 and 5");
  }
  if (typeof record.name !== "string" || record.name.length === 0) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: missing save name");
  }
  if (!Number.isInteger(record.season) || record.season < 1) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: season must be a positive integer");
  }
  if (!Number.isInteger(record.week) || record.week < 1) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: week must be a positive integer");
  }
  if (typeof record.scoutName !== "string" || record.scoutName.length === 0) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: missing scout name");
  }
  if (
    typeof record.specialization !== "string" ||
    !["youth", "firstTeam", "regional", "data"].includes(record.specialization)
  ) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: unsupported specialization");
  }
  if (typeof record.reputation !== "number" || !Number.isFinite(record.reputation)) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: reputation must be finite");
  }
  if (
    record.storageRevision !== undefined
    && (!Number.isInteger(record.storageRevision) || record.storageRevision < 0)
  ) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: storageRevision must be a non-negative integer");
  }

  const state = normalizeSaveState(record.state, ownsData);
  return {
    ...record,
    season: state.currentSeason,
    week: state.currentWeek,
    scoutName: `${state.scout.firstName} ${state.scout.lastName}`,
    specialization: state.scout.primarySpecialization,
    reputation: state.scout.reputation,
    state,
  };
}

const recordFields = [
  "scout", "runManifest", "schedule", "leagues", "clubs", "players", "fixtures",
  "observations", "reports", "reportWorkItems", "scoutingCases", "reportDeliveries",
  "clubDecisions", "youthRecruitmentBriefs", "recommendationReviews", "contacts",
  "npcScouts", "npcReports", "npcDelegations", "territories", "eventDirector",
  "consequenceState", "rivalScouts", "rivalOrganizationState", "managerProfiles",
  "contactIntel", "unsignedYouth", "placementReports", "reflectionJournal", "legacyScore",
  "subRegions", "youthTournaments", "retiredPlayers", "systemFitCache", "statisticalProfiles",
  "analystReports", "regionalKnowledge", "matchRatings", "disciplinaryRecords", "freeAgentPool",
] as const satisfies readonly (keyof GameState)[];
const listFields = [
  "countries", "jobOffers", "performanceReviews", "inbox", "narrativeEvents", "activeStorylines",
  "unlockedTools", "seasonEvents", "completedScenarioIds", "discoveryRecords", "performanceHistory",
  "playedFixtures", "completedInteractiveSessions", "watchlist", "gutFeelings", "alumniRecords",
  "internationalAssignments", "retiredPlayerIds", "playerMovementHistory", "managerDirectives",
  "clubResponses", "transferRecords", "predictions", "dataAnalysts", "anomalyFlags", "eventChains",
  "activeNegotiations", "rivalActivities", "boardReactions", "satisfactionHistory", "freeAgentNegotiations",
] as const satisfies readonly (keyof GameState)[];

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalidState(reason: string): never {
  throw new SaveMigrationError("CORRUPT_SAVE", `Invalid save data: ${reason}`);
}

/** Validate an already-decoded v5 state and give the caller a private copy. */
export function migrateSaveState(raw: unknown): GameState {
  return normalizeSaveState(raw, false);
}

function normalizeSaveState(raw: unknown, ownsData: boolean): GameState {
  try {
    raw = unpackRatingState(raw);
  } catch {
    return invalidState("invalid compressed match ratings");
  }
  if (!isObjectRecord(raw)) return invalidState("expected an object game state");
  if (!Number.isInteger(raw.currentSeason) || (raw.currentSeason as number) < 1
    || !Number.isInteger(raw.currentWeek) || (raw.currentWeek as number) < 1) {
    return invalidState("currentSeason and currentWeek must be positive integers");
  }
  if (!isObjectRecord(raw.scout)) return invalidState("scout must be an object");
  if (typeof raw.seed !== "string" || !raw.seed.trim()) return invalidState("missing simulation seed");
  for (const key of recordFields) {
    if (!isObjectRecord(raw[key])) return invalidState(`expected object ${key}`);
  }
  for (const key of listFields) {
    if (!Array.isArray(raw[key])) return invalidState(`expected array ${key}`);
  }
  const state = raw as unknown as GameState;
  if (!state.countries.length || !state.countries.every((country) => typeof country === "string" && country.length > 0)) {
    return invalidState("invalid country list");
  }
  if (!["casual", "normal", "hard", "ironman"].includes(state.difficulty)) return invalidState("invalid difficulty");
  const scout = state.scout;
  if (typeof scout.id !== "string" || !scout.id || typeof scout.firstName !== "string" || !scout.firstName.trim()
    || typeof scout.lastName !== "string" || !scout.lastName.trim()
    || !["youth", "firstTeam", "data", "regional"].includes(scout.primarySpecialization)
    || !Number.isFinite(scout.reputation) || !isObjectRecord(scout.skills)) {
    return invalidState("invalid scout identity or skills");
  }
  if ("assistantScouts" in raw) return invalidState("obsolete staff roster in schema 5");
  if (raw.watchlistNotes !== undefined && (!isObjectRecord(raw.watchlistNotes)
    || Object.values(raw.watchlistNotes).some((note) => typeof note !== "string" || note.length > 2000))) {
    return invalidState("invalid watchlist note");
  }
  if (raw.watchlistTags !== undefined && (!isObjectRecord(raw.watchlistTags)
    || Object.values(raw.watchlistTags).some((tag) => !WATCHLIST_TAGS.some((allowed) => allowed === tag)))) {
    return invalidState("invalid watchlist tag");
  }
  if (raw.shadowSquad !== undefined && (!isObjectRecord(raw.shadowSquad)
    || Object.entries(raw.shadowSquad).some(([position, choices]) => !ALL_POSITIONS.some((p) => p === position)
      || !isObjectRecord(choices) || Object.entries(choices).some(([slot, id]) =>
        (slot !== "firstChoice" && slot !== "cover") || typeof id !== "string" || !id)))) {
    return invalidState("invalid shadow squad");
  }
  if (state.careerEraDirectorState !== undefined && (!isObjectRecord(state.careerEraDirectorState) || state.careerEraDirectorState.version !== 1)) {
    return invalidState("unsupported career era state");
  }
  if (state.finances !== undefined && (!isObjectRecord(state.finances) || !Array.isArray(state.finances.employees)
    || !Array.isArray(state.finances.transactions) || !Number.isFinite(state.finances.balance))) {
    return invalidState("invalid agency roster or financial ledger");
  }
  const manifest = state.runManifest;
  if (manifest.manifestVersion !== RUN_MANIFEST_VERSION
    || !["standard", "ironman"].includes(manifest.integrity)) {
    return invalidState("unsupported run identity");
  }
  let errors: string[];
  try {
    errors = validateRunManifest(manifest, state.seed);
  } catch {
    return invalidState("malformed run identity");
  }
  if (errors.length) return invalidState(errors.join(", "));
  let loaded: GameState;
  try {
    loaded = ownsData ? state : structuredClone(state);
  } catch {
    return invalidState("game state is not cloneable");
  }
  const session = loaded.activeObservationSession;
  if (session && (session.state === "complete"
    || loaded.completedInteractiveSessions.includes(session.activityInstanceId ?? session.id))) {
    loaded.activeObservationSession = null;
  }
  if (loaded.activeScenarioId || loaded.completedScenarioIds.length) {
    loaded = reconcileScenarioAuthority(loaded);
  }
  if (loaded.worldConditionArcState) {
    if (!isObjectRecord(loaded.consequenceState.decisions)
      || !isObjectRecord(loaded.worldConditionArcState.active)
      || !Array.isArray(loaded.worldConditionArcState.completed)) {
      return invalidState("invalid world arc decisions");
    }
    const now = { week: loaded.currentWeek, season: loaded.currentSeason };
    const repair = closeOrphanedWorldConditionArcDecisions({
      state: loaded.worldConditionArcState, decisions: loaded.consequenceState.decisions, now,
    });
    if (repair.closedDecisionIds.length > 0) {
      loaded.consequenceState.decisions = repair.decisions;
      const closed = new Set(repair.closedDecisionIds);
      loaded.inbox = loaded.inbox.map((message) =>
        message.relatedId && closed.has(message.relatedId) ? { ...message, actionRequired: false } : message,
      );
    }
    if (Object.keys(loaded.worldConditionArcState.active).length > 0) {
      loaded.worldConditionArcState = reconcileWorldConditionArcDecisions({
        state: loaded.worldConditionArcState, decisions: repair.decisions, now,
        seasonLength: getSeasonLength(loaded.fixtures, loaded.currentSeason),
      });
    }
  }
  return captureLegacyPlacementMandates(loaded);
}

export { db };

/** The archive, reviewed choice and its mirror intent commit together, even when
 * the local side was deleted or both competing copies live on Steam. */
export async function commitSteamBranchChoice(input: {
  slot: number; guard: string; account: string;
  expectedLocalRevision?: number; expectedDeleteIntent?: string;
  selected: SaveRecord | null; losing: SaveRecord | null; losingSource: "local" | "steam";
  selectedDeletedAt: number;
}): Promise<SaveSyncQueueRecord> {
  const { slot } = input;
  return orderedSlotWrite(slot, () => db.transaction("rw",
    [db.saves, db.saveMetadata, db.saveArchives, db.archiveMetadata, db.saveSyncIntents], async () => {
      const head = await db.saveMetadata.get(slot);
      const id = syncTaskId("steam", slot);
      const pending = await db.saveSyncIntents.get(id);
      if (head?.storageRevision !== input.expectedLocalRevision ||
          (pending?.operation === "delete" ? pending.mutationId : undefined) !== input.expectedDeleteIntent) {
        throw new Error("The local slot changed while the decision was open.");
      }
      if (pending?.steamAccount && pending.steamAccount !== input.account) throw new Error("Sign in to the original Steam account.");
      const now = Date.now();
      if (input.losing) {
        const archiveId = `branch:${slot}:${input.guard}:${input.losing.savedAt}:${input.losing.storageRevision ?? 0}`;
        await putArchive({ id: archiveId, slot, kind: "conflict-loser", source: input.losingSource,
          createdAt: now, reason: "Preserved by the Steam recovery decision", conflictId: archiveId }, await packSave(input.losing));
      }
      const operation = input.selected ? "upload" : "delete";
      const base = { id, slot, target: "steam" as const, status: "pending" as const, attempts: 0, createdAt: now, updatedAt: now,
        mutationId: createSyncMutationId(operation, "steam", slot, now), steamAccount: input.account, expectedSteamDigest: input.guard, steamGuardReviewed: true };
      let task: SaveSyncQueueRecord;
      await archivePendingSupabaseHead(slot, await queuedSupabaseArchives(slot));
      if (input.selected) {
        const revision = await nextStorageRevision(slot, head);
        await putSave(await packSave({ ...input.selected, storageRevision: revision }));
        task = { ...base, operation: "upload", sourceStorageRevision: revision, sourceSavedAt: input.selected.savedAt };
      } else {
        await db.saves.delete(slot);
        await db.saveMetadata.delete(slot);
        task = { ...base, operation: "delete", deletedAt: input.selectedDeletedAt };
      }
      await db.saveSyncIntents.put(task);
      await pruneArchives(slot);
      return task;
    }));
}
