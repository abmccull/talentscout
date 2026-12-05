export const CURRENT_SAVE_SCHEMA_VERSION: 7;
export function supportsSaveSchema(version: unknown): boolean;
export function packRatingState(state: unknown): unknown;
export function packLegacyRatings(state: unknown): unknown;
export function serializeRatingState(state: unknown): { text: string; schemaVersion: 6 | 7 };
export function ratingStateSchemaVersion(packedState: unknown): 6 | 7;
export function unpackRatingState(state: unknown): unknown;
export function packSaveRecord(record: unknown): unknown;
export function packSaveFileText(text: string): string;
