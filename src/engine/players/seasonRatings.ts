import type { PackedSeasonRatingRecord, Player, SeasonRatingRecord, StoredSeasonRatingRecord } from "../core/types/player";

const fields = new Set(["season", "avgRating", "appearances", "goals", "assists", "cleanSheets", "minutesPlayed"]);

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isPackedSeasonRating(row: unknown): row is PackedSeasonRatingRecord {
  return Array.isArray(row) && (row.length === 7 || row.length === 8) && row[0] === 1
    && isCount(row[1]) && row[1] > 0 && Number.isFinite(row[2])
    && isCount(row[3]) && isCount(row[4]) && isCount(row[5]) && isCount(row[6])
    && (row.length === 7 || isCount(row[7]));
}

export function readSeasonRating(row: StoredSeasonRatingRecord | undefined): SeasonRatingRecord | undefined {
  if (!Array.isArray(row)) return row;
  if (!isPackedSeasonRating(row)) return undefined;
  const [, season, avgRating, appearances, goals, assists, cleanSheets, minutesPlayed] = row;
  return { season, avgRating, appearances, goals, assists, cleanSheets,
    ...(minutesPlayed !== undefined && { minutesPlayed }) };
}

export function readSeasonRatings(player?: Pick<Player, "seasonRatings">): SeasonRatingRecord[] {
  const records: SeasonRatingRecord[] = [];
  for (const row of player?.seasonRatings ?? []) {
    const rating = readSeasonRating(row);
    if (rating) records.push(rating);
  }
  return records;
}

export function seasonRatingYear(row: StoredSeasonRatingRecord): number | undefined {
  return Array.isArray(row) ? (row[0] === 1 ? row[1] : undefined) : row?.season;
}

export function packSeasonRating(row: StoredSeasonRatingRecord): StoredSeasonRatingRecord {
  if (!row || Array.isArray(row) || Object.keys(row).some(key => !fields.has(key))) return row;
  const { season, avgRating, appearances, goals, assists, cleanSheets, minutesPlayed } = row;
  if (minutesPlayed === undefined && Object.hasOwn(row, "minutesPlayed")) return row;
  const packed: PackedSeasonRatingRecord = [1, season, avgRating, appearances, goals, assists, cleanSheets];
  if (minutesPlayed !== undefined) packed.push(minutesPlayed);
  return isPackedSeasonRating(packed) ? packed : row;
}

/** Rewrite complete legacy rows while leaving partial/custom evidence intact. */
export function compactSeasonRatings(rows: StoredSeasonRatingRecord[] | undefined): StoredSeasonRatingRecord[] | undefined {
  if (!Array.isArray(rows)) return rows;
  let result = rows;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const compacted = packSeasonRating(row);
    if (compacted === row) continue;
    if (result === rows) result = rows.slice();
    result[index] = compacted;
  }
  return result;
}
