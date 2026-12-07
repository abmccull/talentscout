import type {
  ManagerProfile,
  Player,
  PlayerMovementEvent,
  PlayerMovementType,
  ScoutingPhilosophy,
  TacticalStyle,
} from "@/engine/core/types";
import type { ClubRecruitmentDoctrine } from "./recruitmentDoctrineTypes";

export const WORLD_HISTORY_VERSION = 1 as const;

export type PlayerCareerStatus =
  | "contracted"
  | "onLoan"
  | "freeAgent"
  | "retired"
  | "exitedFootball";

export interface PlayerSeasonPerformance {
  appearances: number;
  starts: number;
  /** Present only when every appearance has an explicit minutes value. */
  minutesPlayed?: number;
  appearancesWithoutMinutes: number;
  averageRating: number;
  goals: number;
  assists: number;
  cleanSheets: number;
}

/**
 * Compact, player-safe projection of an immutable movement-ledger row.
 *
 * The owning WorldSeasonHistory supplies the season; the summary retains its
 * player ID for archive rows that are outside the bounded comparison list. We
 * intentionally omit the raw event's
 * `reason` and `loanDealId`: neither is needed by the durable archive or the
 * comparison UI, and keeping them for every historic move defeats the point
 * of the archival tier.
 */
export interface PlayerMovementArchiveSummary {
  /** Stable source event id; lets legacy callers retain their history links. */
  id: string;
  playerId: string;
  type: PlayerMovementType;
  week: number;
  fromClubId?: string;
  toClubId?: string;
  contractClubId?: string;
  fee?: number;
}

/** Project only the durable, player-facing facts from a raw ledger event. */
export function summarizePlayerMovement(
  movement: PlayerMovementEvent,
): PlayerMovementArchiveSummary {
  return {
    id: movement.id,
    playerId: movement.playerId,
    type: movement.type,
    week: movement.week,
    ...(movement.fromClubId ? { fromClubId: movement.fromClubId } : {}),
    ...(movement.toClubId ? { toClubId: movement.toClubId } : {}),
    ...(movement.contractClubId ? { contractClubId: movement.contractClubId } : {}),
    ...(movement.fee !== undefined ? { fee: movement.fee } : {}),
  };
}

/** Stable archive order makes save compaction reproducible across reloads. */
export function sortPlayerMovementArchiveSummaries(
  summaries: readonly PlayerMovementArchiveSummary[],
): PlayerMovementArchiveSummary[] {
  return [...summaries].sort(
    (left, right) =>
      left.playerId.localeCompare(right.playerId)
      || left.week - right.week
      || left.id.localeCompare(right.id),
  );
}

export interface PlayerSeasonHistory {
  playerId: string;
  /** Stable display identity survives retirement-record compaction. */
  firstName?: string;
  lastName?: string;
  nationality?: string;
  age: number;
  position: Player["position"];
  currentAbility: number;
  marketValue: number;
  registeredClubId?: string;
  contractClubId?: string;
  loanParentClubId?: string;
  status: PlayerCareerStatus;
  /**
   * Stable movement IDs for this player-season. Old IDs resolve through the
   * parent season's compact `playerMovementSummaries` after raw ledger detail
   * has aged out.
   */
  movementEventIds: string[];
  /** Omitted when no explicit match participation exists. */
  performance?: PlayerSeasonPerformance;
}

export type ClubLeagueMovement = "promoted" | "relegated" | "stayed";

export interface ClubSeasonStanding {
  position: number;
  tableSize: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
}

export interface ManagerSeasonIdentity {
  managerId: string;
  managerName: string;
  scoutingPreference: ManagerProfile["preference"];
  reportInfluence: number;
  preferredFormation: string;
}

