/**
 * SupabaseCloudSaveProvider — a CloudSaveProvider backed by Supabase PostgreSQL.
 *
 * Implements the CloudSaveProvider interface so it can be used as a drop-in
 * replacement for LocalCloudSaveProvider wherever a cloud-authenticated
 * provider is required.
 *
 * Database table: `save_slots`
 *   id          uuid PRIMARY KEY DEFAULT gen_random_uuid()
 *   user_id     uuid NOT NULL
 *   slot        int  NOT NULL
 *   name        text NOT NULL
 *   scout_name  text NOT NULL
 *   season      int  NOT NULL
 *   week        int  NOT NULL
 *   specialization text NOT NULL
 *   reputation  numeric NOT NULL
 *   saved_at    bigint NOT NULL   -- Unix ms timestamp
 *   state       jsonb NOT NULL
 *   UNIQUE (user_id, slot)
 *
 * Row-Level Security on the table should enforce that users can only read and
 * write rows where user_id = auth.uid().
 */

import { supabase } from "./supabase";
import { packRatingState, ratingStateSchemaVersion } from "../../electron/save-rating-codec";
import type { GameState } from "@/engine/core/types";
import { migrateSaveRecord, type SaveRecord } from "./localSaveCodec";
import {
  createSaveEnvelope,
  assertSaveSchemaVersion,
  CURRENT_SAVE_SCHEMA_VERSION,
  SaveMigrationError,
} from "./saveEnvelope";
import { mergePersistedPlayerExperience } from "./playerExperience";
import type {
  CloudSaveProvider,
  CloudSaveSlot,
  ConflictResult,
} from "./cloudSave";

// ---------------------------------------------------------------------------
// Row shape returned by Supabase for metadata-only queries
// ---------------------------------------------------------------------------

interface SaveSlotMetaRow {
  slot: number;
  name: string;
  scout_name: string;
  season: number;
  week: number;
  specialization: string;
  reputation: number | string; // numeric comes back as string in some drivers
  saved_at: number | string;   // bigint comes back as string
  save_schema?: string | number | null;
}

interface SaveSlotStateRow extends SaveSlotMetaRow {
  state: Record<string, unknown>;
}

interface SaveSlotTimestampRow {
  saved_at: number | string;
}

// ---------------------------------------------------------------------------
// Provider implementation
// ---------------------------------------------------------------------------

export class SupabaseCloudSaveProvider implements CloudSaveProvider {
  private readonly expectedUserId: string | null;

  constructor(userId?: string | null) {
    this.expectedUserId = userId ?? null;
  }

  private async requireAuthenticatedUserId(): Promise<string> {
    if (!supabase) throw new Error("Cloud features are not configured");

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      throw new Error("Cloud save failed: not authenticated");
    }

    if (this.expectedUserId && user.id !== this.expectedUserId) {
      throw new Error("Cloud save session changed. Please retry.");
    }

