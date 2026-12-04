import type { ReputationJournal } from "../core/types/career";

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const score = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
const positive = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();

export function validReputationJournal(value: unknown): value is ReputationJournal {
  if (!object(value) || !score(value.balance) || !Array.isArray(value.entries) || value.entries.length > 160
    || !Array.isArray(value.seasons) || !value.seasons.length || typeof value.sequence !== "number"
    || !Number.isSafeInteger(value.sequence) || value.sequence < value.entries.length) return false;

  const ids = new Set<string>();
  let previous: number | undefined;
  for (const entry of value.entries) {
    if (!object(entry) || !text(entry.id) || ids.has(entry.id) || !text(entry.label)
      || !positive(entry.season) || !positive(entry.week) || !score(entry.before) || !score(entry.after)
      || typeof entry.delta !== "number" || !Number.isFinite(entry.delta)
      || Math.abs(entry.after - entry.before - entry.delta) > 0.000001
      || (previous !== undefined && previous !== entry.before)
      || (entry.playerId !== undefined && !text(entry.playerId))
      || (entry.clubId !== undefined && !text(entry.clubId))) return false;
    ids.add(entry.id);
    previous = entry.after;
  }
  let season = 0;
  for (const row of value.seasons) {
    if (!object(row) || !positive(row.season) || row.season <= season
      || (row.opening !== undefined && !score(row.opening))
      || (row.closing !== undefined && !score(row.closing))) return false;
    season = row.season;
  }
  return previous === undefined || previous === value.balance;
}
