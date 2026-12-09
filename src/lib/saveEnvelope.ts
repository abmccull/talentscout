/**
 * Versioned persistence envelope shared by IndexedDB and Steam Cloud records.
 *
 * Schema versions describe the serialized save shape. Rules versions describe
 * simulation semantics and are deliberately independent so balance changes do
 * not force a storage migration.
 */

import { RUN_RULES_VERSION } from "@/engine/run";
import { CURRENT_SAVE_SCHEMA_VERSION, supportsSaveSchema, packSaveRecord, saveStateSchemaVersion } from "../../electron/save-rating-codec";
import {
  migratePlayerExperience,
  readPlayerExperience,
  type PlayerExperienceRecord,
} from "@/lib/playerExperience";

export { CURRENT_SAVE_SCHEMA_VERSION, supportsSaveSchema };
export const CURRENT_RULES_VERSION = RUN_RULES_VERSION;
export const CURRENT_BUILD_VERSION =
  process.env.NEXT_PUBLIC_BUILD_VERSION ?? "development";

export type SaveMigrationErrorCode =
  | "CORRUPT_SAVE"
  | "INVALID_VERSION"
  | "FUTURE_VERSION"
  | "UNSUPPORTED_VERSION";

export class SaveMigrationError extends Error {
  constructor(
    public readonly code: SaveMigrationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SaveMigrationError";
  }
}

export interface SaveEnvelope<TState = unknown> {
  schemaVersion: number;
  rulesVersion: string;
  buildVersion: string;
  savedAt: number;
  /** Profile progress uses its own version inside the career save. */
  playerExperience?: PlayerExperienceRecord;
  state: TState;
}

type MutableEnvelope = Record<string, unknown> & SaveEnvelope<unknown>;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertEnvelopeShape(raw: Record<string, unknown>): asserts raw is MutableEnvelope {
  if (!("state" in raw) || !isRecord(raw.state)) {
    throw new SaveMigrationError(
      "CORRUPT_SAVE",
      "Invalid save data: missing object state payload",
    );
  }

  if (
    typeof raw.savedAt !== "number" ||
    !Number.isFinite(raw.savedAt) ||
    raw.savedAt < 0
  ) {
    throw new SaveMigrationError(
      "CORRUPT_SAVE",
      "Invalid save data: savedAt must be a non-negative timestamp",
    );
  }

  if (typeof raw.rulesVersion !== "string" || raw.rulesVersion.length === 0) {
    throw new SaveMigrationError(
      "CORRUPT_SAVE",
      "Invalid save data: missing rulesVersion",
    );
  }

  if (typeof raw.buildVersion !== "string" || raw.buildVersion.length === 0) {
    throw new SaveMigrationError(
      "CORRUPT_SAVE",
      "Invalid save data: missing buildVersion",
    );
  }
}

export function assertSaveSchemaVersion(version: unknown): void {
  const suppliedVersion = version === undefined ? 0 : version;
  if (
    typeof suppliedVersion !== "number" ||
    !Number.isInteger(suppliedVersion) ||
    suppliedVersion < 0
  ) {
    throw new SaveMigrationError(
      "INVALID_VERSION",
      "Invalid save data: schemaVersion must be a non-negative integer",
    );
  }

  if (suppliedVersion > CURRENT_SAVE_SCHEMA_VERSION) {
    throw new SaveMigrationError(
      "FUTURE_VERSION",
      `Save schema ${suppliedVersion} is newer than supported schema ${CURRENT_SAVE_SCHEMA_VERSION}`,
    );
  }

  if (!supportsSaveSchema(suppliedVersion)) {
    throw new SaveMigrationError(
      "UNSUPPORTED_VERSION",
      `Save schema ${suppliedVersion} is from an earlier development build. Open it with its original build.`,
    );
  }
}

/** Validate a persisted envelope before accessing its payload. */
export function migrateSaveEnvelope(raw: unknown): SaveEnvelope<unknown> & Record<string, unknown> {
  if (!isRecord(raw)) {
    throw new SaveMigrationError(
      "CORRUPT_SAVE",
      "Invalid save data: expected an object envelope",
    );
  }

  assertSaveSchemaVersion(raw.schemaVersion);
  assertEnvelopeShape(raw);
  // Do not change the source envelope or regenerate evidence on load. v6 adds optional
  // visit records. Old citations, paid bookings, clip versions and progress carry through.
  assertSaveStateSchema(raw.schemaVersion, raw.state);
  return { ...raw, schemaVersion: Math.max(6, raw.schemaVersion), playerExperience: migratePlayerExperience(raw.playerExperience) };
}

/** Validate again after table decoding, when archived rating rows become visible. */
export function assertSaveStateSchema(schemaVersion: number, state: unknown): void {
  const required = saveStateSchemaVersion(state);
  if (required >= 7 && schemaVersion < required) {
    throw new SaveMigrationError("CORRUPT_SAVE", `Extended career data requires a version ${required} envelope.`);
  }
}

export function createSaveEnvelope<TState>(
  state: TState,
  savedAt = Date.now(),
  playerExperience = readPlayerExperience(),
): SaveEnvelope<TState> {
  return {
    schemaVersion: saveStateSchemaVersion(state),
    rulesVersion: CURRENT_RULES_VERSION,
    buildVersion: CURRENT_BUILD_VERSION,
    savedAt,
    playerExperience: migratePlayerExperience(playerExperience),
    state,
  };
}

/** Read profile progress only after the enclosing save version is accepted. */
export function extractSavePlayerExperience(raw: unknown): PlayerExperienceRecord {
  return migratePlayerExperience(migrateSaveEnvelope(raw).playerExperience);
}

export function extractSaveStatePayload(raw: unknown): unknown {
  return migrateSaveEnvelope(raw).state;
}

/** Produce portable career JSON before enforcing file or IPC byte limits. */
export function serializeSaveEnvelope(record: SaveEnvelope<unknown>): string {
  return JSON.stringify(packSaveRecord(record));
}
