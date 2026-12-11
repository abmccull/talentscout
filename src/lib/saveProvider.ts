/**
 * SaveProvider — unified multi-backend save abstraction.
 *
 * Provides a single interface that writes to all available save backends
 * and reads back the most recent version across all of them.
 *
 * Backends (by priority):
 *   1. IndexedDB (primary — always available, fastest, never skipped)
 *   2. Steam Cloud — when getSteam().isAvailable() returns true
 *   3. Supabase — when the Supabase client is configured and a userId is known
 *
 * This module is intentionally decoupled from the existing CloudSaveProvider
 * hierarchy.  It is a new, higher-level abstraction designed to sit above all
 * three backends. First-party callers use a structured GameState boundary;
 * the older serialized JSON API remains available for external compatibility.
 *
 * Usage:
 *   const provider = createSaveProvider({ userId: authStore.userId });
 *   await provider.saveState("autosave", gameState);
 *   const result = await provider.load("autosave");
 *
 * Steam Cloud notes:
 *   The Steam IPC layer (SteamInterface) uses numeric slot indices.  We map
 *   named slots to numbers:
 *     "autosave" → slot 0     ("talentscout_autosave.json" conceptually)
 *     "slot_1"   → slot 1     ("talentscout_slot_1.json" conceptually)
 *     "slot_2"   → slot 2     etc.
 *   Non-canonical slot names are rejected before any backend can be touched.
 */

import {
  getSteam,
  isSteamRuntimeConfigured,
} from "@/lib/steam/steamInterface";
import { SUPABASE_CONFIGURED } from "@/lib/supabaseConfiguration";
import { packRatingState, packLegacyRatings, ratingStateSchemaVersion } from "../../electron/save-rating-codec";
import {
  saveGameWithResult,
  saveCapturedGameplay,
  readLocalSaveCandidate,
  listSaves,
  deleteSaveAndEnqueueRemoteDeletes,
  commitConflictResolution,
  commitSteamBranchChoice,
  captureSteamReadSnapshot,
  rememberSteamRead,
  type SteamReadSnapshot,
  type ExecutableSaveSyncTask,
  type SteamSyncBase,
  enqueueSaveSync,
  getSaveSyncTask,
  listSaveArchives,
  listSaveSyncQueue,
  markSaveSyncTaskPending,
  processSaveSyncTask,
  restoreSaveArchive,
  migrateSaveRecord,
  type SaveArchiveSummary,
  type SaveRecoveryNotice,
  type SaveRecord,
  type SaveGameCommit,
  type SaveSyncQueueRecord,
  type SaveSyncTarget,
  type SaveUnavailableNotice,
} from "@/lib/db";
import type { SaveReadPayload } from "./saveReadResult";
import type { ObservationSaveSnapshot } from "./observationSaveSnapshot";
import type { SaveHeadMetadata } from "./localSaveCodec";
import type { GameState } from "@/engine/core/types";
import { careerAttemptIdOf } from "@/engine/career/careerAttempt";
import { reportRendererError as captureException } from "@/lib/reportRendererError";
import { mergePersistedPlayerExperience } from "@/lib/playerExperience";
import { CURRENT_SAVE_SCHEMA_VERSION, SaveMigrationError } from "@/lib/saveEnvelope";
import { serializeSaveEnvelope } from "@/lib/saveEnvelope";
import {
  deleteMobileMirroredSave,
  ensureMobileMirrorsRehydrated,
  mirrorSaveSlotToMobile,
} from "@/lib/mobile/nativeSaveMirror";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** The source backend that provided or will receive a particular save. */
export type SaveSource = "local" | "steam" | "supabase";

/**
 * A save entry as surfaced by listSaves().
 * Multiple sources may hold the same slotName; callers receive one entry per
 * (slotName, source) pair — deduplication happens at the slotName level only
 * inside load(), which always picks the newest version.
 */
export interface SaveEntry {
  slotName: string;
  slot: number;
  source: SaveSource;
  name: string;
  scoutName: string;
  season: number;
  week: number;
  specialization: string;
  reputation: number;
  savedAt: number; // Unix ms
  digest?: string; // Steam wire revision used when a conflict decision is committed.
  contentDigest?: string;
  requiresReview?: boolean;
  deleted?: boolean;
  /** Present when the newest local generation is corrupt and this row is a verified fallback. */
  recovery?: SaveRecoveryNotice;
  unavailable?: SaveUnavailableNotice;
}

/**
 * Result of a successful load() call.
 *
 * `state` is the canonical structured payload used by first-party callers.
 * `data` remains a lazy legacy compatibility view: it is serialized only when
 * an older integration explicitly reads it.
 */
export interface LoadResult extends Required<SaveReadPayload> {
  /** Commit the Steam parent only after this career has taken the screen. */
  acknowledgeSteamLoad?: () => Promise<void>;
  playerExperience?: SaveRecord["playerExperience"];
  source: SaveSource;
  name: string;
  timestamp: number; // Unix ms
  recovery?: SaveRecoveryNotice;
}

export interface ConflictResolutionResult extends LoadResult {
  archived: SaveArchiveSummary;
}

export interface PersistentCloudSyncStatus {
  pendingCount: number;
  failedCount: number;
  lastError: string | null;
  oldestQueuedAt: number | null;
  conflictSlots?: number[];
}

export interface SaveOptions {
  waitForCloud?: boolean;
  /**
   * Wait for queued remote mirrors to finish attempting upload before
   * resolving, without rejecting a committed local save when offline.
   */
  awaitCloudBestEffort?: boolean;
}

/** Result returned by the structured save boundary before cloud mirroring. */
export type SaveWriteResult = SaveGameCommit;

/**
 * Describes a conflict between a local save and a cloud save for the same
 * slot. This also represents reviewed remote forks and pending deletions.
 *
 * The `preview` field is a short human-readable description of the save
 * (e.g. "Season 3 · Week 22 · Rep 75") to help the player decide which
 * version to keep without loading the full state.
 */
export interface SaveConflict {
  reviewedSteamHeads?: string[];
  slotName: string;
  local: { timestamp: number; preview: string; storageRevision?: number; deleted?: boolean; steamDigest?: string; deleteIntent?: string };
  cloud: { timestamp: number; preview: string; source: "steam" | "supabase"; digest?: string; deleted?: boolean };
}

/** Canonical mirrors share an exact timestamp; any difference is a branch. */


// ---------------------------------------------------------------------------
// SaveProvider interface
// ---------------------------------------------------------------------------

