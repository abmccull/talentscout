import type { GameDate, GameState, Player, Position, ScoutReport } from "../core/types";
import { gameDateOrdinal, gameWeeksBetween } from "../core/gameDate";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { indexLatestPlayerReports } from "./reportAccountability";
import { buildPlayerMovementPresentation } from "../transfers/presentation";

interface Pass {
  id: string;
  at: GameDate;
  note: string;
  report?: ScoutReport;
  journalId?: string;
  position?: Position;
}

export interface ReturningProspect {
  playerId: string;
  name: string;
  pass: Pass;
  signal: GameDate & { id: string; changeKey: string; source: string; description: string };
}

function careerDate(state: GameState): GameDate {
  return { season: state.currentSeason, week: state.currentWeek };
}

/** The most recent team sheet that was already on record when the scout made the call. */
function positionOnRecord(state: GameState, player: Player | undefined, at: GameDate, report?: ScoutReport): Position | undefined {
  if (!player) return;
  const cited: { date: number; position: Position }[] = [];
  const read = (fixtureId: string, date: GameDate) => {
    const record = state.matchRatings?.[fixtureId]?.[player.id];
    if (record?.fixturePosition && (record.minutesPlayed ?? 0) > 0 && gameDateOrdinal(date) <= gameDateOrdinal(at)) {
      cited.push({ date: gameDateOrdinal(date), position: record.fixturePosition });
    }
  };
  for (const obsId of report?.evidenceObservationIds ?? []) {
    const obs = state.observations?.[obsId];
    if (obs?.matchId && obs.scoutId === state.scout.id && obs.playerId === player.id) read(obs.matchId, obs);
  }
  if (!cited.length) for (const game of player.recentMatchRatings ?? []) {
    if (!report || gameDateOrdinal(game) < gameDateOrdinal(at)) read(game.fixtureId, game);
  }
  return cited.sort((a, b) => b.date - a.date)[0]?.position;
}

/** Called at filing time, while the scout still knows the player's position in this role. */
export function positionWhenPassing(state: GameState, player: Player, report?: ScoutReport): Position {
  return positionOnRecord(state, player, careerDate(state), report) ?? player.position;
}

/** Preserve the actual private note and most recent identified passage at the moment of a quick pass. */
export function snapshotProspectPass(state: GameState, playerId: string): GameState {
  const at = careerDate(state);
  const journal = Object.values(state.reflectionJournal ?? {})
    .filter(entry => gameDateOrdinal(entry) <= gameDateOrdinal(at)
      && entry.eyeTestMarks?.some(mark => mark.playerId === playerId && !mark.contextual))
    .sort((a, b) => gameDateOrdinal(b) - gameDateOrdinal(a) || b.createdAt - a.createdAt)[0];
  const note = state.watchlistNotes?.[playerId]?.trim();
  const player = resolvePlayerEntity(state, playerId)?.player;
  const position = player && positionWhenPassing(state, player);
  const priorReportId = indexLatestPlayerReports(Object.values(state.reports ?? {}), state.scout.id).get(playerId)?.id;
  return { ...state, prospectPassBook: { ...state.prospectPassBook, [playerId]: {
    passed: { ...at, position, priorReportId, ...(note && { note }), ...(journal && { journalId: journal.id }) },
  } } };
}

