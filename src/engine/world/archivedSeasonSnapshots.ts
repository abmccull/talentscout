import { ALL_POSITIONS } from "@/engine/core/types/player";
import type { PlayerSeasonHistory, PlayerSeasonPerformance } from "./worldHistoryTypes";
import type {
  ArchivedDoctrineValues,
  ClubLeagueMovement,
  ClubSeasonHistory,
  ClubSeasonStanding,
  WorldHistoryState,
} from "./worldHistory";

const clubFields = [
  "clubId", "leagueId", "standing", "leagueMovement", "nextLeagueId",
  "reputation", "budget", "scoutingPhilosophy", "profileIndex", "doctrineValues",
] as const;
const optionalClubFields = new Set(["standing", "leagueMovement", "nextLeagueId", "profileIndex", "doctrineValues"]);
const standingFields = [
  "position", "tableSize", "played", "won", "drawn", "lost", "goalsFor", "goalsAgainst", "goalDifference", "points",
] as const;
const playerFields = [
  "playerId", "firstName", "lastName", "nationality", "age", "position", "currentAbility", "marketValue",
  "registeredClubId", "contractClubId", "loanParentClubId", "status", "movementEventIds", "performance",
] as const;
const optionalPlayerFields = new Set([
  "firstName", "lastName", "nationality", "registeredClubId", "contractClubId", "loanParentClubId", "performance",
]);
const performanceFields = [
  "appearances", "starts", "minutesPlayed", "appearancesWithoutMinutes", "averageRating", "goals", "assists", "cleanSheets",
] as const;
const optionalPerformanceFields = new Set(["minutesPlayed"]);
const movementKinds = new Set(["promoted", "relegated", "stayed"]);
const scoutingPhilosophies = new Set(["academyFirst", "winNow", "marketSmart", "globalRecruiter"]);
const positions = new Set<string>(ALL_POSITIONS);
const careerStatuses = new Set(["contracted", "onLoan", "freeAgent", "retired", "exitedFootball"]);

type PackedStanding = [
  position: number, tableSize: number, played: number, won: number, drawn: number, lost: number,
  goalsFor: number, goalsAgainst: number, goalDifference: number, points: number,
];
type PackedPerformance = [
  appearances: number, starts: number, minutesPlayed: number | null, appearancesWithoutMinutes: number,
  averageRating: number, goals: number, assists: number, cleanSheets: number,
];
type PackedClubSeason = [
  version: 1, clubId: string, leagueId: string, standing: PackedStanding | null, leagueMovement: ClubLeagueMovement | null,
  nextLeagueId: string | null, reputation: number, budget: number, scoutingPhilosophy: ClubSeasonHistory["scoutingPhilosophy"],
  profileIndex: number | null, doctrineValues: ArchivedDoctrineValues | null,
];
type PackedPlayerSeason = [
  version: 1, playerId: string, firstName: string | null, lastName: string | null, nationality: string | null,
  age: number, position: PlayerSeasonHistory["position"], currentAbility: number, marketValue: number,
  registeredClubId: string | null, contractClubId: string | null, loanParentClubId: string | null,
  status: PlayerSeasonHistory["status"], movementEventIds: string[], performance: PackedPerformance | null,
];

export type StoredClubSeasonHistory = ClubSeasonHistory | PackedClubSeason;
export type StoredPlayerSeasonHistory = PlayerSeasonHistory | PackedPlayerSeason;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isOptionalString = (value: unknown) => value === null || typeof value === "string";
const isOptionalId = (value: unknown) => value === null || isId(value);

function hasKnownFields(record: object, fields: readonly string[], optional?: ReadonlySet<string>): boolean {
  const keys = Object.keys(record);
  let required = fields.length - (optional?.size ?? 0);
  for (const key of keys) {
    if (!fields.includes(key)) return false;
    if (!optional?.has(key)) required--;
  }
  return required === 0;
}

function hasDefinedOptionalFields(record: object, fields: ReadonlySet<string>): boolean {
  const properties = record as Record<string, unknown>;
  for (const key of fields) {
    if (Object.hasOwn(record, key) && properties[key] == null) return false;
  }
  return true;
}

function validStanding(value: unknown): value is PackedStanding {
  return Array.isArray(value) && value.length === standingFields.length
    && standingFields.slice(0, 8).every((_, index) => isCount(value[index])) && value[0] > 0 && value[0] <= value[1]
    && Number.isSafeInteger(value[8]) && Number.isSafeInteger(value[9]);
}

