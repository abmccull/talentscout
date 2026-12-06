/**
 * Cloud save abstraction layer.
 *
 * Defines the provider interface that all save backends must implement.
 * Local save journaling is owned by saveProvider/db. Remote implementations
 * use this smaller contract only for authenticated mirror operations.
 */

import type { GameState } from "@/engine/core/types";

// ---------------------------------------------------------------------------
// Value types
// ---------------------------------------------------------------------------

/**
 * Metadata for a single save slot as stored in the cloud.
 * Mirrors the shape of SaveRecord (minus the full state blob) so the UI
 * can render a save list without downloading the full payload.
 */
export interface CloudSaveSlot {
  slot: number;
  name: string;
  scoutName: string;
  season: number;
  week: number;
  specialization: string;
  reputation: number;
  savedAt: number; // Unix ms timestamp
  schemaVersion?: number;
}

/**
 * Result of a conflict check between a local and cloud save for the same slot.
 * When hasConflict is true, both timestamps are present so the UI can offer
 * the player a choice of which version to keep.
 */
export interface ConflictResult {
  hasConflict: boolean;
  /** Unix ms timestamp of the cloud version (present when hasConflict is true). */
  cloudTimestamp?: number;
  /** Unix ms timestamp of the local version (present when hasConflict is true). */
  localTimestamp?: number;
}

// ---------------------------------------------------------------------------
// Provider interface
// ---------------------------------------------------------------------------

/**
 * CloudSaveProvider defines the contract every save backend must fulfil.
 *
 * Active implementation:
 *  - SupabaseCloudSaveProvider — authenticated remote mirror used by saveProvider.
 *
 * Offline/local saves do not pretend to be a cloud provider; saveProvider and
 * db own their journal, backup generations, and recovery behavior directly.
 */
export interface CloudSaveProvider {
  /** Returns true when the user has an active cloud session. */
  isAuthenticated(): boolean;

  /**
   * Persist a game state to the given slot number.
   * Implementations should update an internal "savedAt" timestamp as part of
   * the write so subsequent conflict checks reflect the latest upload time.
   */
  uploadSave(
    slot: number,
    state: GameState,
    name?: string,
    /**
     * Canonical timestamp from the local journal. Remote mirrors must keep
     * this value or a successful upload immediately looks like a divergent
     * save on the next conflict check.
     */
    savedAt?: number,
  ): Promise<void>;

  /**
   * Retrieve a previously uploaded save from the given slot.
   * Returns null when the slot is empty or cannot be found.
   */
  downloadSave(slot: number): Promise<GameState | null>;

  /**
   * Return lightweight metadata for all occupied save slots, sorted by
   * savedAt descending (most recent first).
   */
  listCloudSaves(): Promise<CloudSaveSlot[]>;

  /** Permanently remove a cloud save for the given slot. */
  deleteCloudSave(slot: number): Promise<void>;

  /**
   * Compare a local save's timestamp against the cloud version for the same
   * slot and report whether a conflict exists.
   *
   * A conflict means the cloud version was saved more recently than the local
   * version (i.e. another device wrote to the same slot), and the player
   * should be prompted to choose which version to keep.
   */
  checkConflict(slot: number, localTimestamp: number): Promise<ConflictResult>;
}