export interface SaveProvider {
  /**
   * Persist serialised game data to all available backends.
   * The promise resolves when the primary backend (IndexedDB) has succeeded.
   * Steam Cloud and Supabase writes are fire-and-forget: they do not block
   * the caller and their failures are logged but not re-thrown.
   */
  save(
    slotName: string,
    data: string,
    displayName?: string,
    options?: SaveOptions,
  ): Promise<void>;

  /**
   * Persist an in-memory state directly. This is the preferred first-party
   * boundary: it removes the historical stringify -> parse hop before the
   * canonical migration and local journal commit.
   */
  saveState(
    slotName: string,
    state: unknown,
    displayName?: string,
    options?: SaveOptions,
  ): Promise<SaveWriteResult>;

  /** A snapshot captured when the scout acted, including edits made before a queued save runs. */
  saveCapturedGameplay?(snapshot: ObservationSaveSnapshot, options?: SaveOptions): Promise<void>;

  /**
   * Load game data for the given slot.
   * Queries all available backends in parallel and returns the entry with
   * the newest timestamp.  Returns null when the slot is empty everywhere.
   */
  load(slotName: string, options?: { deferSteamAcknowledgement?: boolean }): Promise<LoadResult | null>;

  /**
   * Load a specific backend copy for the slot instead of automatically
   * choosing the newest source.
   */
  loadFromSource(slotName: string, source: SaveSource): Promise<LoadResult | null>;

  /**
   * List all available saves across every configured backend.
   * Returns one entry per (slotName, source) pair; the list is not
   * deduplicated — a slot that exists in both IndexedDB and Steam will
   * appear twice.  Sorted newest-first by savedAt.
   */
  listSaves(): Promise<SaveEntry[]>;

  /**
   * Commit deletion locally and enqueue an idempotent tombstone for every
   * configured or previously queued remote backend. Offline deletions remain
   * queued and stale remote copies are hidden until retry succeeds.
   */
  delete(slotName: string): Promise<void>;

  /**
   * Compare the local and cloud copies of a save slot.
   * Returns the competing revisions when the player must choose which career to keep.
   */
  checkConflict(slotName: string): Promise<SaveConflict | null>;

  /**
   * Resolve a divergence without destroying the unselected branch. The loser
   * is committed to the local recovery journal before any remote overwrite.
   */
  resolveConflict(
    slotName: string,
    preferredSource: SaveSource,
    reviewed?: SaveConflict,
    assertCurrent?: () => void,
  ): Promise<ConflictResolutionResult>;

  resolveBranchChoice(slotName: string, preferred: SaveSource, reviewed: SaveConflict, assertCurrent?: () => void): Promise<LoadResult | null>;

  /** Player-visible immutable recovery copies, newest first. */
  listRecoveryCopies(slotName?: string): Promise<SaveArchiveSummary[]>;

  /** Restore a journal generation locally while preserving the displaced head. */
  restoreRecoveryCopy(archiveId: string, assertCurrent?: () => void): Promise<LoadResult>;

  /** Persistent offline queue state; unlike the legacy status it survives reloads. */
  getSyncStatus(): Promise<PersistentCloudSyncStatus>;

  /** Retry every queued backend write that is available in this runtime. */
  retryPendingSync(): Promise<PersistentCloudSyncStatus>;
}

/**
 * Minimal compatibility surface for test doubles and older integrations that
 * only implement the legacy string-oriented `save` method.
 */
export type SaveProviderCompatibility = Pick<SaveProvider, "save"> & Partial<
  Pick<SaveProvider, "saveState">
>;

/**
 * Prefer the structured persistence path while preserving legacy providers
 * during a gradual migration. First-party callers should use this instead of
 * serializing a GameState before the provider boundary.
 */
export async function persistGameState(
  provider: SaveProviderCompatibility,
  slotName: string,
  state: unknown,
  displayName?: string,
  options?: SaveOptions,
): Promise<SaveWriteResult | null> {
  if (typeof provider.saveState === "function") {
    return provider.saveState(slotName, state, displayName, options);
  }
  await provider.save(slotName, JSON.stringify(state), displayName, options);
  return null;
}

export { loadResultGameState } from "./saveReadResult";

// ---------------------------------------------------------------------------
// Factory options
// ---------------------------------------------------------------------------

export interface SaveProviderOptions {
  /** The career store applies the profile once the pending load still owns the screen. */
  deferPlayerExperience?: boolean;
  /**
   * The authenticated Supabase user ID.
   * When provided (and `supabase` is configured), Supabase will be included
   * as a backend.  When null/undefined, Supabase is skipped entirely.
   */
  userId?: string | null;

  /**
   * Whether Steam Cloud should participate in reads/listing/conflict checks.
   * Defaults to true. Some beta flows intentionally disable Steam reads so
   * Supabase-backed cloud saves do not collide with stale mirrored copies.
   */
  includeSteam?: boolean;
}

// ---------------------------------------------------------------------------
// Slot name ↔ number mapping
// ---------------------------------------------------------------------------

/**
 * Maps a string slot name to the numeric index used by the IndexedDB and
 * Steam Cloud APIs.
 *
 * Convention:
 *   "autosave"  → 0
 *   "slot_1"    → 1
 *   "slot_2"    → 2
 *   "slot_3"    → 3
 *   "slot_4"    → 4
 *   "slot_5"    → 5
 *
 * The numeric slot feeds directly into db.saveGame() and
 * SteamInterface.setCloudSave() / getCloudSave().
 */
function slotNameToNumber(slotName: string): number {
  if (slotName === "autosave") return 0;
  const match = /^slot_([1-5])$/.exec(slotName);
  if (match) return Number(match[1]);
  throw new RangeError(
    `Unknown save slot "${slotName}". Expected autosave or slot_1 through slot_5.`,
  );
}

/**
 * Inverse mapping — converts a numeric slot to its canonical string name.
 * Used when reading saves from backends that return numeric slot indices.
 */
function slotNumberToName(slot: number): string {
  if (slot === 0) return "autosave";
  return `slot_${slot}`;
}

// ---------------------------------------------------------------------------
// Helpers — Steam
// ---------------------------------------------------------------------------

/**
 * Parse the timestamp from a validated, supported Steam Cloud save record.
 * Future or corrupt records are deliberately excluded from conflict choices.
 *
 * Returns null when the blob is missing, empty, or malformed.
 */
/**
 * Build a short preview string from a SaveRecord-shaped blob.
 * Falls back to a generic label when the shape is unexpected.
 */
