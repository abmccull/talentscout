/**
 * Compact, authoritative multi-season world history.
 *
 * The archive is deliberately derived only from persisted simulation facts:
 * played fixtures, explicit player participation, the movement ledger, and
 * promotion/relegation events which were actually resolved. It never fills
 * gaps with estimates. The rolling season cap keeps long careers save-safe.
 */

import type {
  Club,
  Fixture,
  League,
  ManagerProfile,
  Player,
  PlayerMatchRating,
  PlayerMovementEvent,
  RunManifest,
  ScoutingPhilosophy,
  StandingEntry,
  TacticalStyle,
} from "@/engine/core/types";
import { buildStandingsByLeague, continentalTable } from "@/engine/core/standings";
import { isFixtureInSeason } from "@/engine/world/fixtures";
import type { RelegationResult } from "@/engine/world/relegation";
import type { StoredMovementSummary } from "./archivedMovements";
import {
  isMaterialHistoricalMovement,
  selectWorldHistoryPlayers,
} from "@/engine/world/saveRetention";
import type {
  PlayerCareerStatus,
  PlayerSeasonHistory,
  PlayerSeasonPerformance,
} from "@/engine/world/worldHistoryTypes";
import {
  sortPlayerMovementArchiveSummaries,
  summarizePlayerMovement,
} from "@/engine/world/worldHistoryTypes";
import {
  deriveClubRecruitmentDoctrine,
  type ClubRecruitmentDoctrine,
} from "@/engine/world/recruitmentIdentity";
export type {
  PlayerCareerStatus,
  PlayerMovementArchiveSummary,
  PlayerSeasonHistory,
  PlayerSeasonPerformance,
} from "@/engine/world/worldHistoryTypes";

export const WORLD_HISTORY_VERSION = 1 as const;
export const WORLD_HISTORY_MAX_SEASONS = 30;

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
  clubs: ClubSeasonHistory[];
  players: PlayerSeasonHistory[];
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

/** Minimal authoritative snapshot needed to write a season record. */
export interface WorldHistorySnapshot {
  continentalCompetitions?: import("./continentalCompetition").ContinentalCompetition[];
  /** Optional on legacy/test snapshots; full GameState callers always provide it. */
  seed?: string;
  runManifest?: Pick<RunManifest, "manifestVersion" | "contentDefinitionIds">;
  totalWeeksPlayed: number;
  leagues: Record<string, League>;
  clubs: Record<string, Club>;
  players: Record<string, Player>;
  fixtures: Record<string, Fixture>;
  managerProfiles: Record<string, ManagerProfile>;
  matchRatings: Record<string, Record<string, PlayerMatchRating>>;
  retiredPlayerIds: string[];
  retiredPlayers: Record<string, Player>;
  playerMovementHistory: PlayerMovementEvent[];
  /** Player IDs whose scout-authored causal history must never be sampled out. */
  historicallyRelevantPlayerIds?: Iterable<string>;
}

export function createEmptyWorldHistory(): WorldHistoryState {
  return {
    version: WORLD_HISTORY_VERSION,
    latestRecordedSeason: 0,
    seasons: [],
  };
}

function sortStandings(entries: StandingEntry[]): StandingEntry[] {
  return [...entries].sort(
    (a, b) =>
      b.points - a.points ||
      b.goalDifference - a.goalDifference ||
      b.goalsFor - a.goalsFor ||
      a.clubId.localeCompare(b.clubId),
  );
}

type SeasonTotals = Required<Omit<PlayerSeasonPerformance, "averageRating">> & { ratingTotal: number };

