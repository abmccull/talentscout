import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";
import type {
  AttributeReading,
  GameState,
  PlayerRole,
  ReflectionJournalEntry,
  WatchlistTag,
  Club,
  League,
  Observation,
  Player,
  Position,
  ScoutReport,
  Specialization,
} from "@/engine/core/types";
import {
  getPerceivedAbility,
  type PerceivedAbility,
} from "@/engine/scout/perceivedAbility";
import { publicMarketValue } from "../player-profile/playerProfileFormatting";

export type PlayerDatabaseSortKey =
  | "name"
  | "age"
  | "position"
  | "nationality"
  | "club"
  | "league"
  | "value"
  | "ca"
  | "observations"
  | "reports"
  | "lastSeen";

export type PlayerDatabaseSortDir = "asc" | "desc";

export interface PlayerRow {
  player: Player;
  clubId: string;
  clubName: string;
  leagueName: string;
  observationCount: number;
  reportCount: number;
  lastSeen: Pick<Observation, "season" | "week"> | null;
  perceived: PerceivedAbility | null;
  publicValue: number | null;
}

export interface PlayerDatabaseIndexes {
  scoutedPlayerIds: Set<string>;
  observationCountByPlayer: Map<string, number>;
  reportCountByPlayer: Map<string, number>;
  lastSeenByPlayer: Map<string, Pick<Observation, "season" | "week">>;
  observationsByPlayer: Map<string, Observation[]>;
}

export interface PlayerDatabaseFilters {
  search: string;
  positionFilter: Position | "";
  minAge?: number;
  maxAge?: number;
  nationalityFilter: string;
  leagueFilter: string;
  minValue?: number;
  maxValue?: number;
  watchlistOnly: boolean;
  watchlist: ReadonlySet<string>;
}

export function buildPlayerDatabaseIndexes(
  observationsById: Record<string, Observation> | undefined,
  reportsById: Record<string, ScoutReport> | undefined,
): PlayerDatabaseIndexes {
  const scoutedPlayerIds = new Set<string>();
  const observationCountByPlayer = new Map<string, number>();
  const reportCountByPlayer = new Map<string, number>();
  const lastSeenByPlayer = new Map<string, Pick<Observation, "season" | "week">>();
  const observationsByPlayer = new Map<string, Observation[]>();

  for (const observation of Object.values(observationsById ?? {})) {
    scoutedPlayerIds.add(observation.playerId);
    observationCountByPlayer.set(
      observation.playerId,
      (observationCountByPlayer.get(observation.playerId) ?? 0) + 1,
    );

    const previousLastSeen = lastSeenByPlayer.get(observation.playerId);
    if (previousLastSeen == null || byGameDate(observation, previousLastSeen) > 0) {
      lastSeenByPlayer.set(observation.playerId, { season: observation.season, week: observation.week });
    }

    const existing = observationsByPlayer.get(observation.playerId);
    if (existing) {
      existing.push(observation);
    } else {
      observationsByPlayer.set(observation.playerId, [observation]);
    }
  }

  for (const report of Object.values(reportsById ?? {})) {
    reportCountByPlayer.set(
      report.playerId,
      (reportCountByPlayer.get(report.playerId) ?? 0) + 1,
    );
  }

  return {
    scoutedPlayerIds,
    observationCountByPlayer,
    reportCountByPlayer,
    lastSeenByPlayer,
    observationsByPlayer,
  };
}

export function filterPlayersForSpecialization(
  players: Player[],
  specialization: Specialization | undefined,
  scoutedOnly: boolean,
): Player[] {
  if (scoutedOnly || specialization !== "youth") {
    return players;
  }

  return players.filter((player) => player.age <= 21);
}

