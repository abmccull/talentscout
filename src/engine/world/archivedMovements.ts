import type { PlayerMovementType } from "@/engine/core/types";
import type { PlayerMovementArchiveSummary } from "./worldHistoryTypes";

// Version 1 stores the event sequence in place of its reproducible ledger ID.
// Null slots denote omitted optional fields. A zero fee is a recorded fact.
type MovementTupleV1 = [
  version: 1, sequence: number, playerId: string, type: PlayerMovementType, week: number,
  fromClubId?: string | null, toClubId?: string | null, contractClubId?: string | null, fee?: number,
];
export type StoredMovementSummary = PlayerMovementArchiveSummary | MovementTupleV1;

const fields = new Set(["id", "playerId", "type", "week", "fromClubId", "toClubId", "contractClubId", "fee"]);
const clubFields = ["fromClubId", "toClubId", "contractClubId"] as const;
const movementTypes = new Set<PlayerMovementType>([
  "youthSigning", "permanentTransfer", "loanStart", "loanReturn", "loanRecall", "loanBuyOption",
  "release", "freeAgentSigning", "contractRenewal", "retirement", "footballExit",
]);

function validClub(value: unknown): boolean {
  return typeof value === "string" && value.length > 0;
}

/** Expand one retained fact, without consulting a live player, club, or movement ledger. */
export function readArchivedMovement(season: number, row: StoredMovementSummary): PlayerMovementArchiveSummary | undefined {
  if (!row || typeof row !== "object") return undefined;
  if (!Array.isArray(row)) {
    return typeof row.id === "string" && row.id.length > 0 && typeof row.playerId === "string" && row.playerId.length > 0
      && typeof row.type === "string" && row.type.length > 0 && Number.isSafeInteger(row.week) && row.week > 0
      && (row.fee === undefined || Number.isFinite(row.fee))
      && clubFields.every(key => row[key] === undefined || validClub(row[key]))
      ? row : undefined;
  }
  const [version, sequence, playerId, type, week, fromClubId, toClubId, contractClubId, fee] = row;
  if (version !== 1 || row.length < 5 || row.length > 9 || !Number.isSafeInteger(sequence) || sequence < 0
    || typeof playerId !== "string" || !playerId || !movementTypes.has(type) || !Number.isSafeInteger(week) || week < 1
    || [fromClubId, toClubId, contractClubId].some(value => value != null && !validClub(value))
    || (row.length === 9 && !Number.isFinite(fee))) return undefined;
  return {
    id: `move_${season}_${week}_${sequence}_${playerId}_${type}`, playerId, type, week,
    ...(fromClubId != null ? { fromClubId } : {}),
    ...(toClubId != null ? { toClubId } : {}),
    ...(contractClubId != null ? { contractClubId } : {}),
    ...(fee !== undefined ? { fee } : {}),
  };
}

/** Only replace records for which every field and the exact original ID can be recovered. */
export function packArchivedMovement(season: number, row: StoredMovementSummary): StoredMovementSummary {
  if (Array.isArray(row) || !readArchivedMovement(season, row)) return row;
  if (!movementTypes.has(row.type) || Object.keys(row).some(key => !fields.has(key))
    || clubFields.some(key => key in row && row[key] === undefined)
    || ("fee" in row && row.fee === undefined)) return row;
  const prefix = `move_${season}_${row.week}_`;
  if (!row.id.startsWith(prefix)) return row;
  const sequence = Number(row.id.slice(prefix.length, row.id.indexOf("_", prefix.length)));
  if (!Number.isSafeInteger(sequence) || sequence < 0
    || row.id !== `${prefix}${sequence}_${row.playerId}_${row.type}`) return row;
  const packed: MovementTupleV1 = [1, sequence, row.playerId, row.type, row.week];
  if (row.fromClubId || row.toClubId || row.contractClubId || row.fee !== undefined) packed.push(row.fromClubId ?? null);
  if (row.toClubId || row.contractClubId || row.fee !== undefined) packed.push(row.toClubId ?? null);
  if (row.contractClubId || row.fee !== undefined) packed.push(row.contractClubId ?? null);
  if (row.fee !== undefined) packed.push(row.fee);
  return packed;
}

export function* readArchivedMovements(archive: { season: number; playerMovementSummaries?: StoredMovementSummary[] }) {
  for (const row of archive.playerMovementSummaries ?? []) {
    const summary = readArchivedMovement(archive.season, row);
    if (summary) yield summary;
  }
}