function collectPlayerPerformance(
  snapshot: WorldHistorySnapshot,
  completedSeason: number,
): Map<string, SeasonTotals> {
  const totalsByPlayer = new Map<string, SeasonTotals>();

  // Keep each player's rating additions in canonical fixture order. Players
  // within the same fixture have independent totals and do not need sorting.
  for (const fixtureId of Object.keys(snapshot.matchRatings).sort()) {
    const fixture = snapshot.fixtures[fixtureId];
    if (
      !fixture ||
      !fixture.played ||
      !isFixtureInSeason(fixture, completedSeason)
    ) {
      continue;
    }

    const ratings = snapshot.matchRatings[fixtureId];
    for (const playerId of Object.keys(ratings ?? {})) {
      const rating = ratings[playerId];
      if (!rating || !Number.isFinite(rating.rating) || !rating.stats) continue;
      if (rating.playerId !== playerId || rating.fixtureId !== fixtureId) continue;
      // Participation is explicit by contract. A rating without either fact is
      // not enough evidence to invent an appearance.
      if (rating.started !== true && !(rating.minutesPlayed && rating.minutesPlayed > 0)) {
        continue;
      }
      let totals = totalsByPlayer.get(playerId);
      if (!totals) {
        totals = { appearances: 0, starts: 0, minutesPlayed: 0, appearancesWithoutMinutes: 0,
          ratingTotal: 0, goals: 0, assists: 0, cleanSheets: 0 };
        totalsByPlayer.set(playerId, totals);
      }
      totals.appearances++;
      if (rating.started === true) totals.starts++;
      if (typeof rating.minutesPlayed === "number" && Number.isFinite(rating.minutesPlayed) && rating.minutesPlayed >= 0) {
        totals.minutesPlayed += rating.minutesPlayed;
      } else {
        totals.appearancesWithoutMinutes++;
      }
      totals.ratingTotal += rating.rating;
      totals.goals += rating.stats.goals ?? 0;
      totals.assists += rating.stats.assists ?? 0;
      if (rating.stats.cleanSheet === true) totals.cleanSheets++;
    }
  }

  return totalsByPlayer;
}

function summarizePerformance(
  totals: SeasonTotals | undefined,
): PlayerSeasonPerformance | undefined {
  if (!totals) return undefined;
  const { appearances, starts, minutesPlayed, appearancesWithoutMinutes, ratingTotal, goals, assists, cleanSheets } = totals;

  return {
    appearances,
    starts,
    ...(appearancesWithoutMinutes === 0 ? { minutesPlayed } : {}),
    appearancesWithoutMinutes,
    averageRating: Math.round((ratingTotal / appearances) * 10) / 10,
    goals,
    assists,
    cleanSheets,
  };
}

function resolveCareerStatus(
  player: Player,
  retiredPlayerIds: Set<string>,
  movements: PlayerMovementEvent[],
): PlayerCareerStatus {
  if (movements.some((movement) => movement.type === "footballExit")) {
    return "exitedFootball";
  }
  if (
    retiredPlayerIds.has(player.id) ||
    movements.some((movement) => movement.type === "retirement")
  ) {
    return "retired";
  }
  if (player.onLoan === true && player.loanParentClubId) return "onLoan";
  if (player.contractClubId || player.clubId) return "contracted";
  return "freeAgent";
}

function cloneTacticalStyle(style: TacticalStyle): TacticalStyle {
  return {
    ...style,
    ...(style.eventDistribution
      ? { eventDistribution: { ...style.eventDistribution } }
      : {}),
    ...(style.strengthAgainst
      ? { strengthAgainst: [...style.strengthAgainst] }
      : {}),
    ...(style.weakAgainst
      ? { weakAgainst: [...style.weakAgainst] }
      : {}),
  };
}