function validPerformance(value: unknown): value is PackedPerformance {
  return Array.isArray(value) && value.length === performanceFields.length
    && isCount(value[0]) && isCount(value[1]) && (value[2] === null || isCount(value[2]))
    && isCount(value[3]) && Number.isFinite(value[4]) && isCount(value[5]) && isCount(value[6]) && isCount(value[7]);
}

function validDoctrine(value: unknown): value is ArchivedDoctrineValues {
  return Array.isArray(value) && value.length === 13 && value[0] === 1 && isId(value[1])
    && Array.isArray(value[2]) && value[2].length === 2 && value[2].every(isCount)
    && value.slice(3, 6).every(isId)
    && value.slice(6, 12).every(Number.isFinite) && isId(value[12]);
}

function validClubSeason(row: unknown): row is PackedClubSeason {
  return Array.isArray(row) && row.length === 11 && row[0] === 1
    && isId(row[1]) && isId(row[2]) && (row[3] === null || validStanding(row[3]))
    && (row[4] === null || movementKinds.has(row[4])) && isOptionalId(row[5])
    && Number.isFinite(row[6]) && Number.isFinite(row[7]) && scoutingPhilosophies.has(row[8])
    && (row[9] === null || isCount(row[9])) && (row[10] === null || validDoctrine(row[10]));
}

function validPlayerSeason(row: unknown): row is PackedPlayerSeason {
  return Array.isArray(row) && row.length === 15 && row[0] === 1
    && isId(row[1]) && row.slice(2, 5).every(isOptionalString)
    && isCount(row[5]) && positions.has(row[6]) && Number.isFinite(row[7]) && Number.isFinite(row[8])
    && row.slice(9, 12).every(isOptionalId) && careerStatuses.has(row[12])
    && Array.isArray(row[13]) && row[13].every(isId) && (row[14] === null || validPerformance(row[14]));
}

export function archivedClubSeasonId(row: StoredClubSeasonHistory): string {
  return Array.isArray(row) ? row[1] : row.clubId;
}

export function archivedPlayerSeasonId(row: StoredPlayerSeasonHistory): string {
  return Array.isArray(row) ? row[1] : row.playerId;
}

export function findArchivedClubSeason(rows: readonly StoredClubSeasonHistory[] | undefined, clubId: string): ClubSeasonHistory | undefined {
  const row = rows?.find(candidate => archivedClubSeasonId(candidate) === clubId);
  return row && readArchivedClubSeason(row);
}

export function findArchivedPlayerSeason(rows: readonly StoredPlayerSeasonHistory[] | undefined, playerId: string): PlayerSeasonHistory | undefined {
  const row = rows?.find(candidate => archivedPlayerSeasonId(candidate) === playerId);
  return row && readArchivedPlayerSeason(row);
}

export function readArchivedClubSeason(row: StoredClubSeasonHistory): ClubSeasonHistory {
  if (!Array.isArray(row)) return row;
  const [, clubId, leagueId, standing, leagueMovement, nextLeagueId, reputation, budget, scoutingPhilosophy, profileIndex, doctrineValues] = row;
  return {
    clubId, leagueId,
    ...(standing !== null && { standing: readStanding(standing) }),
    ...(leagueMovement !== null && { leagueMovement }),
    ...(nextLeagueId !== null && { nextLeagueId }),
    reputation, budget, scoutingPhilosophy,
    ...(profileIndex !== null && { profileIndex }),
    ...(doctrineValues !== null && { doctrineValues }),
  };
}

function readStanding(packed: PackedStanding): ClubSeasonStanding {
  const [position, tableSize, played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points] = packed;
  return { position, tableSize, played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points };
}

function readPerformance(packed: PackedPerformance): PlayerSeasonPerformance {
  const [appearances, starts, minutesPlayed, appearancesWithoutMinutes, averageRating, goals, assists, cleanSheets] = packed;
  return {
    appearances, starts,
    ...(minutesPlayed !== null && { minutesPlayed }),
    appearancesWithoutMinutes, averageRating, goals, assists, cleanSheets,
  };
}