function buildPreview(raw: unknown): string {
  try {
    const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (typeof parsed === "object" && parsed !== null) {
      const r = parsed as Record<string, unknown>;
      const season =
        typeof r["season"] === "number"
          ? r["season"]
          : typeof r["currentSeason"] === "number"
            ? r["currentSeason"]
            : "?";
      const week =
        typeof r["week"] === "number"
          ? r["week"]
          : typeof r["currentWeek"] === "number"
            ? r["currentWeek"]
            : "?";
      const scout =
        typeof r["scout"] === "object" && r["scout"] !== null
          ? (r["scout"] as Record<string, unknown>)
          : null;
      const rep =
        typeof r["reputation"] === "number"
          ? r["reputation"]
          : typeof scout?.["reputation"] === "number"
            ? scout["reputation"]
            : "?";
      return `${String(r["scoutName"] ?? r["name"] ?? "Scout")} · Season ${season} · Week ${week} · Rep ${rep}`;
    }
  } catch {
    // Ignore — return fallback below.
  }
  return "Save data";
}

function parseSteamSaveRecord(raw: string | null): SaveRecord | null {
  if (!raw) return null;
  try {
    return migrateSaveRecord(JSON.parse(raw) as unknown);
  } catch (error) {
    if (error instanceof SaveMigrationError && error.code === "FUTURE_VERSION") throw error;
    return null;
  }
}