function buildSeasonRecord(
  snapshot: WorldHistorySnapshot,
  completedSeason: number,
  performances: ReadonlyMap<string, PlayerSeasonPerformance>,
  relegationResult?: RelegationResult,
): WorldSeasonHistory {
  const movementIsAuthoritative = relegationResult?.season === completedSeason;
  const clubMovement = new Map(
    movementIsAuthoritative
      ? relegationResult.events.map((event) => [event.clubId, event] as const)
      : [],
  );
  const retiredPlayerIds = new Set(snapshot.retiredPlayerIds);
  const movementsByPlayer = new Map<string, PlayerMovementEvent[]>();

  const materialMovements = snapshot.playerMovementHistory
    .filter(
      (movement) =>
        movement.season === completedSeason
        && isMaterialHistoricalMovement(movement),
    )
    .sort(
      (left, right) =>
        left.playerId.localeCompare(right.playerId)
        || left.week - right.week
        || left.id.localeCompare(right.id),
    );
  for (const movement of materialMovements) {
    const playerMovements = movementsByPlayer.get(movement.playerId) ?? [];
    playerMovements.push(movement);
    movementsByPlayer.set(movement.playerId, playerMovements);
  }
  for (const movements of movementsByPlayer.values()) {
    movements.sort((a, b) => a.week - b.week || a.id.localeCompare(b.id));
  }

  const standingsByLeague = buildStandingsByLeague(
    snapshot.fixtures,
    snapshot.clubs,
    completedSeason,
  );
  const leagueStandings = new Map<string, StandingEntry[]>();
  for (const league of Object.values(snapshot.leagues).sort((a, b) => a.id.localeCompare(b.id))) {
    const entries = sortStandings(
      Object.values(standingsByLeague[league.id] ?? {}),
    );
    leagueStandings.set(league.id, entries);
  }

  const clubs: ClubSeasonHistory[] = Object.values(snapshot.clubs)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((club) => {
      const standings = leagueStandings.get(club.leagueId) ?? [];
      const index = standings.findIndex((entry) => entry.clubId === club.id);
      const entry = index >= 0 ? standings[index] : undefined;
      const movement = clubMovement.get(club.id);
      const manager = snapshot.managerProfiles[club.id];
      const doctrine = deriveClubRecruitmentDoctrine({
        club,
        seed: snapshot.seed ?? `world-history:${club.id}`,
        season: completedSeason,
        manager,
        runManifest: snapshot.runManifest,
      });

      return {
        clubId: club.id,
        leagueId: club.leagueId,
        ...(entry && entry.played > 0
          ? {
              standing: {
                position: index + 1,
                tableSize: standings.length,
                played: entry.played,
                won: entry.won,
                drawn: entry.drawn,
                lost: entry.lost,
                goalsFor: entry.goalsFor,
                goalsAgainst: entry.goalsAgainst,
                goalDifference: entry.goalDifference,
                points: entry.points,
              },
            }
          : {}),
        ...(movementIsAuthoritative
          ? {
              leagueMovement: movement?.type ?? "stayed",
              nextLeagueId: movement?.toLeagueId ?? club.leagueId,
            }
          : {}),
        reputation: club.reputation,
        budget: club.budget,
        scoutingPhilosophy: club.scoutingPhilosophy,
        recruitmentDoctrine: {
          version: doctrine.version,
          archetype: doctrine.archetype,
          preferredSeniorAgeRange: [...doctrine.preferredSeniorAgeRange],
          evidencePreference: doctrine.evidencePreference,
          riskTolerance: doctrine.riskTolerance,
          geographicReach: doctrine.geographicReach,
          adaptationTolerance: doctrine.adaptationTolerance,
          pathwayPatience: doctrine.pathwayPatience,
          tacticalRoleRigidity: doctrine.tacticalRoleRigidity,
          sellingPressure: doctrine.sellingPressure,
          managerInfluence: doctrine.managerInfluence,
          directorInfluence: doctrine.directorInfluence,
          seasonalObjective: doctrine.seasonalObjective,
        },
        ...(club.tacticalStyle ? { tacticalStyle: cloneTacticalStyle(club.tacticalStyle) } : {}),
        ...(manager && manager.clubId === club.id
          ? {
              manager: {
                managerId: club.managerId,
                managerName: manager.managerName,
                scoutingPreference: manager.preference,
                reportInfluence: manager.reportInfluence,
                preferredFormation: manager.preferredFormation,
              },
            }
          : {}),
      };
    });

  const newlyRetiredPlayers = Object.values(snapshot.retiredPlayers).filter((player) =>
    (movementsByPlayer.get(player.id) ?? []).some(
      (movement) => movement.type === "retirement" || movement.type === "footballExit",
    ),
  );
  const playersById = new Map<string, Player>([
    ...Object.values(snapshot.players).map((player) => [player.id, player] as const),
    ...newlyRetiredPlayers.map((player) => [player.id, player] as const),
  ]);
  const historicallyRelevantPlayerIds = new Set(
    snapshot.historicallyRelevantPlayerIds ?? [],
  );

  const players: PlayerSeasonHistory[] = [...playersById.values()]
    .sort((a, b) => a.id.localeCompare(b.id))
    .filter((player) => {
      const movements = movementsByPlayer.get(player.id) ?? [];
      return (
        movements.length > 0
        || performances.has(player.id)
        || retiredPlayerIds.has(player.id)
        || historicallyRelevantPlayerIds.has(player.id)
      );
    })
    .map((player) => {
      const movements = movementsByPlayer.get(player.id) ?? [];
      const performance = performances.get(player.id);
      return {
        playerId: player.id,
        firstName: player.firstName,
        lastName: player.lastName,
        nationality: player.nationality,
        age: player.age,
        position: player.position,
        currentAbility: player.currentAbility,
        marketValue: player.marketValue,
        ...(player.clubId ? { registeredClubId: player.clubId } : {}),
        ...(player.contractClubId ? { contractClubId: player.contractClubId } : {}),
        ...(player.loanParentClubId ? { loanParentClubId: player.loanParentClubId } : {}),
        status: resolveCareerStatus(player, retiredPlayerIds, movements),
        movementEventIds: movements.map((movement) => movement.id),
        ...(performance ? { performance } : {}),
      };
    });
  const retainedPlayers = selectWorldHistoryPlayers(
    players,
    historicallyRelevantPlayerIds,
  );

  const clubCountByLeague = new Map<string, number>();
  for (const club of clubs) {
    clubCountByLeague.set(club.leagueId, (clubCountByLeague.get(club.leagueId) ?? 0) + 1);
  }
  const playedByLeague = new Map<string, number>();
  for (const fixture of Object.values(snapshot.fixtures)) {
    if (fixture.played && isFixtureInSeason(fixture, completedSeason)) {
      playedByLeague.set(fixture.leagueId, (playedByLeague.get(fixture.leagueId) ?? 0) + 1);
    }
  }
  const leagues: LeagueSeasonHistory[] = Object.values(snapshot.leagues)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((league) => ({
      leagueId: league.id,
      country: league.country,
      tier: league.tier,
      clubCount: clubCountByLeague.get(league.id) ?? 0,
      playedFixtures: playedByLeague.get(league.id) ?? 0,
    }));

  const continentalHonours = (snapshot.continentalCompetitions ?? []).flatMap(cup => {
    if (cup.season !== completedSeason || !cup.fixtureIds.length || !cup.fixtureIds.every(id => snapshot.fixtures[id]?.played)) return [];
    const table = continentalTable(cup, snapshot.fixtures);
    const first = table[0];
    if (!first?.played) return [];
    return [{ competition: cup.name, champions: table.filter(c => c.points === first.points
      && c.goalDifference === first.goalDifference && c.goalsFor === first.goalsFor).map(c => c.clubId) }];
  });
  return {
    season: completedSeason,
    ...(continentalHonours.length ? { continentalHonours } : {}),
    recordedAfterTotalWeeks: snapshot.totalWeeksPlayed + 1,
    leagues,
    clubs,
    players: retainedPlayers,
    ...(materialMovements.length > 0
      ? {
          playerMovementSummaries: sortPlayerMovementArchiveSummaries(
            materialMovements.map(summarizePlayerMovement),
          ),
        }
      : {}),
  };
}