export function buildPlayerDatabaseRows(
  players: Player[],
  clubsById: Record<string, Club> | undefined,
  leaguesById: Record<string, League> | undefined,
  indexes: PlayerDatabaseIndexes,
): PlayerRow[] {
  return players.map((player) => {
    const club = clubsById?.[player.clubId];
    const league = club ? leaguesById?.[club.leagueId] : undefined;
    const playerObservations = indexes.observationsByPlayer.get(player.id) ?? [];

    return {
      player,
      clubId: club?.id ?? "",
      clubName: club?.shortName ?? "?",
      leagueName: league?.shortName ?? "?",
      observationCount: indexes.observationCountByPlayer.get(player.id) ?? 0,
      reportCount: indexes.reportCountByPlayer.get(player.id) ?? 0,
      lastSeen: indexes.lastSeenByPlayer.get(player.id) ?? null,
      perceived: getPerceivedAbility(playerObservations, player.id),
      publicValue: publicMarketValue(player.age, false, player.marketValue),
    };
  });
}

export function filterAndSortPlayerRows(
  rows: PlayerRow[],
  filters: PlayerDatabaseFilters,
  sortKey: PlayerDatabaseSortKey,
  sortDir: PlayerDatabaseSortDir,
): PlayerRow[] {
  const searchQuery = filters.search.trim().toLowerCase();

  const filtered = rows.filter((row) => {
    if (filters.watchlistOnly && !filters.watchlist.has(row.player.id)) {
      return false;
    }

    if (searchQuery) {
      const searchableName =
        `${row.player.firstName} ${row.player.lastName}`.toLowerCase();
      if (
        !searchableName.includes(searchQuery)
        && !row.clubName.toLowerCase().includes(searchQuery)
        && !row.leagueName.toLowerCase().includes(searchQuery)
      ) {
        return false;
      }
    }

    if (filters.positionFilter && row.player.position !== filters.positionFilter) {
      return false;
    }

    if (filters.minAge != null && row.player.age < filters.minAge) {
      return false;
    }

    if (filters.maxAge != null && row.player.age > filters.maxAge) {
      return false;
    }

    if (
      filters.nationalityFilter
      && row.player.nationality !== filters.nationalityFilter
    ) {
      return false;
    }

    if (filters.leagueFilter && row.leagueName !== filters.leagueFilter) {
      return false;
    }

    if (filters.minValue != null && (row.publicValue === null || row.publicValue < filters.minValue)) {
      return false;
    }

    if (filters.maxValue != null && (row.publicValue === null || row.publicValue > filters.maxValue)) {
      return false;
    }

    return true;
  });

  return [...filtered].sort((left, right) => {
    let comparison = 0;

    switch (sortKey) {
      case "name":
        comparison = `${left.player.lastName}${left.player.firstName}`.localeCompare(
          `${right.player.lastName}${right.player.firstName}`,
        );
        break;
      case "age":
        comparison = left.player.age - right.player.age;
        break;
      case "position":
        comparison = left.player.position.localeCompare(right.player.position);
        break;
      case "nationality":
        comparison = left.player.nationality.localeCompare(right.player.nationality);
        break;
      case "club":
        comparison = left.clubName.localeCompare(right.clubName);
        break;
      case "league":
        comparison = left.leagueName.localeCompare(right.leagueName);
        break;
      case "value":
        if (left.publicValue === null || right.publicValue === null) {
          return Number(left.publicValue === null) - Number(right.publicValue === null);
        }
        comparison = left.publicValue - right.publicValue;
        break;
      case "ca":
        comparison =
          averagePerceivedAbility(left.perceived) - averagePerceivedAbility(right.perceived);
        break;
      case "observations":
        comparison = left.observationCount - right.observationCount;
        break;
      case "reports":
        comparison = left.reportCount - right.reportCount;
        break;
      case "lastSeen":
        comparison = left.lastSeen && right.lastSeen
          ? byGameDate(left.lastSeen, right.lastSeen)
          : Number(Boolean(left.lastSeen)) - Number(Boolean(right.lastSeen));
        break;
    }

    return sortDir === "asc" ? comparison : -comparison;
  });
}

export function paginateRows<T>(
  rows: T[],
  page: number,
  pageSize: number,
): { items: T[]; page: number; totalPages: number } {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const normalizedPage = Math.min(Math.max(page, 1), totalPages);
  const startIndex = (normalizedPage - 1) * pageSize;

  return {
    items: rows.slice(startIndex, startIndex + pageSize),
    page: normalizedPage,
    totalPages,
  };
}

