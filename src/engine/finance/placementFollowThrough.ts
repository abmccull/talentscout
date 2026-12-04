import type { GameDate, GameState } from "../core/types";
import type { SimulatedFixture } from "../core/weekly/types";
import { gameDateOrdinal, getWeekFixtureIds } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { selectPlayerPortfolio, type PlayerPortfolioRow } from "../youth/playerPortfolio";
import type { MinutesConversation } from "./placementRecommendationMemory";
import { registeredAgencyLoans, retainRegisteredAgencyLoans } from "./agencyLoanPlacements";

export type { PlacementFollowThroughBook } from "./placementRecommendationMemory";

export function minutesConversationKey(playerId: string, clubId: string) {
  return JSON.stringify([playerId, clubId]);
}

function latestPlacementDate(state: GameState, playerId: string, clubId: string): GameDate | undefined {
  const dates: GameDate[] = [];
  for (const loan of registeredAgencyLoans(state)) if (loan.playerId === playerId && loan.clubId === clubId) dates.push(loan.signed);
  for (const a of state.finances?.agencyPlacementAgreements ?? []) {
    if (a.playerId === playerId && a.clubId === clubId) dates.push(a.signed);
  }
  for (const a of state.alumniRecords ?? []) {
    if (a.playerId === playerId && a.placedClubId === clubId) dates.push({ season: a.placedSeason, week: a.placedWeek });
  }
  for (const a of state.finances?.placementFeeRecords ?? []) {
    if (a.clubId === clubId && (a.playerId === playerId || state.unsignedYouth?.[a.playerId]?.player.id === playerId)) dates.push(a);
  }
  return dates.sort((a,b) => gameDateOrdinal(b) - gameDateOrdinal(a))[0];
}

/** Only a complete, current run at the placement club can justify a playing-time question. */
export function playingTimeEvidence(state: GameState, row: PlayerPortfolioRow, clubId: string) {
  if (isWeekPlanningLocked(state) || state.scout.careerPath === "club" && state.scout.currentClubId !== clubId
    || !clubId || row.currentClubId !== clubId || row.status === "retired" || !row.placementClubIds.includes(clubId)) return;
  const signed = latestPlacementDate(state, row.playerId, clubId);
  if (!signed) return;
  const recent = row.recent.filter(f => gameDateOrdinal(f) > gameDateOrdinal(signed)).slice(0, 3);
  if (!recent.length || recent.some(f => f.outcome === "unknown" || f.minutes === null)) return;
  const fixtures = recent.map(f => ({ id: f.fixtureId, season: f.season, week: f.week, minutes: f.minutes!, opponent: f.opponentName }));
  const minutes = fixtures.reduce((sum,f) => sum + f.minutes, 0);
  if (minutes > 30 * fixtures.length) return;
  const previous = state.placementFollowThrough?.minutesCalls?.[minutesConversationKey(row.playerId, clubId)];
  if (previous && (state.currentSeason === previous.date.season && state.currentWeek < previous.date.week + 4
    || !fixtures.some(f => gameDateOrdinal(f) > gameDateOrdinal(previous.date)))) return;
  return { fixtures, minutes };
}

export function enquirePlacementMinutes(state: GameState, playerId: string, clubId: string): GameState {
  const player = selectPlayerPortfolio(state).find(p => p.playerId === playerId);
  const evidence = player && playingTimeEvidence(state, player, clubId);
  const club = state.clubs[clubId];
  if (!player || !evidence || !club) return state;
  const profile = state.managerProfiles?.[clubId];
  const speaker = profile?.clubId === clubId && (!club.managerId || profile.managerId === club.managerId)
    ? profile.managerName : undefined;
  const line = evidence.minutes + " senior minutes across " + evidence.fixtures.length + (evidence.fixtures.length === 1 ? " recent fixture." : " recent fixtures.");
  const role = player.status === "academy" ? "He is registered with the academy. These are senior team sheets."
    : evidence.fixtures.every(f => f.minutes === 0) ? "He has yet to get on the pitch in those games."
    : "He had a part in the side, with limited minutes over those games.";
  const reply: MinutesConversation = { playerId, clubId, date: { season: state.currentSeason, week: state.currentWeek },
    speaker: speaker || club.name + " football office", fixtures: evidence.fixtures,
    knownThisWeek: getWeekFixtureIds(state.fixtures, state.currentSeason, state.currentWeek).filter(id => {
      const f = state.fixtures[id];
      return f.played && (f.homeClubId === clubId || f.awayClubId === clubId);
    }),
    detail: line + " " + role + " We’ll send you the next confirmed team-sheet return." };
  const key = minutesConversationKey(playerId,clubId);
  return { ...state, placementFollowThrough: { ...state.placementFollowThrough,
    minutesCalls: { ...state.placementFollowThrough?.minutesCalls, [key]: reply } } };
}