/**
 * Record a completed season exactly once.
 *
 * `latestRecordedSeason` remains monotonic even after old detailed records are
 * trimmed, so a replayed/loaded rollover cannot resurrect an expired season.
 */
export function recordCompletedSeason(
  current: WorldHistoryState | undefined,
  snapshot: WorldHistorySnapshot,
  completedSeason: number,
  relegationResult?: RelegationResult,
): { worldHistory: WorldHistoryState; performances: ReadonlyMap<string, PlayerSeasonPerformance> } {
  const history = current ?? createEmptyWorldHistory();
  const performances = new Map<string, PlayerSeasonPerformance>();
  if (!Number.isInteger(completedSeason) || completedSeason <= 0 || completedSeason <= history.latestRecordedSeason) {
    return { worldHistory: history, performances };
  }
  for (const [playerId, totals] of collectPlayerPerformance(snapshot, completedSeason)) {
    const performance = summarizePerformance(totals);
    if (performance) performances.set(playerId, performance);
  }
  const nextSeason = buildSeasonRecord(snapshot, completedSeason, performances, relegationResult);
  return {
    worldHistory: {
      ...history,
      version: WORLD_HISTORY_VERSION,
      latestRecordedSeason: completedSeason,
      seasons: [...history.seasons, nextSeason].slice(-WORLD_HISTORY_MAX_SEASONS),
    },
    performances,
  };
}

export function recordCompletedSeasonWorldHistory(
  current: WorldHistoryState | undefined,
  snapshot: WorldHistorySnapshot,
  completedSeason: number,
  relegationResult?: RelegationResult,
): WorldHistoryState {
  return recordCompletedSeason(current, snapshot, completedSeason, relegationResult).worldHistory;
}

/** Record each player's season even when they fall outside the bounded public archive. */
export function recordPlayerSeasonRatings(
  players: Record<string, Player>,
  performances: ReadonlyMap<string, PlayerSeasonPerformance>,
  season: number,
  trackedMinuteIds?: ReadonlySet<string>,
): Record<string, Player> {
  let updated = players;
  for (const [playerId, performance] of performances) {
    const player = players[playerId];
    if (!player) continue;
    if (updated === players) updated = { ...players };
    const prior = (player.seasonRatings ?? []).filter((record) => record.season !== season);
    updated[playerId] = {
      ...player,
      seasonRatings: [...prior, {
        season, avgRating: performance.averageRating, appearances: performance.appearances,
        ...(trackedMinuteIds?.has(playerId) && performance.minutesPlayed !== undefined
          ? { minutesPlayed: performance.minutesPlayed } : {}),
        goals: performance.goals, assists: performance.assists, cleanSheets: performance.cleanSheets,
      }],
    };
  }
  return updated;
}