    return user.id;
  }

  /**
   * Always returns true — this class is only instantiated when the user has
   * an active Supabase session.  Callers should not construct this provider
   * without first verifying authentication.
   */
  isAuthenticated(): boolean {
    return true;
  }

  /**
   * Upload (upsert) a game state into the given save slot.
   *
   * Uses Supabase's upsert with `onConflict: "user_id,slot"` so that saving
   * to an occupied slot replaces the existing record rather than inserting a
   * duplicate.  `saved_at` is set to Date.now() on every write so conflict
   * detection downstream always reflects the most recent upload time.
   */
  async uploadSave(
    slot: number,
    state: GameState,
    name?: string,
    savedAt = Date.now(),
    playerExperience?: SaveRecord["playerExperience"],
    sourceSchemaVersion = 6,
  ): Promise<void> {
    if (!supabase) throw new Error("Cloud features are not configured");
    const userId = await this.requireAuthenticatedUserId();
    assertSaveSchemaVersion(sourceSchemaVersion);
    const packed = packRatingState(state);
    const envelope = createSaveEnvelope(state, savedAt, playerExperience);
    const wire = { ...envelope, state: packed,
      schemaVersion: Math.max(sourceSchemaVersion, envelope.schemaVersion, ratingStateSchemaVersion(packed)) };
    const { data, error } = await supabase.from("save_slots").upsert(
      {
        user_id: userId,
        slot,
        name: name ?? (slot === 0 ? "Autosave" : `Save ${slot}`),
        scout_name: `${state.scout.firstName} ${state.scout.lastName}`,
        season: state.currentSeason,
        week: state.currentWeek,
        specialization: state.scout.primarySpecialization,
        reputation: state.scout.reputation,
        saved_at: savedAt,
        // The trigger owns this column. Requesting it also keeps a pre-migration backend
        // from replacing a v5 slot before recoverable upgrades are available there.
        fieldwork_previous: null,
        ...(wire.schemaVersion >= 7 ? { large_save_previous: null } : {}),
        ...(wire.schemaVersion >= 8 ? { archive_save_previous: null } : {}),
        ...(wire.schemaVersion >= 9 ? { world_history_save_previous: null } : {}),
        ...(wire.schemaVersion >= 10 ? { loan_report_save_previous: null } : {}),
        state: wire as unknown as Record<string, unknown>,
      },
      { onConflict: "user_id,slot" },
    ).select("saved_at").single<SaveSlotTimestampRow>();

    if (error) throw new Error(`Cloud save failed: ${error.message}`);
    if (!data || Number(data.saved_at) !== savedAt) throw new Error("The cloud save acknowledgement did not match the queued revision.");
  }

  /**
   * Download a previously saved game state from the given slot.
   * Returns null when the slot is empty or does not exist for this user.
   */
  async downloadSave(slot: number): Promise<GameState | null> {
    const record = await this.readCareer(slot);
    if (!record) return null;
    mergePersistedPlayerExperience(record.playerExperience);
    return record.state;
  }

  /** Read metadata, profile and state from one revision on the authenticated account. */
  async readCareer(slot: number): Promise<SaveRecord | null> {
    if (!supabase) return null;
    const userId = await this.requireAuthenticatedUserId();
    const { data, error } = await supabase.from("save_slots")
      .select("slot, name, scout_name, season, week, specialization, reputation, saved_at, state")
      .eq("user_id", userId).eq("slot", slot).maybeSingle<SaveSlotStateRow>();
    if (error) throw new Error(`Cloud load failed: ${error.message}`);
    if (!data) return null;
    const record = migrateSaveRecord({ ...data.state, slot, name: data.name, season: data.season, week: data.week,
      specialization: data.specialization, scoutName: data.scout_name, reputation: Number(data.reputation) });
    if (record.savedAt !== Number(data.saved_at) || data.slot !== slot) {
      throw new SaveMigrationError("CORRUPT_SAVE", "The cloud record and its slot revision disagree.");
    }
    return record;
  }

  /** Read the transactionally retained source only when a supported cloud head cannot be decoded. */
  async readFieldworkBackup(slot: number): Promise<SaveRecord | null> {
    if (!supabase) return null;
    const userId = await this.requireAuthenticatedUserId();
    type Backup = {
      fieldwork_previous: Record<string, unknown> | null;
      large_save_previous?: Record<string, unknown> | null;
      archive_save_previous?: Record<string, unknown> | null;
      world_history_save_previous?: Record<string, unknown> | null;
      loan_report_save_previous?: Record<string, unknown> | null;
    };
    const selectBackups = (fields: string) => supabase!.from("save_slots").select(fields)
      .eq("user_id", userId).eq("slot", slot).maybeSingle<Backup>();
    const sources = ["loan_report_save_previous", "world_history_save_previous", "archive_save_previous", "large_save_previous", "fieldwork_previous"] as const;
    let { data, error } = await selectBackups(sources.join(","));
    for (let index = 1; index < sources.length && (error?.code === "42703" || error?.code === "PGRST204"); index++) {
      ({ data, error } = await selectBackups(sources.slice(index).join(",")));
    }
    if (error) throw new Error(`Cloud recovery failed: ${error.message}`);
    let damaged: SaveMigrationError | undefined;
    for (const source of sources) {
      const row = data?.[source];
      if (!row) continue;
      try {
        if (row.user_id !== userId || row.slot !== slot || !row.state || typeof row.state !== "object") {
          throw new SaveMigrationError("CORRUPT_SAVE", "The cloud backup does not match this career slot.");
        }
        const record = migrateSaveRecord({ ...row.state, slot, name: row.name, season: row.season, week: row.week,
          specialization: row.specialization, scoutName: row.scout_name, reputation: Number(row.reputation) });
        if (record.savedAt !== Number(row.saved_at)) {
          throw new SaveMigrationError("CORRUPT_SAVE", "The cloud backup timestamp does not match its revision.");
        }
        return record;
      } catch (error) {
        if (!(error instanceof SaveMigrationError) || error.code === "FUTURE_VERSION") throw error;
        damaged ??= error;
      }
    }
    if (damaged) throw damaged;
    return null;
  }

  /**
   * Return lightweight metadata for all occupied save slots belonging to this
   * user, ordered by most recently saved first.
   */
  async listCloudSaves(): Promise<CloudSaveSlot[]> {
    if (!supabase) return [];
    const userId = await this.requireAuthenticatedUserId();
    const { data, error } = await supabase
      .from("save_slots")
      .select("slot, name, scout_name, season, week, specialization, reputation, saved_at, save_schema:state->>schemaVersion")
      .eq("user_id", userId)
      .order("saved_at", { ascending: false });

    if (error) throw new Error(`List saves failed: ${error.message}`);

    return (data ?? []).map((row: SaveSlotMetaRow) => ({
      slot: row.slot,
      name: row.name,
      scoutName: row.scout_name,
      season: row.season,
      week: row.week,
      specialization: row.specialization,
      reputation: Number(row.reputation),
      savedAt: Number(row.saved_at),
      schemaVersion: row.save_schema == null ? undefined : Number(row.save_schema),
    }));
  }

  /**
   * Permanently delete the cloud save in the given slot for this user.
   * No-ops silently when the slot does not exist (RLS will filter the delete
   * to only affect rows owned by this user).
   */
  async deleteCloudSave(slot: number, deletedAt = Date.now()): Promise<void> {
    if (!supabase) return;
    const userId = await this.requireAuthenticatedUserId();
    const { error } = await supabase.rpc("delete_checked_career", {
      expected_owner: userId, requested_slot: slot, deleted_at: deletedAt, supported_schema: CURRENT_SAVE_SCHEMA_VERSION,
    });

    if (error) throw new Error(`Delete save failed: ${error.message}`);
  }

  /**
   * Compare a local save's timestamp against the cloud version for the same
   * slot.  A conflict exists when the cloud version is newer than the local
   * version, meaning another device has written to this slot more recently.
   *
   * Returns `{ hasConflict: false }` when the slot has no cloud save yet or
   * the timestamps are close enough to be treated as the same save.
   */
  async checkConflict(
    slot: number,
    localTimestamp: number,
  ): Promise<ConflictResult> {
    if (!supabase) return { hasConflict: false };
    const userId = await this.requireAuthenticatedUserId();
    const { data, error } = await supabase
      .from("save_slots")
      .select("saved_at")
      .eq("user_id", userId)
      .eq("slot", slot)
      .maybeSingle<SaveSlotTimestampRow>();

    if (error || !data) return { hasConflict: false };

    const cloudTimestamp = Number(data.saved_at);
    const timestampDelta = Math.abs(cloudTimestamp - localTimestamp);

    if (timestampDelta > 0) {
      return { hasConflict: true, cloudTimestamp, localTimestamp };
    }

    return { hasConflict: false };
  }
}