function averagePerceivedAbility(perceived: PerceivedAbility | null): number {
  if (!perceived) {
    return 0;
  }

  return (perceived.caLow + perceived.caHigh) / 2;
}

/** This projection deliberately contains only public identity and the scout's accumulated evidence. */
export interface KnownScoutedPlayer {
  id: string;
  name: string;
  age: number;
  nationality: string;
  position: Position;
  clubName: string;
  status: "Unsigned" | "Placed" | "Signed" | "Retired";
  watched: boolean;
  tag: WatchlistTag | null;
  note: string;
  observationCount: number;
  reportCount: number;
  perceived: PerceivedAbility | null;
  readings: AttributeReading[];
  roles: Array<{ role: PlayerRole; suitability: number }>;
  latestNote: string | null;
  lastSeen: { season: number; week: number } | null;
  evidenceCount: number;
  lastSource?: { season: number; week: number; day?: number; label: string };
}

export function latestFieldVisit(state: GameState) {
  return Object.values(state.fieldVisitRosters ?? {}).sort((a, b) =>
    b.season - a.season || b.week - a.week || b.day - a.day)[0];
}

function byGameDate(a: { season: number; week: number }, b: { season: number; week: number }): number {
  return a.season - b.season || a.week - b.week;
}

export function compareRecentProspectSources(a: KnownScoutedPlayer, b: KnownScoutedPlayer): number {
  const left = a.lastSource;
  const right = b.lastSource;
  return left && right ? byGameDate(right, left) || (right.day ?? -1) - (left.day ?? -1)
    : Number(Boolean(right)) - Number(Boolean(left));
}