/** A requested return ends on one verified later sheet or a recorded change of club. */
export function settlePlacementMinutesReplies(state: GameState, before?: GameState, fixturesPlayed: readonly SimulatedFixture[] = []): GameState {
  state = retainRegisteredAgencyLoans(state);
  const calls = state.placementFollowThrough?.minutesCalls;
  const awaitingAppearance = Object.values(state.placementFollowThrough?.loans ?? {}).filter(loan =>
    !state.placementFollowThrough?.firstAppearances?.[loan.movementId]
    && state.activeLoans?.some(deal => deal.id === loan.loanDealId && deal.status === "active"));
  if (!awaitingAppearance.length && !Object.values(calls ?? {}).some(c => !c.update)) return state;
  const rows = new Map(selectPlayerPortfolio(state).map(row => [row.playerId, row]));
  const rollover = before && before.currentSeason !== state.currentSeason
    ? new Map(selectPlayerPortfolio({ ...before, fixtures: { ...before.fixtures, ...Object.fromEntries(fixturesPlayed.map(f => [f.id,f])) },
      matchRatings: { ...before.matchRatings, ...Object.fromEntries(fixturesPlayed.filter(f => f.playerRatings).map(f => [f.id,f.playerRatings!])) } })
      .map(row => [row.playerId, row])) : undefined;
  let next = state;
  function sheetsAt(id: string, clubId: string) {
    const row = rows.get(id), past = rollover?.get(id);
    return [...(past?.currentClubId === clubId ? past.recent : []), ...(row?.currentClubId === clubId ? row.recent : [])]
      .sort((a,b) => gameDateOrdinal(a) - gameDateOrdinal(b) || a.fixtureId.localeCompare(b.fixtureId));
  }
  for (const loan of awaitingAppearance) {
    const first = sheetsAt(loan.playerId,loan.clubId).find(f => f.minutes !== null && f.minutes > 0 && gameDateOrdinal(f) > gameDateOrdinal(loan.signed));
    if (first) next = { ...next, placementFollowThrough: { ...next.placementFollowThrough, firstAppearances: {
      ...next.placementFollowThrough?.firstAppearances, [loan.movementId]: { fixtureId: first.fixtureId,
        date: { season: first.season, week: first.week }, minutes: first.minutes!, opponent: first.opponentName },
    } } };
  }
  for (const [key, call] of Object.entries(calls ?? {})) {
    if (call.update) continue;
    const row = rows.get(call.playerId);
    if (!row) continue;
    const now = { season: state.currentSeason, week: state.currentWeek };
    const sheet = sheetsAt(call.playerId,call.clubId).find(f => f.outcome !== "unknown" && f.minutes !== null
      && (gameDateOrdinal(f) > gameDateOrdinal(call.date) || gameDateOrdinal(f) === gameDateOrdinal(call.date)
        && call.knownThisWeek && !call.knownThisWeek.includes(f.fixtureId)));
    const move = state.playerMovementHistory?.find(m => !sheet && m.playerId === call.playerId && m.fromClubId === call.clubId && m.toClubId !== call.clubId
      && row.currentClubId !== call.clubId && gameDateOrdinal(m) >= gameDateOrdinal(call.date) && gameDateOrdinal(m) <= gameDateOrdinal(now));
    if (!sheet && !move) continue;
    const update = sheet ? { date: { season: sheet.season, week: sheet.week }, sourceId: sheet.fixtureId,
      detail: sheet.opponentName + " · " + sheet.minutes + " senior minutes." }
      : { date: { season: move!.season, week: move!.week }, sourceId: move!.id, detail: "Registration changed before another team sheet confirmed his minutes." };
    next = { ...next, placementFollowThrough: { ...next.placementFollowThrough, minutesCalls: {
      ...next.placementFollowThrough?.minutesCalls, [key]: { ...call, update },
    } }, inbox: [...(next.inbox ?? []), { id: "placement-minutes/" + key + "/" + update.sourceId, ...now, type: "feedback" as const,
      title: row.name + " · playing-time update", body: (state.clubs[call.clubId]?.name ?? "The club") + " followed up on your call. " + update.detail,
      relatedEntityType: "agencyAgreement" as const, relatedId: call.playerId, read: false, actionRequired: false }] };
  }
  return next;
}