async function saveContentDigest(record: SaveRecord, state: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([record.name, state, record.playerExperience ?? null]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function matchesCloudContent(record: SaveRecord, expected: string): Promise<boolean> {
  const packed = packRatingState(record.state);
  if (await saveContentDigest(record, packed) === expected) return true;
  if (ratingStateSchemaVersion(packed) === 7 && await saveContentDigest(record, packLegacyRatings(record.state)) === expected) return true;
  // Earlier v5 sidecars fingerprinted the expanded ledger.
  return packed !== record.state && await saveContentDigest(record, record.state) === expected;
}

interface RecordCandidate {
  record: SaveRecord;
  source: SaveSource;
  steamDigest?: string;
  steamRead?: SteamReadSnapshot;
  recovery?: SaveRecoveryNotice;
}

function candidateToLoadResult(candidate: RecordCandidate, deferPlayerExperience: boolean): LoadResult {
  if (!deferPlayerExperience) mergePersistedPlayerExperience(candidate.record.playerExperience);
  let serializedState: string | undefined;
  const result: Omit<LoadResult, "data"> = {
    state: candidate.record.state,
    playerExperience: candidate.record.playerExperience,
    source: candidate.source,
    name: candidate.record.name,
    timestamp: candidate.record.savedAt,
    recovery: candidate.recovery,
  };
  return Object.defineProperty(result, "data", {
    enumerable: true,
    get(): string {
      serializedState ??= JSON.stringify(candidate.record.state);
      return serializedState;
    },
  }) as LoadResult;
}

function conflictIdFor(
  slot: number,
  local: SaveRecord,
  cloud: RecordCandidate,
  cloudDigest?: string,
): string {
  return [
    "slot",
    slot,
    "local",
    local.savedAt,
    local.storageRevision ?? 0,
    cloud.source,
    cloud.record.savedAt,
    cloudDigest ?? "",
  ].join(":");
}

// A slot can be saved again while an earlier mirror is still in flight.
// Serializing by persisted queue key prevents a slower old upload from
// landing after the newer one and leaving the remote silently stale.
const syncTaskLocks = new Map<string, Promise<void>>();

// Providers are intentionally short-lived (the active provider is resolved on
// demand), so acknowledgement must outlive an individual provider instance.
// This bounded session cache prevents duplicate cloud uploads for an unchanged
// local revision while still re-attempting a target that becomes available
// later in the session. The durable queue remains the source of truth for
// offline/retry behavior.
const mirroredRevisionByTarget = new Map<string, number>();

function mirrorRevisionKey(target: SaveSyncTarget, record: SaveHeadMetadata, account: string | undefined): string {
  return `${target}:${account ?? "offline"}:${record.slot}`;
}

function mirrorRevision(record: SaveHeadMetadata): number {
  return record.storageRevision ?? record.savedAt;
}

function serializeSyncTask<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = syncTaskLocks.get(key) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(work);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  syncTaskLocks.set(key, settled);
  return run.finally(() => {
    if (syncTaskLocks.get(key) === settled) syncTaskLocks.delete(key);
  });
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

class SaveProviderImpl implements SaveProvider {
  private readonly userId: string | null;
  private readonly includeSteam: boolean;

  private readonly deferPlayerExperience: boolean;

  constructor(options: SaveProviderOptions) {
    this.deferPlayerExperience = options.deferPlayerExperience ?? false;
    this.userId = options.userId ?? null;
    this.includeSteam = options.includeSteam ?? true;
  }

  private configuredSyncTargets(): SaveSyncTarget[] {
    const targets: SaveSyncTarget[] = [];
    const steam = getSteam();
    // The packaged Steam target remains configured while the client is
    // offline or its asynchronous initialization is still resolving. Enqueue
    // first; uploadQueuedRecord will fail safely and retain the task for retry.
    if (
      this.includeSteam
      && (isSteamRuntimeConfigured() || steam.isAvailable())
    ) {
      targets.push("steam");
    }
    if (SUPABASE_CONFIGURED && this.userId) targets.push("supabase");
    return targets;
  }

  private async steamAccount(): Promise<string | undefined> {
    const steam = getSteam();
    if (!this.includeSteam) return undefined;
    if (!steam.getCloudAccount) return "adapter";
    await steam.waitUntilReady?.();
    if (!steam.isAvailable()) return undefined;
    return (await steam.getCloudAccount().catch(() => null)) ?? undefined;
  }

  private async syncSteam(task: ExecutableSaveSyncTask): Promise<SteamSyncBase | void> {
    const steam = getSteam();
    await steam.waitUntilReady?.();
    const account = await this.steamAccount();
    if (!steam.isAvailable() || !account) throw new Error("Steam Cloud is unavailable. This change remains queued.");
    if (task.steamAccount && task.steamAccount !== account) {
      throw new Error("This change belongs to another Steam account. Sign in with that account to sync.");
    }
    const guard = (task.steamAccount ? task.expectedSteamDigest : undefined) ?? "empty";
    const reviewed = guard.startsWith("review:");
    const parents = (reviewed ? guard.slice(7) : guard).split(",").filter(token => token !== "empty");
    const rows = (await steam.listCloudSaveMetadata?.() ?? []).filter(row => row.slot === task.slot);
    if (!task.steamAccount && !(task.operation === "delete" && steam.listCloudSaveMetadata && !rows.length)) {
      throw new Error("STEAM_CLOUD_CONFLICT: Choose whether to sync this offline change to the current Steam account.");
    }
    const same = rows.length === 1 && rows[0];
    // An acknowledgement may have been lost between the Steam commit and the
    // IndexedDB transaction. Accept only the exact same logical generation.
    if (same && !same.requiresReview && task.operation === "upload" && !same.deleted &&
        same.savedAt === task.record.savedAt && same.contentDigest && await matchesCloudContent(task.record, same.contentDigest)) {
      return { slot: task.slot, account, digest: same.digest };
    }
    if (task.operation === "delete" && same && same.deleted && same.savedAt === task.deletedAt) {
      return { slot: task.slot, account, digest: same.digest };
    }
    if (steam.listCloudSaveMetadata && task.operation === "delete" && !rows.length) {
      return { slot: task.slot, account, digest: "empty" };
    }
    if (steam.listCloudSaveMetadata && ((!parents.length && rows.length) || parents.some(parent => !rows.some(row => row.digest === parent)) ||
        (!reviewed && (rows.length !== parents.length || rows.some(row => row.requiresReview))))) {
      throw new Error("STEAM_CLOUD_CONFLICT: Steam has a different revision. Review both versions of this slot.");
    }
    const digest = task.operation === "upload"
      ? await steam.setCloudSave(task.slot, serializeSaveEnvelope(task.record), guard, account)
      : await steam.deleteCloudSave(task.slot, guard, task.deletedAt, account);
    if (digest) return { slot: task.slot, account, digest };
    // Compatibility with integrations that acknowledge writes without returning a revision.
    const after = (await steam.listCloudSaveMetadata?.() ?? []).filter(row => row.slot === task.slot);
    if (task.operation === "delete" && !after.length) return { slot: task.slot, account, digest: "empty" };
    if (task.operation === "upload" && after.length === 1 && after[0].savedAt === task.record.savedAt &&
        after[0].contentDigest && await matchesCloudContent(task.record, after[0].contentDigest)) {
      return { slot: task.slot, account, digest: after[0].digest };
    }
    if (task.operation === "upload" && after.length === 1 && !after[0].contentDigest &&
        await steam.getCloudSave(task.slot, after[0].digest) === serializeSaveEnvelope(task.record)) {
      return { slot: task.slot, account, digest: after[0].digest };
    }
    if (steam.listCloudSaveMetadata && after.length) throw new Error("STEAM_CLOUD_CONFLICT: Steam changed during sync. Review this slot.");
  }

  private async uploadQueuedRecord(record: SaveRecord): Promise<void> {
    if (!SUPABASE_CONFIGURED || !this.userId) {
      throw new Error("Cloud sync is unavailable. The local save remains queued.");
    }
    const { SupabaseCloudSaveProvider } = await import("@/lib/supabaseCloudSave");
    const cloud = new SupabaseCloudSaveProvider(this.userId);
    await cloud.uploadSave(
      record.slot,
      record.state,
      record.name,
      record.savedAt,
      record.playerExperience,
      record.schemaVersion,
    );
  }

  private async deleteQueuedRemote(slot: number, deletedAt: number): Promise<void> {
    if (!SUPABASE_CONFIGURED || !this.userId) {
      throw new Error("Cloud sync is unavailable. The deletion remains queued.");
    }
    const { SupabaseCloudSaveProvider } = await import("@/lib/supabaseCloudSave");
    const cloud = new SupabaseCloudSaveProvider(this.userId);
    await cloud.deleteCloudSave(slot, deletedAt);
  }

  private forCurrentAccount(task: SaveSyncQueueRecord): boolean {
    return task.target !== "supabase" || !task.supabaseUserId || task.supabaseUserId === this.userId;
  }

  private async processQueuedTask(task: SaveSyncQueueRecord): Promise<boolean> {
    return serializeSyncTask(task.id, async () => {
      const outcome = await processSaveSyncTask(task.id, async (current) => {
        if (current.target === "steam") return this.syncSteam(current);
        if (!current.supabaseUserId || current.supabaseUserId !== this.userId) {
          throw new Error("This queued change has no matching cloud account. Save or delete the slot again while signed in.");
        }
        return current.operation === "upload" ? this.uploadQueuedRecord(current.record) : this.deleteQueuedRemote(current.slot, current.deletedAt);
      }, async (queued) => {
        if (queued.target !== "steam") return;
        const steam = getSteam();
        await steam.waitUntilReady?.();
        if (!steam.isAvailable()) throw new Error("Steam Cloud is unavailable. This change remains queued.");
      });
      if (outcome === "failed") {
        const queue = await listSaveSyncQueue();
        const failed = queue.find((entry) => entry.id === task.id);
        const error = failed?.lastError ?? `${task.target} sync failed`;
        markCloudSyncFailed(error);
        captureException(new Error(error));
        return false;
      }
      if (outcome === "synced") markCloudSyncComplete();
      return true;
    });
  }

  private async hasPendingDelete(
    target: SaveSyncTarget,
    slot: number,
  ): Promise<boolean> {
    return (await getSaveSyncTask(target, slot, this.userId ?? undefined))?.operation === "delete";
  }

  private async mirrorRecord(
    record: SaveHeadMetadata,
    waitForCloud: boolean,
    requestedTargets?: readonly SaveSyncTarget[],
    awaitCloudBestEffort = false,
    expectedSteamDigest?: string,
  ): Promise<void> {
    const configured = new Set(this.configuredSyncTargets());
    const targets = requestedTargets
      ? requestedTargets.filter((target) => configured.has(target))
      : [...configured];
    if (targets.length === 0) return;

    const steamAccount = targets.includes("steam") ? await this.steamAccount() : undefined;
    const tasks: SaveSyncQueueRecord[] = [];
    for (const target of targets) {
      tasks.push(await enqueueSaveSync(record, target, target === "steam" ? expectedSteamDigest : undefined, target === "steam" ? steamAccount : this.userId ?? undefined));
    }
    markCloudSyncPending();

    const upload = async () => {
      const outcomes = await Promise.all(
        tasks.map((task) => this.processQueuedTask(task)),
      );
      if (outcomes.some((succeeded) => !succeeded)) {
        throw new Error(
          "The save is safe locally, but one or more cloud copies remain queued.",
        );
      }
      for (const target of targets) {
        mirroredRevisionByTarget.set(mirrorRevisionKey(target, record, target === "steam" ? steamAccount : this.userId ?? undefined), mirrorRevision(record));
      }
    };

    if (waitForCloud) {
      await upload();
    } else if (awaitCloudBestEffort) {
      await upload().catch((error: unknown) => {
        console.warn("SaveProvider: remote mirror remains queued:", error);
      });
    } else {
      void upload().catch((error: unknown) => {
        console.warn("SaveProvider: remote mirror remains queued:", error);
      });
    }
  }

  /**
   * A deduplicated local request must not upload the same revision again. A
   * failed/offline mirror is different: its durable queue row is still work
   * that should get another attempt on the next explicit save.
   */
  private async requiresMirror(record: SaveHeadMetadata): Promise<boolean> {
    const targets = this.configuredSyncTargets();
    if (targets.length === 0) return false;
    const steamAccount = targets.includes("steam") ? await this.steamAccount() : undefined;
    const queued = await Promise.all(
      targets.map((target) => getSaveSyncTask(target, record.slot, this.userId ?? undefined)),
    );
    return queued.some((task) => task !== null)
      || targets.some((target) =>
        mirroredRevisionByTarget.get(mirrorRevisionKey(target, record, target === "steam" ? steamAccount : this.userId ?? undefined))
        !== mirrorRevision(record));
  }

  // -------------------------------------------------------------------------
  // save
  // -------------------------------------------------------------------------

  async save(
    slotName: string,
    data: string,
    displayName?: string,
    options?: SaveOptions,
  ): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data) as unknown;
    } catch (err) {
      throw new Error(
        `SaveProvider.save: invalid save data for slot "${slotName}": ${String(err)}`,
      );
    }

    await this.saveState(slotName, parsed, displayName, options);
  }

  async saveState(
    slotName: string,
    state: unknown,
    displayName?: string,
    options?: SaveOptions,
  ): Promise<SaveWriteResult> {
    const slot = slotNameToNumber(slotName);
    const saveName =
      displayName ?? (slotName === "autosave" ? "Autosave" : `Save ${slot}`);

    let commit: SaveWriteResult;
    try {
      commit = await saveGameWithResult(slot, saveName, state);
    } catch (err) {
      if (err instanceof SaveMigrationError) {
        throw new Error(
          `SaveProvider.saveState: invalid save data for slot "${slotName}": ${err.message}`,
        );
      }
      throw err;
    }

    await this.syncCommittedSave(commit, options);
    return commit;
  }

  async saveCapturedGameplay(snapshot: ObservationSaveSnapshot, options?: SaveOptions): Promise<void> {
    const commit = await saveCapturedGameplay(0, "Autosave", snapshot);
    await this.syncCommittedSave(commit, options);
  }

  private async syncCommittedSave(commit: SaveGameCommit<SaveHeadMetadata>, options?: SaveOptions): Promise<void> {
    if (commit.wrote) {
      const mobileMirror = mirrorSaveSlotToMobile(commit.record.slot).catch((error) => {
        console.warn("[SaveProvider] Native mobile save mirror failed:", error);
      });
      if (options?.waitForCloud) {
        await mobileMirror;
      }
    }
    // The queue row commits before upload begins, so going offline or closing
    // the app cannot turn a successful local save into an untracked cloud gap.
    // When no new revision exists, retry queued work or mirror once to a newly
    // configured target; session acknowledgements suppress duplicate uploads.
    if (commit.wrote || await this.requiresMirror(commit.record)) {
      await this.mirrorRecord(
        commit.record,
        options?.waitForCloud ?? false,
        undefined,
        options?.awaitCloudBestEffort ?? false,
      );
    }
  }

  // -------------------------------------------------------------------------
  // load
  // -------------------------------------------------------------------------

  async load(slotName: string, options?: { deferSteamAcknowledgement?: boolean }): Promise<LoadResult | null> {
    await ensureMobileMirrorsRehydrated();
    const slot = slotNameToNumber(slotName);

    // Gather candidates from all available backends in parallel.
    const candidates = await Promise.all([
      this._loadLocalRecord(slot),
      this._loadSteamRecord(slot),
      this._loadSupabaseRecord(slot),
    ]);

    // Pick the candidate with the newest timestamp.
    let best: RecordCandidate | null = null;
    for (const candidate of candidates) {
      if (!candidate) continue;
      if (!best || candidate.record.savedAt > best.record.savedAt) {
        best = candidate;
      }
    }

    if (!best) return null;
    return this.finishRead(best, options?.deferSteamAcknowledgement);
  }

  async loadFromSource(
    slotName: string,
    source: SaveSource,
  ): Promise<LoadResult | null> {
    const slot = slotNameToNumber(slotName);
    const candidate = await this._loadRecordFromSource(slot, source);
    if (!candidate) return null;
    return this.finishRead(candidate);
  }

  private async finishRead(candidate: RecordCandidate, deferAcknowledgement = false): Promise<LoadResult> {
    const { steamRead, steamDigest, record } = candidate;
    const attemptId = steamRead && record.state.difficulty === "ironman" ? careerAttemptIdOf(record.state) : undefined;
    if (!deferAcknowledgement && steamRead && steamDigest) await this.rememberSteamRead(steamRead, steamDigest, attemptId);
    const result = candidateToLoadResult(candidate, this.deferPlayerExperience);
    if (deferAcknowledgement && steamRead && steamDigest) {
      result.acknowledgeSteamLoad = () => this.rememberSteamRead(steamRead, steamDigest, attemptId);
    }
    return result;
  }

  private async captureSteamRead(slot: number): Promise<SteamReadSnapshot | undefined> {
    const account = await this.steamAccount();
    return account && getSteam().isAvailable() ? captureSteamReadSnapshot(slot, account) : undefined;
  }

  private async rememberSteamRead(snapshot: SteamReadSnapshot, digest: string, attemptId?: string): Promise<void> {
    if (await this.steamAccount() === snapshot.account) await rememberSteamRead(snapshot, digest, attemptId);
  }

  private _loadRecordFromSource(
    slot: number,
    source: SaveSource,
    expectedSteamDigest?: string,
  ): Promise<RecordCandidate | null> {
    switch (source) {
      case "local":
        return this._loadLocalRecord(slot);
      case "steam":
        return this._loadSteamRecord(slot, expectedSteamDigest);
      case "supabase":
        return this._loadSupabaseRecord(slot);
    }
  }

  private async _loadLocalRecord(slot: number): Promise<RecordCandidate | null> {
    try {
      const loaded = await readLocalSaveCandidate(slot);
      if (!loaded) return null;
      return {
        source: "local",
        record: loaded.record,
        recovery: loaded.recovery,
      };
    } catch (err) {
      if (err instanceof SaveMigrationError && err.code === "FUTURE_VERSION") throw err;
      console.warn("SaveProvider: IndexedDB load error:", err);
      captureException(err);
      return null;
    }
  }

  private async _loadSteamRecord(slot: number, expectedDigest?: string): Promise<RecordCandidate | null> {
    if (!this.includeSteam) return null;
    if (expectedDigest === undefined && await this.hasPendingDelete("steam", slot)) return null;
    const steam = getSteam();
    await steam.waitUntilReady?.();
    if (!steam.isAvailable()) return null;

    try {
      const steamRead = await this.captureSteamRead(slot);
      let digest = expectedDigest;
      if (!digest && steam.listCloudSaveMetadata) {
        const rows = (await steam.listCloudSaveMetadata()).filter(row => row.slot === slot);
        const unavailable = rows.find(row => row.unavailable)?.unavailable;
        if (unavailable) throw new SaveMigrationError(unavailable.reason === "future-version" ? "FUTURE_VERSION" : "UNSUPPORTED_VERSION", unavailable.message);
        if (rows.length > 1) throw new Error("STEAM_CLOUD_CONFLICT: Choose a branch before loading.");
        if (rows[0]?.deleted) return null;
        digest = rows[0]?.digest;
      }
      const raw = await steam.getCloudSave(slot, digest);
      const record = parseSteamSaveRecord(raw);
      if (!record) return null;
      return {
        source: "steam",
        steamDigest: digest,
        steamRead,
        record,
      };
    } catch (err) {
      if (err instanceof SaveMigrationError && err.code === "FUTURE_VERSION") throw err;
      console.warn("SaveProvider: Steam Cloud load error:", err);
      captureException(err);
      if (expectedDigest !== undefined || String(err).includes("STEAM_CLOUD_CONFLICT:")) throw err;
      return null;
    }
  }

  private async _loadSupabaseRecord(slot: number): Promise<RecordCandidate | null> {
    if (!SUPABASE_CONFIGURED || !this.userId) return null;
    if (await this.hasPendingDelete("supabase", slot)) return null;

    try {
      const { SupabaseCloudSaveProvider } = await import("@/lib/supabaseCloudSave");
      const supabaseProvider = new SupabaseCloudSaveProvider(this.userId);
      try {
        const record = await supabaseProvider.readCareer(slot);
        return record ? { source: "supabase", record } : null;
      } catch (error) {
        if (!(error instanceof SaveMigrationError) || error.code !== "CORRUPT_SAVE") throw error;
        const backup = await supabaseProvider.readFieldworkBackup(slot);
        if (!backup) throw error;
        return { source: "supabase", record: backup, recovery: {
          archiveId: `supabase-upgrade:${slot}:${backup.savedAt}`, slot,
          reason: "newest-corrupt", recoveredSavedAt: backup.savedAt,
          message: `The cloud save was damaged. Recovered the pre-upgrade career from season ${backup.season}, week ${backup.week}.`,
        } };
      }
    } catch (err) {
      if (err instanceof SaveMigrationError && err.code === "FUTURE_VERSION") throw err;
      console.warn("SaveProvider: Supabase load error:", err);
      captureException(err);
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // listSaves
  // -------------------------------------------------------------------------

  async listSaves(): Promise<SaveEntry[]> {
    const results = await Promise.allSettled([
      this._listFromLocal(),
      this._listFromSteam(),
      this._listFromSupabase(),
    ]);

    const entries: SaveEntry[] = [];
    for (const result of results) {
      if (result.status === "fulfilled") {
        entries.push(...result.value);
      }
      // Rejected promises are silently skipped — a backend being unavailable
      // should not prevent the others from returning their results.
    }

    // Sort newest-first.
    entries.sort((a, b) => b.savedAt - a.savedAt);
    return entries;
  }

  private async _listFromLocal(): Promise<SaveEntry[]> {
    await ensureMobileMirrorsRehydrated();
    const records = await listSaves();
    return records.map((r) => ({
      slotName: slotNumberToName(r.slot),
      slot: r.slot,
      source: "local" as const,
      name: r.name,
      scoutName: r.scoutName,
      season: r.season,
      week: r.week,
      specialization: r.specialization,
      reputation: r.reputation,
      savedAt: r.savedAt,
      recovery: r.recovery,
      unavailable: r.unavailable,
    }));
  }

  private async _listFromSteam(forComparison = false): Promise<SaveEntry[]> {
    if (!this.includeSteam) return [];
    const steam = getSteam();
    await steam.waitUntilReady?.();
    if (!steam.isAvailable()) return [];

    if (!steam.listCloudSaveMetadata) return [];
    const rows = await steam.listCloudSaveMetadata().catch((error: unknown) => {
      markCloudSyncFailed(error);
      throw error;
    });
    const entries = await Promise.all(rows.map(async row => {
      if (!forComparison) {
        if (row.deleted && !row.requiresReview) return null;
        const task = await getSaveSyncTask("steam", row.slot);
        if (task?.operation === "delete" && task.expectedSteamDigest === row.digest && !row.requiresReview) return null;
      }
      return { ...row, slotName: slotNumberToName(row.slot), source: "steam" as const };
    }));
    return entries.filter((row): row is NonNullable<typeof row> => row !== null);
  }

  private async _listFromSupabase(): Promise<SaveEntry[]> {
    if (!SUPABASE_CONFIGURED || !this.userId) return [];
    const { SupabaseCloudSaveProvider } = await import("@/lib/supabaseCloudSave");
    const supabaseProvider = new SupabaseCloudSaveProvider(this.userId);
    const metas = await supabaseProvider.listCloudSaves();
    const entries = await Promise.all(
      metas.map(async (m) => {
        if (await this.hasPendingDelete("supabase", m.slot)) return null;
        return {
          slotName: slotNumberToName(m.slot),
          slot: m.slot,
          source: "supabase" as const,
          name: m.name,
          scoutName: m.scoutName,
          season: m.season,
          week: m.week,
          specialization: m.specialization,
          reputation: m.reputation,
          savedAt: m.savedAt,
          ...(m.schemaVersion !== undefined && m.schemaVersion > CURRENT_SAVE_SCHEMA_VERSION
            ? { unavailable: { reason: "future-version" as const, message: "This cloud career requires a newer version of Talent Scout." } } : {}),
        };
      }),
    );
    return entries.filter(
      (entry): entry is NonNullable<(typeof entries)[number]> => entry !== null,
    );
  }

  // -------------------------------------------------------------------------
  // checkConflict
  // -------------------------------------------------------------------------

  async checkConflict(slotName: string): Promise<SaveConflict | null> {
    const slot = slotNameToNumber(slotName);

    const steamRead = await this.captureSteamRead(slot);
    const local = await this._loadLocalRecord(slot);
    const sources = await Promise.allSettled([this._listFromSteam(true), this._listFromSupabase()]);
    sourcesLoop: for (const [index, source] of sources.entries()) {
      if (source.status === "rejected") {
        if (String(source.reason).includes("STEAM_CLOUD_CONFLICT:")) throw source.reason;
        continue;
      }
      const rows = source.value.filter(row => row.slot === slot).sort((a, b) => (a.digest ?? "").localeCompare(b.digest ?? ""));
      const future = rows.find(row => row.unavailable?.reason === "future-version");
      if (future?.unavailable) throw new SaveMigrationError("FUTURE_VERSION", future.unavailable.message);
      const steam = index === 0;
      const pending = steam ? await getSaveSyncTask("steam", slot) : null;
      if (pending?.steamAccount && pending.steamAccount !== await this.steamAccount()) continue;
      if (!rows.length) {
        const account = steam ? await this.steamAccount() : undefined;
        if (!local || !account || pending?.operation !== "upload" || !pending.lastError?.includes("STEAM_CLOUD_CONFLICT:") ||
            pending.steamAccount && (!pending.expectedSteamDigest || pending.expectedSteamDigest === "empty")) continue;
        return { slotName, local: { timestamp: local.record.savedAt, storageRevision: local.record.storageRevision, preview: buildPreview(local.record) },
          cloud: { source: "steam", deleted: true, digest: "empty", timestamp: 0, preview: "This slot is empty on Steam" }, reviewedSteamHeads: ["empty"] };
      }
      let left: SaveConflict["local"];
      let right = rows[0];
      let leftHead: string | undefined;
      if (local) {
        left = { timestamp: local.record.savedAt, preview: buildPreview(local.record), storageRevision: local.record.storageRevision };
        for (const row of rows) {
          if (row.deleted || row.savedAt !== local.record.savedAt) continue;
          if (row.contentDigest && !await matchesCloudContent(local.record, row.contentDigest)) continue;
          if (rows.length === 1 && !row.requiresReview && !(steam && pending && !pending.steamAccount)) {
            if (steam && steamRead && row.digest && !pending) await this.rememberSteamRead(steamRead, row.digest);
            continue sourcesLoop;
          }
          leftHead = row.digest;
          right = rows.find(other => other !== row) ?? row;
          break;
        }
      } else if (pending?.operation === "delete") {
        if (rows.length === 1 && (right.digest === pending.expectedSteamDigest || right.deleted) && !right.requiresReview) continue;
        left = { deleted: true, timestamp: pending.deletedAt, deleteIntent: pending.mutationId,
          preview: pending.previousPreview ? `Delete · ${buildPreview(pending.previousPreview)}` : "Delete this save" };
      } else if (rows.length > 1) {
        const first = rows[0];
        leftHead = first.digest;
        left = { timestamp: first.savedAt, preview: first.deleted ? "Deleted on another device" : buildPreview(first),
          steamDigest: first.digest, deleted: first.deleted };
        right = rows[1];
      } else continue;
      return { slotName, local: left, cloud: { timestamp: right.savedAt, preview: right.deleted ? "Deleted on Steam" : buildPreview(right),
        source: right.source as "steam" | "supabase", digest: right.digest, deleted: right.deleted },
        ...(steam && right.digest ? { reviewedSteamHeads: [...new Set([right.digest, ...(leftHead ? [leftHead] : [])])].sort() } : {}) };
    }
    return null;
  }

  async resolveConflict(
    slotName: string,
    preferredSource: SaveSource,
    reviewed?: SaveConflict,
    assertCurrent?: () => void,
  ): Promise<ConflictResolutionResult> {
    const slot = slotNameToNumber(slotName);
    const conflict = await this.checkConflict(slotName);
    if (!conflict) {
      throw new Error("This save no longer has a conflict. Refresh the save list.");
    }
    if (reviewed && (reviewed.slotName !== slotName || reviewed.local.timestamp !== conflict.local.timestamp ||
      reviewed.local.storageRevision !== conflict.local.storageRevision ||
      reviewed.cloud.source !== conflict.cloud.source || reviewed.cloud.timestamp !== conflict.cloud.timestamp ||
      reviewed.cloud.digest !== conflict.cloud.digest)) {
      throw new Error("The conflict changed after the prompt opened. Review the updated copies.");
    }
    if (preferredSource !== "local" && preferredSource !== conflict.cloud.source) {
      throw new Error("The selected cloud copy is no longer part of this conflict.");
    }

    let [local, cloud] = await Promise.all([
      this._loadLocalRecord(slot),
      this._loadRecordFromSource(slot, conflict.cloud.source, conflict.cloud.digest),
    ]);
    if (!local || !cloud) {
      throw new Error("One side of the save conflict disappeared. Refresh before choosing.");
    }
    if (
      local.record.savedAt !== conflict.local.timestamp
      || local.record.storageRevision !== conflict.local.storageRevision
      || cloud.record.savedAt !== conflict.cloud.timestamp
    ) {
      throw new Error("This conflict changed while it was open. Review the updated copies.");
    }

    if (local.recovery) {
      // A conflict decision must never operate against corrupt head bytes.
      // Promote the verified generation first, then re-check the remote branch
      // before atomically archiving whichever valid branch the player rejects.
      const restored = await restoreSaveArchive(local.recovery.archiveId, assertCurrent);
      const refreshedCloud = await this._loadRecordFromSource(
        slot,
        conflict.cloud.source,
        conflict.cloud.digest,
      );
      if (
        !refreshedCloud
        || refreshedCloud.record.savedAt !== conflict.cloud.timestamp
      ) {
        throw new Error(
          "The cloud save changed while the verified local recovery was restored. Review the updated copies.",
        );
      }
      local = { source: "local", record: restored };
      cloud = refreshedCloud;
    }

    const selected = preferredSource === "local" ? local : cloud;
    const losing = preferredSource === "local" ? cloud : local;
    const steamAccount = conflict.cloud.source === "steam" ? await this.steamAccount() : undefined;
    if (conflict.cloud.source === "steam" && !steamAccount) throw new Error("Steam is unavailable. Try again after reconnecting.");
    const steam = steamAccount && conflict.reviewedSteamHeads
      ? { account: steamAccount, guard: `review:${conflict.reviewedSteamHeads.join(",")}` } : undefined;
    const commit = await commitConflictResolution({
      steam, conflictId: conflictIdFor(slot, local.record, cloud, conflict.cloud.digest),
      slot,
      expectedLocalTimestamp: local.record.savedAt,
      selectedSource: selected.source,
      losingSource: losing.source,
      selected: selected.record,
      losing: losing.record,
    }, assertCurrent);

    // Resolve only the branch the player reviewed. A second divergent remote
    // remains untouched and will receive its own conflict prompt.
    if (commit.sync) {
      if (!await this.processQueuedTask(commit.sync)) throw new Error("Your choice is safe locally. Check the cloud sync status.");
    } else if (!steam) {
      await this.mirrorRecord(commit.selected, true, [conflict.cloud.source]);
    }
    return Object.assign(
      candidateToLoadResult({ source: "local", record: commit.selected }, this.deferPlayerExperience),
      { archived: commit.archive },
    ) as ConflictResolutionResult;
  }

  async resolveBranchChoice(slotName: string, preferred: SaveSource, reviewed: SaveConflict, assertCurrent?: () => void): Promise<LoadResult | null> {
    const slot = slotNameToNumber(slotName);
    const latest = await this.checkConflict(slotName);
    const account = await this.steamAccount();
    if (!account || !latest?.reviewedSteamHeads?.length || JSON.stringify(latest) !== JSON.stringify(reviewed) ||
        latest.cloud.source !== "steam" || (preferred !== "local" && preferred !== "steam")) {
      throw new Error("The conflict changed after the prompt opened. Review both versions.");
    }
    const local = latest.local.deleted ? null : latest.local.steamDigest
      ? await this._loadSteamRecord(slot, latest.local.steamDigest) : await this._loadLocalRecord(slot);
    const cloud = latest.cloud.deleted ? null : await this._loadSteamRecord(slot, latest.cloud.digest);
    if ((!latest.cloud.deleted && !cloud) || (!latest.local.deleted && !local)) throw new Error("A reviewed career is unavailable.");
    const selected = preferred === "local" ? local : cloud;
    const losing = preferred === "local" ? cloud : local;
    const task = await commitSteamBranchChoice({ slot, account, guard: `review:${latest.reviewedSteamHeads.join(",")}`,
      expectedLocalRevision: latest.local.storageRevision, expectedDeleteIntent: latest.local.deleteIntent,
      selected: selected?.record ?? null, losing: losing?.record ?? null, losingSource: losing?.source === "local" ? "local" : "steam",
      selectedDeletedAt: preferred === "local" ? latest.local.timestamp : latest.cloud.timestamp }, assertCurrent);
    if (!await this.processQueuedTask(task)) throw new Error("Your choice is preserved locally. Review the Steam sync status.");
    if (!selected) return null;
    return candidateToLoadResult(selected, this.deferPlayerExperience);
  }

  async listRecoveryCopies(slotName?: string): Promise<SaveArchiveSummary[]> {
    return listSaveArchives(
      slotName === undefined ? undefined : slotNameToNumber(slotName),
    );
  }

  async restoreRecoveryCopy(archiveId: string, assertCurrent?: () => void): Promise<LoadResult> {
    const record = await restoreSaveArchive(archiveId, assertCurrent);
    // Restoring selects canonical history. Queue that exact record for each
    // configured remote so an older cloud branch cannot silently reappear.
    // The local restore remains successful while an offline mirror is retried.
    await this.mirrorRecord(record, false);
    return candidateToLoadResult({ source: "local", record }, this.deferPlayerExperience);
  }

  async getSyncStatus(): Promise<PersistentCloudSyncStatus> {
    const queue = (await listSaveSyncQueue()).filter(task => this.forCurrentAccount(task));
    const failed = queue.filter((task) => task.status === "failed");
    return {
      pendingCount: queue.length,
      failedCount: failed.length,
      lastError: failed.at(-1)?.lastError ?? null,
      oldestQueuedAt: queue[0]?.createdAt ?? null,
      conflictSlots: failed.filter(task => task.lastError?.includes("STEAM_CLOUD_CONFLICT")).map(task => task.slot),
    };
  }

  async retryPendingSync(): Promise<PersistentCloudSyncStatus> {
    if (this.includeSteam) {
      await getSteam().waitUntilReady?.();
    }
    const available = new Set(this.configuredSyncTargets());
    const queue = await listSaveSyncQueue();
    const retryable = queue.filter((task) => available.has(task.target) && this.forCurrentAccount(task));
    if (retryable.length > 0) markCloudSyncPending();
    for (const task of retryable) {
      const pending = await markSaveSyncTaskPending(task.id);
      if (pending) await this.processQueuedTask(pending);
    }
    return this.getSyncStatus();
  }

  // -------------------------------------------------------------------------
  // delete
  // -------------------------------------------------------------------------

  async delete(slotName: string): Promise<void> {
    const slot = slotNameToNumber(slotName);
    await deleteMobileMirroredSave(slot);
    const configured = new Set(this.configuredSyncTargets());
    const tombstones = await deleteSaveAndEnqueueRemoteDeletes(
      slot,
      [...configured],
      configured.has("steam") ? await this.steamAccount() : undefined,
      this.userId ?? undefined,
    );
    const retryable = tombstones.filter((task) => configured.has(task.target));
    if (retryable.length === 0) return;

    markCloudSyncPending();
    // Local deletion is already committed. Remote failures deliberately do
    // not reject this operation: their tombstones stay visible in sync status,
    // suppress stale cloud reads, and can be retried after reconnecting.
    await Promise.all(retryable.map((task) => this.processQueuedTask(task)));
  }
}

// ---------------------------------------------------------------------------
// Cloud sync status tracking
// ---------------------------------------------------------------------------

interface CloudSyncStatus {
  lastSync: Date | null;
  pending: boolean;
  lastError: string | null;
}

let _cloudSyncStatus: CloudSyncStatus = {
  lastSync: null,
  pending: false,
  lastError: null,
};

export function getLastCloudSyncStatus(): CloudSyncStatus {
  return { ..._cloudSyncStatus };
}

function markCloudSyncPending(): void {
  _cloudSyncStatus = { ..._cloudSyncStatus, pending: true, lastError: null };
}

function markCloudSyncComplete(): void {
  _cloudSyncStatus = { lastSync: new Date(), pending: false, lastError: null };
}

function markCloudSyncFailed(error?: unknown): void {
  const message = error instanceof Error ? error.message : error ? String(error) : "Cloud sync failed";
  _cloudSyncStatus = { ..._cloudSyncStatus, pending: false, lastError: message };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a SaveProvider instance configured for the current environment.
 *
 * The returned provider automatically discovers which backends are available
 * (IndexedDB always, Steam when in Electron, Supabase when userId is given)
 * and routes reads/writes accordingly.
 *
 * Call this once per session (e.g. in the auth store after sign-in) and
 * share the instance across the application.
 *
 * @example
 *   const provider = createSaveProvider({ userId: authStore.userId });
 *   await provider.save("autosave", JSON.stringify(gameState));
 */
export function createSaveProvider(options: SaveProviderOptions = {}): SaveProvider {
  return new SaveProviderImpl(options);
}