export function collectKnownScoutedPlayers(state: GameState): KnownScoutedPlayer[] {
  const youthByPlayer = new Map(Object.values(state.unsignedYouth).map((youth) => [youth.player.id, youth]));
  const canonical = (id: string) => state.unsignedYouth[id]?.player.id ?? id;
  const known = new Set([...knownScoutingIds(state)].map(canonical));
  const watched = new Set((state.watchlist ?? []).map(canonical));
  const alumni = new Map((state.alumniRecords ?? []).map((entry) => [canonical(entry.playerId), entry]));
  const observations = new Map<string, Observation[]>();
  const reports = new Map<string, number>();
  const latestSource = new Map<string, NonNullable<KnownScoutedPlayer["lastSource"]>>();
  function recordSource(playerId: string, season: number, week: number, label: string, day?: number) {
    const id = canonical(playerId);
    const previous = latestSource.get(id);
    const source = { season, week, label, ...(day !== undefined && { day }) };
    if (!previous || (byGameDate(source, previous) || (day ?? -1) - (previous.day ?? -1)) >= 0) {
      latestSource.set(id, source);
    }
  }
  const visitDays = new Map<string, number>();
  for (const visit of Object.values(state.fieldVisitRosters ?? {})) {
    visitDays.set([visit.season, visit.week, visit.activityInstanceId].join("/"), visit.day);
    for (const id of visit.playerIds) recordSource(id, visit.season, visit.week, visit.groundName + " team sheet", visit.day);
  }
  for (const product of state.finances?.staffWorkProducts ?? []) {
    recordSource(product.playerId, product.createdSeason, product.createdWeek, product.employeeName + " · staff");
  }
  for (const [id, claims] of Object.entries(state.contactIntel ?? {})) {
    for (const claim of claims) {
      if (claim.recordedSeason !== undefined && claim.recordedWeek !== undefined) {
        recordSource(id, claim.recordedSeason, claim.recordedWeek, claim.sourceName ?? "Contact");
      }
    }
  }
  const journal = new Map<string, ReflectionJournalEntry[]>();

  for (const obs of Object.values(state.observations)) {
    const id = canonical(obs.playerId);
    const day = (obs.sourceSessionId ? state.reflectionJournal?.[obs.sourceSessionId]?.watchedDayIndex : undefined)
      ?? (obs.activityInstanceId ? visitDays.get([obs.season, obs.week, obs.activityInstanceId].join("/")) : undefined);
    recordSource(id, obs.season, obs.week, obs.eyeTestMarkIds?.length ? "Marked passage" : "Scouting observation", day);
    const list = observations.get(id) ?? [];
    list.push(obs.playerId === id ? obs : { ...obs, playerId: id });
    observations.set(id, list);
  }
  for (const report of Object.values(state.reports)) {
    const id = canonical(report.playerId);
    if (report.scoutId === state.scout.id) recordSource(id, report.submittedSeason, report.submittedWeek, "My filed report");
    reports.set(id, (reports.get(id) ?? 0) + 1);
  }
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    for (const id of new Set((entry.playerIds ?? []).map(canonical))) {
      const list = journal.get(id) ?? [];
      list.push(entry);
      journal.set(id, list);
    }
  }

  const rows: KnownScoutedPlayer[] = [];
  for (const id of known) {
    const youth = youthByPlayer.get(id);
    const lookup = state.players[id] || state.retiredPlayers?.[id] ? id : youth?.id;
    if (!lookup) continue;
    const resolved = resolvePlayerEntity(state, lookup);
    if (!resolved) continue;
    const { player } = resolved;
    const placement = alumni.get(id);
    const released = !resolved.isUnsignedYouth && !player.clubId && !player.contractClubId;
    const status = resolved.isRetired ? "Retired" : released ? "Unsigned"
      : placement || youth?.placed ? "Placed" : resolved.isUnsignedYouth ? "Unsigned" : "Signed";
    const clubId = released ? undefined : player.clubId || placement?.currentClubId || youth?.placedClubId;
    const obs = (observations.get(id) ?? []).sort(byGameDate);
    const entries = (journal.get(id) ?? []).sort(byGameDate);
    const readings = new Map<AttributeReading["attribute"], AttributeReading>();
    const roles = new Map<PlayerRole, number>();
    for (const sighting of obs) {
      for (const reading of sighting.attributeReadings) {
        const previous = readings.get(reading.attribute);
        if (!previous || reading.observationCount >= previous.observationCount) {
          readings.set(reading.attribute, reading);
        }
      }
      for (const fit of sighting.inferredRoleFit ?? []) roles.set(fit.role, fit.suitability);
    }
    const cards = new Set<string>();
    for (const entry of entries) {
      for (const card of entry.evidenceCards ?? []) {
        if (canonical(card.playerId) === id) cards.add(card.id);
      }
    }
    const lastSeen = [...obs.slice(-1), ...entries.slice(-1)].sort(byGameDate).at(-1);
    const notes = [
      ...obs.filter((item) => item.notes?.length).map((item) => ({ season: item.season, week: item.week, text: item.notes.at(-1)! })),
      ...entries.filter((entry) => entry.playerIds.length === 1 && (entry.notes.length || entry.summary))
        .map((entry) => ({ season: entry.season, week: entry.week, text: entry.notes.at(-1) || entry.summary! })),
    ].sort(byGameDate);
    rows.push({
      id, name: [player.firstName, player.lastName].filter(Boolean).join(" "),
      age: player.age, position: player.position, nationality: player.nationality,
      clubName: clubId ? (state.clubs[clubId]?.name ?? "") : "",
      status, watched: watched.has(id), tag: state.watchlistTags?.[id] ?? null,
      note: state.watchlistNotes?.[id] ?? "", observationCount: obs.length, reportCount: reports.get(id) ?? 0,
      perceived: getPerceivedAbility(obs, id), readings: [...readings.values()],
      roles: [...roles].map(([role, suitability]) => ({ role, suitability })).sort((a, b) => b.suitability - a.suitability),
      lastSeen: lastSeen ? { season: lastSeen.season, week: lastSeen.week } : null,
      latestNote: notes.at(-1)?.text ?? null, evidenceCount: cards.size,
      lastSource: latestSource.get(id),
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