export interface ClubSeasonHistory {
  clubId: string;
  leagueId: string;
  /** Present only when this league produced supported played results. */
  standing?: ClubSeasonStanding;
  /** Present only when the authoritative movement resolver ran this season. */
  leagueMovement?: ClubLeagueMovement;
  nextLeagueId?: string;
  reputation: number;
  budget: number;
  scoutingPhilosophy: ScoutingPhilosophy;
  /** Player-safe doctrine snapshot explains why this season's club acted differently. */
  recruitmentDoctrine?: Pick<
    ClubRecruitmentDoctrine,
    | "version"
    | "archetype"
    | "preferredSeniorAgeRange"
    | "evidencePreference"
    | "riskTolerance"
    | "geographicReach"
    | "adaptationTolerance"
    | "pathwayPatience"
    | "tacticalRoleRigidity"
    | "sellingPressure"
    | "managerInfluence"
    | "directorInfluence"
    | "seasonalObjective"
  >;
  tacticalStyle?: TacticalStyle;
  manager?: ManagerSeasonIdentity;
  /** Index into the parent archive's immutable historical profiles. */
  profileIndex?: number;
  /** Compact v1 doctrine. Older and custom snapshots can still carry recruitmentDoctrine. */
  doctrineValues?: ArchivedDoctrineValues;
}

export interface LeagueSeasonHistory {
  leagueId: string;
  country: string;
  tier: number;
  clubCount: number;
  playedFixtures: number;
}

export type ArchivedClubProfile = Pick<ClubSeasonHistory, "tacticalStyle" | "manager">;
type ArchivedDoctrine = NonNullable<ClubSeasonHistory["recruitmentDoctrine"]>;
export type ArchivedDoctrineValues = Array<ArchivedDoctrine[keyof ArchivedDoctrine]>;

export interface WorldSeasonHistory {
  season: number;
  continentalHonours?: { competition: string; champions: string[] }[];
  /** Deterministic simulation clock, not wall-clock time. */
  recordedAfterTotalWeeks: number;
  leagues: LeagueSeasonHistory[];
  clubs: StoredClubSeasonHistory[];
  players: StoredPlayerSeasonHistory[];
  /**
   * Compact projection of every material player movement resolved this season.
   *
   * This is deliberately independent of the bounded public `players` rows, so
   * archive compaction can safely release raw ledger entries even for players
   * that were not selected into a season comparison row.
   *
   * Optional for legacy saves; migration fills it from the raw ledger when
   * that source is still available.
   */
  playerMovementSummaries?: StoredMovementSummary[];
}

export interface WorldHistoryState {
  version: typeof WORLD_HISTORY_VERSION;
  /** Highest completed season ever accepted, including trimmed seasons. */
  latestRecordedSeason: number;
  seasons: WorldSeasonHistory[];
  clubProfiles?: ArchivedClubProfile[];
}

export type PackedStanding = [
  position: number, tableSize: number, played: number, won: number, drawn: number, lost: number,
  goalsFor: number, goalsAgainst: number, goalDifference: number, points: number,
];
export type PackedPerformance = [
  appearances: number, starts: number, minutesPlayed: number | null, appearancesWithoutMinutes: number,
  averageRating: number, goals: number, assists: number, cleanSheets: number,
];
export type PackedClubSeason = [
  version: 1, clubId: string, leagueId: string, standing: PackedStanding | null, leagueMovement: ClubLeagueMovement | null,
  nextLeagueId: string | null, reputation: number, budget: number, scoutingPhilosophy: ClubSeasonHistory["scoutingPhilosophy"],
  profileIndex: number | null, doctrineValues: ArchivedDoctrineValues | null,
];
export type PackedPlayerSeason = [
  version: 1, playerId: string, firstName: string | null, lastName: string | null, nationality: string | null,
  age: number, position: PlayerSeasonHistory["position"], currentAbility: number, marketValue: number,
  registeredClubId: string | null, contractClubId: string | null, loanParentClubId: string | null,
  status: PlayerSeasonHistory["status"], movementEventIds: string[], performance: PackedPerformance | null,
];

export type StoredClubSeasonHistory = ClubSeasonHistory | PackedClubSeason;
export type StoredPlayerSeasonHistory = PlayerSeasonHistory | PackedPlayerSeason;

// Version 1 stores the event sequence in place of its reproducible ledger ID.
// Null slots denote omitted optional fields. A zero fee is a recorded fact.
export type MovementTupleV1 = [
  version: 1, sequence: number, playerId: string, type: PlayerMovementType, week: number,
  fromClubId?: string | null, toClubId?: string | null, contractClubId?: string | null, fee?: number,
];
export type StoredMovementSummary = PlayerMovementArchiveSummary | MovementTupleV1;
