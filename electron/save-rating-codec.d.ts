export const CURRENT_SAVE_SCHEMA_VERSION: 6;
export function supportsSaveSchema(version: unknown): boolean;
export function packRatingState(state: unknown): unknown;
export function unpackRatingState(state: unknown): unknown;
export function packSaveRecord(record: unknown): unknown;
export function packSaveFileText(text: string): string;