function currentPasses(state: GameState): Map<string, Pass> {
  const now = gameDateOrdinal(careerDate(state));
  const latest = indexLatestPlayerReports(Object.values(state.reports ?? {}).filter(r =>
    gameDateOrdinal({ season: r.submittedSeason, week: r.submittedWeek }) <= now), state.scout.id);
  const passes = new Map<string, Pass>();
  for (const [playerId, report] of latest) {
    if ((report.recommendedAction ?? report.evidenceAssessment?.recommendation ?? report.decisionReceipt?.action) !== "pass") continue;
    passes.set(playerId, { id: report.id, at: { season: report.submittedSeason, week: report.submittedWeek },
      report, position: report.positionAtPass ?? positionOnRecord(state, state.players[playerId], { season: report.submittedSeason, week: report.submittedWeek }, report),
      note: report.decisionReceipt?.summary || report.summary || "You recommended passing." });
  }
  for (const [playerId, row] of Object.entries(state.prospectPassBook ?? {})) {
    const at = row.passed;
    if (!at || state.watchlistTags?.[playerId] !== "passedForNow" || gameDateOrdinal(at) > now) continue;
    const report = latest.get(playerId);
    if (report && report.id !== at.priorReportId && gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) >= gameDateOrdinal(at)) continue;
    if (at.priorReportId && passes.get(playerId)?.id === at.priorReportId && !at.note) continue;
    passes.set(playerId, { id: `book:${playerId}:${at.season}:${at.week}`, at, journalId: at.journalId, position: at.position,
      note: at.note || "You marked this player as passed for now." });
  }
  for (const [playerId, pass] of passes) {
    const handled = state.prospectPassBook?.[playerId]?.handled;
    if (handled?.passId === pass.id && handled.choice === "track") passes.delete(playerId);
  }
  return passes;
}

/** One short-lived invitation. Its sources are the scout's own judgment, public football records and delivered news. */
export function returningProspect(state: GameState): ReturningProspect | undefined {
  if (state.activeScenarioId) return;
  const now = careerDate(state);
  if (Object.values(state.prospectPassBook ?? {}).some(row => row.handled && gameDateOrdinal(row.handled) === gameDateOrdinal(now))) return;
  const passes = currentPasses(state);
  if (!passes.size) return;
  const players = new Map<string, Player>();
  for (const id of passes.keys()) {
    if (state.players[id]) players.set(id, state.players[id]);
  }
  if (players.size < passes.size) {
    for (const youth of Object.values(state.unsignedYouth ?? {})) {
      if (passes.has(youth.player.id) && !youth.retired && !youth.placed) players.set(youth.player.id, youth.player);
    }
  }
  const retired = new Set(state.retiredPlayerIds ?? []);
  const lastWatch = new Map<string, number>();
  for (const obs of Object.values(state.observations ?? {})) {
    if (passes.has(obs.playerId) && obs.scoutId === state.scout.id && gameDateOrdinal(obs) <= gameDateOrdinal(now)) {
      lastWatch.set(obs.playerId, Math.max(lastWatch.get(obs.playerId) ?? 0, gameDateOrdinal(obs)));
    }
  }
  const choices: ReturningProspect[] = [];
  const consider = (id: string, signal: ReturningProspect["signal"]) => {
    const pass = passes.get(id), player = players.get(id);
    if (!pass || !player || retired.has(id) || gameDateOrdinal(signal) <= gameDateOrdinal(pass.at)
      || gameDateOrdinal(signal) > gameDateOrdinal(now) || gameWeeksBetween(state.fixtures, signal, now) > 6) return;
    if ((lastWatch.get(id) ?? 0) > gameDateOrdinal(signal)) return;
    const handled = state.prospectPassBook?.[id]?.handled;
    if (handled?.passId === pass.id && (handled.changeKey === signal.changeKey || gameDateOrdinal(signal) <= gameDateOrdinal(handled))) return;
    choices.push({ playerId: id, name: [player.firstName, player.lastName].join(" "), pass, signal });
  };
  const publishedClub = (id?: string) => {
    const club = id && state.clubs[id];
    const league = club && state.leagues[club.leagueId];
    return club && league && league.coverageTier !== "contactOnly" ? club : undefined;
  };
  for (const move of state.playerMovementHistory ?? []) {
    if (!passes.has(move.playerId) || ["contractRenewal", "retirement", "footballExit"].includes(move.type)) continue;
    const player = players.get(move.playerId);
    if (!player || (move.toClubId ? player.clubId !== move.toClubId : !!player.clubId)) continue;
    if (!publishedClub(move.toClubId) && !publishedClub(move.fromClubId)) continue;
    const news = buildPlayerMovementPresentation({ movement: move, resolveClubName: id => id ? state.clubs[id]?.name : undefined });
    consider(player.id, { season: move.season, week: move.week, id: move.id, changeKey: move.id, source: "Registration news", description: news.summary });
  }
  for (const [id, player] of players) {
    const club = publishedClub(player.clubId);
    const previousPosition = passes.get(id)?.position;
    if (!club || !previousPosition) continue;
    for (const game of player.recentMatchRatings ?? []) {
      const row = state.matchRatings?.[game.fixtureId]?.[id];
      const fixture = state.fixtures?.[game.fixtureId];
      if (!fixture?.played || !row?.started || !row.fixturePosition || row.fixturePosition === previousPosition || (row.minutesPlayed ?? 0) <= 0) continue;
      const side = row.fixtureSide === "home" ? fixture.homeClubId : row.fixtureSide === "away" ? fixture.awayClubId : undefined;
      if (side !== club.id) continue;
      consider(id, { season: game.season, week: game.week, id: game.fixtureId, changeKey: `position:${club.id}:${row.fixturePosition}`, source: "Match team sheet",
        description: `${club.name} started him at ${row.fixturePosition}. Your earlier record had him at ${previousPosition}.` });
    }
  }
  for (const message of state.inbox ?? []) {
    if (message.relatedEntityType === "player" && message.relatedId && message.id.startsWith("rival-youth-pressure-")
      && !state.players[message.relatedId]) {
      consider(message.relatedId, { season: message.season, week: message.week, id: message.id, changeKey: "rivalInterest", source: "From your inbox", description: message.body });
    }
  }
  return choices.sort((a, b) => gameDateOrdinal(b.signal) - gameDateOrdinal(a.signal)
    || a.signal.id.localeCompare(b.signal.id) || a.playerId.localeCompare(b.playerId))[0];
}

