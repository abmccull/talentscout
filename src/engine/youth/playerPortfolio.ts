import type { AlumniRecord, Club, Fixture, GameState, Player, PlayerMatchRating, Position } from "@/engine/core/types";
import type { PlayerSeasonHistory } from "@/engine/world/worldHistoryTypes";
import { archivedPlayerSeasonId, readArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import { readSeasonRatings } from "@/engine/players/seasonRatings";
import { getFixtureSeason } from "@/engine/world/fixtures";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { registeredAgencyLoans } from "../finance/agencyLoanPlacements";

export interface PortfolioSeasonStats {
  season: number;
  coverage: "tracked" | "partial" | "unavailable";
  appearances: number | null;
  starts: number | null;
  minutes: number | null;
  goals: number | null;
  assists: number | null;
}

export interface PortfolioFixtureUse {
  fixtureId: string;
  season: number;
  week: number;
  opponentName: string;
  outcome: "started" | "substitute" | "played" | "unused" | "unregistered" | "unknown";
  minutes: number | null;
}

export interface PlayerPortfolioRow {
  playerId: string;
  name: string;
  position?: Position;
  age?: number;
  currentClubId?: string;
  currentClubName?: string;
  loanParentName?: string;
  status: "firstTeam" | "academy" | "loaned" | "unattached" | "retired" | "unknown";
  placementClubIds: string[];
  hasAlumniRecord: boolean;
  hasFeeRecord: boolean;
  current: PortfolioSeasonStats;
  history: PortfolioSeasonStats[];
  recent: PortfolioFixtureUse[];
}

type Side = "home" | "away";
type RegistrationChange = { week: number; fromClubId?: string; toClubId?: string; ownershipOnly?: boolean };
interface Subject {
  placements: Array<{season: number; week: number; clubId: string}>;
  alumni: AlumniRecord[];
  hasFeeRecord: boolean;
  changes: RegistrationChange[];
  archive: Map<number, PlayerSeasonHistory>;
}
interface Sheet {
  fixture: Fixture;
  ratings: Record<string, PlayerMatchRating>;
  complete: Record<Side, boolean>;
}

const count = (value: number | undefined) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

function readSubjects(state: GameState) {
  const subjects = new Map<string, Subject>();
  function subject(id: string) {
    const playerId = state.unsignedYouth?.[id]?.player.id ?? id;
    let row = subjects.get(playerId);
    if (!row) {
      row = { placements: [], alumni: [], hasFeeRecord: false, changes: [], archive: new Map() };
      subjects.set(playerId, row);
    }
    return row;
  }
  for (const item of state.alumniRecords ?? []) {
    const row = subject(item.playerId);
    row.alumni.push(item);
    row.placements.push({ season: item.placedSeason, week: item.placedWeek, clubId: item.placedClubId });
  }
  for (const item of state.finances?.placementFeeRecords ?? []) {
    const row = subject(item.playerId);
    row.hasFeeRecord = true;
    row.placements.push({ season: item.season, week: item.week, clubId: item.clubId });
  }
  for (const agreement of state.finances?.agencyPlacementAgreements ?? []) {
    const row = subject(agreement.playerId);
    row.placements.push({ ...agreement.signed, clubId: agreement.clubId });
  }
  for (const loan of registeredAgencyLoans(state)) {
    subject(loan.playerId).placements.push({ ...loan.signed, clubId: loan.clubId });
  }
  if (!subjects.size) return subjects;
  for (const event of state.playerMovementHistory ?? []) {
    if (event.season === state.currentSeason && event.week > 0 && event.week <= state.currentWeek
      && event.type !== "contractRenewal" && event.fromClubId !== event.toClubId) {
      subjects.get(event.playerId)?.changes.push({ week: event.week, fromClubId: event.fromClubId, toClubId: event.toClubId,
        ownershipOnly: event.type === "loanBuyOption" });
    }
  }
  for (const year of state.worldHistory?.seasons ?? []) {
    if (year.season >= state.currentSeason) continue;
    for (const row of year.players ?? []) {
      subjects.get(archivedPlayerSeasonId(row))?.archive.set(year.season, readArchivedPlayerSeason(row));
    }
  }
  return subjects;
}

function usableRow(rating: PlayerMatchRating | undefined, playerId: string, fixtureId: string) {
  return rating?.playerId === playerId && rating.fixtureId === fixtureId
    && (rating.fixtureSide === "home" || rating.fixtureSide === "away")
    && count(rating.minutesPlayed) !== null && rating.minutesPlayed! <= 120;
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function indexSeason(state: GameState, subjects: ReadonlyMap<string, Subject>) {
  const byClub = new Map<string, Sheet[]>();
  const byPlayer = new Map<string, Sheet[]>();
  for (const [id, fixture] of Object.entries(state.fixtures ?? {})) {
    if (fixture.id !== id || !fixture.played || getFixtureSeason(fixture) !== state.currentSeason
      || !Number.isInteger(fixture.week) || fixture.week < 1 || fixture.week > state.currentWeek
      || !fixture.homeClubId || !fixture.awayClubId || fixture.homeClubId === fixture.awayClubId) continue;
    const ratings = state.matchRatings?.[id] ?? {};
    const sheet: Sheet = { fixture, ratings, complete: { home: false, away: false } };
    const starters = { home: 0, away: 0 };
    const teamMinutes = { home: 0, away: 0 };
    const sound = { home: true, away: true };
    for (const [playerId, rating] of Object.entries(ratings)) {
      if (subjects.has(playerId)) append(byPlayer, playerId, sheet);
      const side = rating?.fixtureSide;
      if (side !== "home" && side !== "away") {
        sound.home = sound.away = false;
      } else if (!usableRow(rating, playerId, id)) {
        sound[side] = false;
      } else {
        teamMinutes[side] += rating.minutesPlayed!;
        if (rating.started && rating.minutesPlayed! > 0) starters[side]++;
      }
    }
    // An omitted substitute still leaves eleven starters. Require the full side's 90 minutes
    // before inferring non-use. Depleted or dismissed sides can still prove named appearances.
    sheet.complete.home = sound.home && starters.home === 11 && teamMinutes.home === 11 * 90;
    sheet.complete.away = sound.away && starters.away === 11 && teamMinutes.away === 11 * 90;
    append(byClub, fixture.homeClubId, sheet);
    append(byClub, fixture.awayClubId, sheet);
  }
  return { byClub, byPlayer };
}

function historyFor(subject: Subject, player: Player | undefined, currentSeason: number): PortfolioSeasonStats[] {
  const seasons = new Map<number, PortfolioSeasonStats>();
  // Dossier totals are persisted even for players omitted from the bounded world archive.
  for (const past of readSeasonRatings(player)) {
    if (count(past.appearances) === null || past.appearances <= 0) continue;
    seasons.set(past.season, { season: past.season, coverage: "partial", appearances: past.appearances,
      starts: null, minutes: count(past.minutesPlayed), goals: count(past.goals), assists: count(past.assists) });
  }
  for (const record of subject.alumni) {
    for (const past of record.seasonStats ?? []) {
      if (past.source !== "canonicalCompetition") continue;
      seasons.set(past.season, { season: past.season, coverage: "partial", appearances: count(past.appearances),
        starts: null, minutes: count(past.minutesPlayed), goals: count(past.goals), assists: count(past.assists) });
    }
  }
  for (const [season, player] of subject.archive) {
    const stats = player.performance;
    if (!stats) continue;
    const minutes = count(stats.minutesPlayed);
    seasons.set(season, { season, coverage: minutes === null ? "partial" : "tracked",
      appearances: count(stats.appearances), starts: count(stats.starts), minutes,
      goals: count(stats.goals), assists: count(stats.assists) });
  }
  return [...seasons.values()].filter(year => year.season > 0 && year.season < currentSeason).sort((a, b) => b.season - a.season);
}

/** Completed, side-attributed performances count across all clubs; absences require a club registration window. */
function readSeason(state: GameState, playerId: string, subject: Subject, currentClubId: string | undefined,
  index: ReturnType<typeof indexSeason>) {
  const events = [...subject.changes];
  for (const placement of subject.placements) {
    if (placement.season === state.currentSeason && placement.week > 0 && placement.week <= state.currentWeek
      && !events.some(event => event.week === placement.week && event.toClubId === placement.clubId)) {
      events.push({ week: placement.week, toClubId: placement.clubId });
    }
  }
  const changes = events.filter(event => !event.ownershipOnly).sort((a, b) => a.week - b.week);
  // On a transfer week the order of fixture and registration is unknown. Only direct minutes can speak for it.
  const relevant = new Map<Sheet, string | undefined>();
  for (const sheet of index.byPlayer.get(playerId) ?? []) relevant.set(sheet, undefined);
  const addSpell = (clubId: string | undefined, start: number, end: number) => {
    if (!clubId) return;
    for (const sheet of index.byClub.get(clubId) ?? []) {
      if (sheet.fixture.week > start && sheet.fixture.week < end) relevant.set(sheet, clubId);
    }
  };
  for (const [i, change] of changes.entries()) {
    addSpell(i === 0 ? change.fromClubId : changes[i - 1].toClubId, changes[i - 1]?.week ?? 0, change.week);
  }
  const arrival = changes.at(-1)?.week ?? 0;
  addSpell(currentClubId, arrival, Infinity);
  let appearances = 0, starts = 0, minutes = 0, goals = 0, assists = 0;
  let unknownStart = false, unknownMinutes = false, unknownGoals = false, unknownAssists = false;
  let incomplete = false, hasFacts = false;
  const recent: PortfolioFixtureUse[] = [];
  for (const [sheet, registeredClubId] of relevant) {
    const { fixture } = sheet;
    const rating = sheet.ratings[playerId];
    const side = registeredClubId === fixture.homeClubId ? "home" : registeredClubId === fixture.awayClubId ? "away" : undefined;
    const recorded = rating?.playerId === playerId && rating.fixtureId === fixture.id;
    const cupList = registeredClubId && fixture.continentalHostCountry
      ? state.continentalCompetitions?.find(c => c.id === fixture.leagueId)?.squads[registeredClubId] : undefined;
    const namedSide = rating?.fixtureSide === "home" || rating?.fixtureSide === "away";
    const sideMatches = namedSide && (!side || rating.fixtureSide === side);
    const validMinutes = count(rating?.minutesPlayed);
    const participated = rating?.minutesPlayed === undefined ? rating?.started === true
      : validMinutes !== null && validMinutes > 0 && validMinutes <= 120;
    let outcome: PortfolioFixtureUse["outcome"] = "unknown";
    let usedMinutes: number | null = null;
    if (recorded && participated && (!namedSide || sideMatches)) {
      // A named start establishes participation even on legacy returns missing clock or team.
      // It cannot assign an appearance to the current club unless the recorded side matches.
      if (sideMatches) {
        usedMinutes = validMinutes;
        outcome = rating.started === true ? "started" : rating.started === false ? "substitute" : "played";
      }
      hasFacts = true;
      appearances++;
      if (validMinutes === null) unknownMinutes = true;
      else minutes += validMinutes;
      if (rating.started === true) starts++;
      if (rating.started === undefined) unknownStart = true;
      const goalCount = rating.stats && count(rating.stats.goals ?? 0);
      const assistCount = rating.stats && count(rating.stats.assists ?? 0);
      goals += goalCount ?? 0;
      assists += assistCount ?? 0;
      if (goalCount == null) unknownGoals = true;
      if (assistCount == null) unknownAssists = true;
    } else if (!rating && cupList && !cupList.includes(playerId)) {
      outcome = "unregistered";
      usedMinutes = 0;
    } else if ((recorded && sideMatches && rating.minutesPlayed === 0 && rating.started === false)
      || (!rating && side && sheet.complete[side])) {
      outcome = "unused";
      usedMinutes = 0;
    }
    if (outcome === "unknown") incomplete = true;
    else hasFacts = true;
    const playedFor = recorded && sideMatches && (rating.fixtureSide === "home" ? fixture.homeClubId : fixture.awayClubId);
    if (currentClubId && (registeredClubId === currentClubId || playedFor === currentClubId) && fixture.week >= arrival) {
      const opponent = currentClubId === fixture.homeClubId ? fixture.awayClubId : fixture.homeClubId;
      recent.push({ fixtureId: fixture.id, season: state.currentSeason, week: fixture.week,
        opponentName: state.clubs[opponent]?.name ?? "Unknown opponent", minutes: usedMinutes, outcome });
    }
  }
  const current: PortfolioSeasonStats = {
    season: state.currentSeason, coverage: !hasFacts ? "unavailable" :
      incomplete || unknownStart || unknownMinutes || unknownGoals || unknownAssists ? "partial" : "tracked",
    appearances: hasFacts ? appearances : null, minutes: hasFacts && !unknownMinutes ? minutes : null,
    starts: hasFacts && !unknownStart ? starts : null, goals: hasFacts && !unknownGoals ? goals : null,
    assists: hasFacts && !unknownAssists ? assists : null,
  };
  recent.sort((a, b) => b.week - a.week || a.fixtureId.localeCompare(b.fixtureId));
  return { current, recent: recent.slice(0, 5) };
}

function registrationStatus(player: Player | undefined, club: Club | undefined, isRetired: boolean,
  loanParent?: string): PlayerPortfolioRow["status"] {
  if (isRetired) return "retired";
  if (!player) return "unknown";
  if (player.clubId && loanParent && loanParent !== player.clubId) return "loaned";
  if (!player.clubId && !player.contractClubId) return "unattached";
  if (club?.playerIds.includes(player.id)) return "firstTeam";
  if (club?.academyPlayerIds?.includes(player.id)) return "academy";
  return "unknown";
}

export function selectPlayerPortfolio(state: GameState): PlayerPortfolioRow[] {
  const subjects = readSubjects(state);
  if (!subjects.size) return [];
  const index = indexSeason(state, subjects);
  const retired = new Set(state.retiredPlayerIds ?? []);
  const result: PlayerPortfolioRow[] = [];
  for (const [playerId, subject] of subjects) {
    const entity = resolvePlayerEntity({ players: state.players ?? {}, retiredPlayers: state.retiredPlayers,
      unsignedYouth: state.unsignedYouth ?? {} }, playerId);
    const player = entity?.player;
    const latest = [...subject.archive.entries()].sort(([a], [b]) => b - a)[0]?.[1];
    const isRetired = retired.has(playerId) || Boolean(entity?.isRetired)
      || (!player && (latest?.status === "retired" || latest?.status === "exitedFootball"));
    const clubId = !isRetired && player?.clubId || undefined;
    const club = clubId ? state.clubs[clubId] : undefined;
    const loanParent = player?.loanParentClubId ?? (player?.onLoan ? player.contractClubId : undefined);
    const status = registrationStatus(player, club, isRetired, loanParent);
    const name = [player?.firstName ?? latest?.firstName, player?.lastName ?? latest?.lastName].filter(Boolean).join(" ")
      || state.playerPortraits?.reservations["person:v1:" + playerId]?.displayName || "Unknown player";
    result.push({ playerId, name, age: player && !isRetired ? player.age : undefined,
      position: player?.position ?? latest?.position, currentClubId: clubId, currentClubName: club?.name, status,
      loanParentName: status === "loaned" && loanParent ? state.clubs[loanParent]?.name : undefined,
      hasAlumniRecord: subject.alumni.length > 0, hasFeeRecord: subject.hasFeeRecord,
      placementClubIds: [...new Set(subject.placements.map(p => p.clubId).filter(Boolean))],
      history: historyFor(subject, player, state.currentSeason),
      ...readSeason(state, playerId, subject, clubId, index) });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name) || a.playerId.localeCompare(b.playerId));
}