export function readArchivedPlayerSeason(row: StoredPlayerSeasonHistory): PlayerSeasonHistory {
  if (!Array.isArray(row)) return row;
  const [, playerId, firstName, lastName, nationality, age, position, currentAbility, marketValue,
    registeredClubId, contractClubId, loanParentClubId, status, movementEventIds, performance] = row;
  return {
    playerId,
    ...(firstName !== null && { firstName }),
    ...(lastName !== null && { lastName }),
    ...(nationality !== null && { nationality }),
    age, position, currentAbility, marketValue,
    ...(registeredClubId !== null && { registeredClubId }),
    ...(contractClubId !== null && { contractClubId }),
    ...(loanParentClubId !== null && { loanParentClubId }),
    status, movementEventIds,
    ...(performance !== null && { performance: readPerformance(performance) }),
  };
}

/** Unknown keys and explicitly empty optional fields stay as legacy objects. */
export function packArchivedClubSeason(row: StoredClubSeasonHistory): StoredClubSeasonHistory {
  if (Array.isArray(row) || !hasKnownFields(row, clubFields, optionalClubFields)
    || !hasDefinedOptionalFields(row, optionalClubFields)) return row;
  const { clubId, leagueId, standing, leagueMovement, nextLeagueId, reputation, budget, scoutingPhilosophy, profileIndex, doctrineValues } = row;
  if (standing && !hasKnownFields(standing, standingFields)) return row;
  const packed = [1, clubId, leagueId, standing ? standingFields.map(key => standing[key]) : null,
    leagueMovement ?? null, nextLeagueId ?? null, reputation, budget, scoutingPhilosophy, profileIndex ?? null, doctrineValues ?? null];
  return validClubSeason(packed) ? packed : row;
}

export function packArchivedPlayerSeason(row: StoredPlayerSeasonHistory): StoredPlayerSeasonHistory {
  if (Array.isArray(row) || !hasKnownFields(row, playerFields, optionalPlayerFields)
    || !hasDefinedOptionalFields(row, optionalPlayerFields)) return row;
  const { playerId, firstName, lastName, nationality, age, position, currentAbility, marketValue,
    registeredClubId, contractClubId, loanParentClubId, status, movementEventIds, performance } = row;
  if (performance && (!hasKnownFields(performance, performanceFields, optionalPerformanceFields)
    || !hasDefinedOptionalFields(performance, optionalPerformanceFields))) return row;
  const packed = [1, playerId, firstName ?? null, lastName ?? null, nationality ?? null,
    age, position, currentAbility, marketValue, registeredClubId ?? null, contractClubId ?? null, loanParentClubId ?? null,
    status, movementEventIds, performance ? performanceFields.map(key => performance[key] ?? null) : null];
  return validPlayerSeason(packed) ? packed : row;
}

function mapChanged<T>(rows: T[], map: (row: T) => T): T[] {
  let result = rows;
  for (let index = 0; index < rows.length; index++) {
    const previous = rows[index];
    const next = map(previous);
    if (next === previous) continue;
    if (result === rows) result = rows.slice();
    result[index] = next;
  }
  return result;
}

export function compactArchivedSeasonSnapshots(history: WorldHistoryState): WorldHistoryState {
  const seasons = mapChanged(history.seasons, (season) => {
    const clubs = mapChanged(season.clubs, (club) => {
      if (!Array.isArray(club) && club.profileIndex !== undefined && !history.clubProfiles?.[club.profileIndex]) return club;
      return packArchivedClubSeason(club);
    });
    const players = mapChanged(season.players, packArchivedPlayerSeason);
    return clubs === season.clubs && players === season.players ? season : { ...season, clubs, players };
  });
  return seasons === history.seasons ? history : { ...history, seasons };
}

/** Check only new tuples here so legacy snapshots stay compatible with earlier saves. */
export function isValidArchivedSeasonSnapshots(history: unknown): boolean {
  if (!isRecord(history) || !Array.isArray(history.seasons)) return true;
  const profiles = Array.isArray(history.clubProfiles) ? history.clubProfiles : [];
  for (const season of history.seasons) {
    if (!isRecord(season)) continue;
    if (Array.isArray(season.clubs) && season.clubs.some(row => Array.isArray(row)
      && (!validClubSeason(row) || (row[9] !== null && !isRecord(profiles[row[9]]))))) return false;
    if (Array.isArray(season.players) && season.players.some(row => Array.isArray(row) && !validPlayerSeason(row))) return false;
  }
  return true;
}