/** A known coach can call about a newly published selection. Persist the call once, including across inbox pruning. */
export function recordReturningProspectCall(state: GameState, completed: GameDate): GameState {
  const coaches = Object.values(state.contacts ?? {}).filter(c => c.relationship > 0
    && (c.type === "academyCoach" || c.type === "clubStaff" || c.type === "academyDirector"));
  if (!coaches.length) return state;
  const lead = returningProspect(state);
  if (!lead || lead.signal.source !== "Match team sheet" || gameDateOrdinal(lead.signal) !== gameDateOrdinal(completed)
    || state.prospectPassBook?.[lead.playerId]?.callbackPassId === lead.pass.id) return state;
  const club = state.clubs[state.players[lead.playerId]?.clubId];
  const coach = club && coaches.filter(c => c.organization === club.name || c.organization === club.shortName)
    .sort((a, b) => b.relationship - a.relationship || a.id.localeCompare(b.id))[0];
  if (!coach) return state;
  const id = `prospect-return:${lead.pass.id}:${lead.playerId}`;
  if (state.inbox.some(message => message.id === id)) return state;
  return { ...state, prospectPassBook: { ...state.prospectPassBook, [lead.playerId]: {
    ...state.prospectPassBook?.[lead.playerId], callbackPassId: lead.pass.id,
  } }, inbox: [...state.inbox, { ...careerDate(state), id, type: "feedback", read: false, actionRequired: false,
    title: `${coach.name} called about ${lead.name}`,
    body: `${coach.name} at ${club.name} asks you to take another look. ${lead.signal.description} You passed in S${lead.pass.at.season} W${lead.pass.at.week}.`,
    relatedId: lead.playerId, relatedEntityType: "player" }] };
}

export function acknowledgeProspectReturn(state: GameState, playerId: string, signalId: string, choice: "stand" | "track"): GameState {
  const lead = returningProspect(state);
  if (!lead || lead.playerId !== playerId || lead.signal.id !== signalId) return state;
  return { ...state, prospectPassBook: { ...state.prospectPassBook, [playerId]: {
    ...state.prospectPassBook?.[playerId], handled: { ...careerDate(state), passId: lead.pass.id, changeKey: lead.signal.changeKey, choice },
  } } };
}
