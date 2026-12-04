import type { Fixture, GameState, Player, Position } from "../core/types";
import type { SeniorScoutingCall } from "../core/types/seniorIntroduction";
import { addGameWeeks, gameDateOrdinal } from "../core/gameDate";
import { getEligibleMatchRoster } from "../match/eligibleRoster";
import { selectStartingXI } from "../core/gameLoop";
import { createLoanSelectionPriorityIndex } from "../world/loans";
import { createRNG } from "../rng";
import { getAttendableFixture } from "../world/fixtures";
import { getScoutHomeCountry, isScoutAbroad } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { seniorVacancyFilled } from "./seniorVacancy";

/** Count a loanee at the position the club recruited them to cover until their loan actually ends. */
export function activeTrialLoanPositions(state: GameState): Map<string, Set<Position>> {
  const result = new Map<string, Set<Position>>();
  const active = new Map((state.activeLoans ?? []).filter(deal => deal.status === "active").map(deal => [deal.id, deal]));
  for (const rec of state.loanRecommendations ?? []) {
    if (!rec.agencyTrial || !rec.loanDealId || rec.status !== "accepted") continue;
    const deal = active.get(rec.loanDealId);
    const player = state.players[rec.playerId];
    if (!deal || deal.playerId !== rec.playerId || deal.loanClubId !== rec.targetClubId
      || deal.parentClubId !== rec.agencyTrial.ownerClubId || !player?.onLoan
      || player.clubId !== rec.targetClubId || !state.clubs[rec.targetClubId]?.playerIds.includes(player.id)) continue;
    const positions = result.get(rec.targetClubId) ?? new Set<Position>();
    positions.add(rec.agencyTrial.position);
    result.set(rec.targetClubId, positions);
  }
  return result;
}

export function seniorCallEvidence(state: GameState, call: SeniorScoutingCall, reportEvidence?: readonly string[]) {
  return Object.values(state.observations ?? {}).find(o => o.scoutId === state.scout.id && o.playerId === call.playerId
    && o.context === "liveMatch" && !!o.matchId && call.fixtureIds.includes(o.matchId) && (!reportEvidence || reportEvidence.includes(o.id)));
}

function eligibleFixtures(state: GameState): Fixture[] {
  const location = normalizeCountryKey(isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout));
  return Object.values(state.fixtures).filter(f => f.week === state.currentWeek && !f.played && f.simulationDetail !== "abstract"
    && normalizeCountryKey(state.leagues[f.leagueId]?.country) === location && !!getAttendableFixture(state, f.id));
}

export function currentSeniorCallFixture(state: GameState, call: SeniorScoutingCall, playerId = call.playerId) {
  const location = normalizeCountryKey(isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout));
  if (call.kind === "openVacancy") {
    const source = state.players[playerId]?.clubId;
    if (!source) return;
    const options = eligibleFixtures(state).filter(f => !state.playedFixtures?.includes(f.id) && (f.homeClubId === source || f.awayClubId === source));
    return options.find(f => call.fixtureIds.includes(f.id)) ?? options[0];
  }
  return call.fixtureIds.map(id => getAttendableFixture(state, id)).find(f =>
    f && !state.playedFixtures?.includes(f.id) && normalizeCountryKey(state.leagues[f.leagueId]?.country) === location);
}

/** Alternate a position-first vacancy with a directed assignment on the local official calendar. */
export function refreshSeniorScoutingCall(state: GameState): GameState {
  const f = state.finances;
  if (!f || state.scout?.careerPath !== "independent" || state.scout.primarySpecialization === "youth" || state.scout.currentClubId || state.activeScenarioId) return state;
  const previous = f.seniorScoutingCall;
  const now = { season: state.currentSeason, week: state.currentWeek };
  const save = (call: SeniorScoutingCall) => ({ ...state, finances: { ...f, seniorScoutingCall: call } });
  if (previous && gameDateOrdinal(now) <= gameDateOrdinal(previous.expires)) {
    if (previous.closed || previous.nominationId) return state;
    const player = state.players[previous.playerId], client = state.clubs[previous.clubId];
    if (!client || (previous.kind !== "openVacancy" && (!player || player.clubId !== previous.sourceClubId || player.onLoan || state.retiredPlayerIds?.includes(player.id))))
      return save({ ...previous, closed: "The player's registration changed." });
    if (seniorVacancyFilled(state, client.id, previous.position, previous.playersAtPosition))
      return save({ ...previous, closed: "The club filled the vacancy." });
    if (!player || player.clubId !== previous.sourceClubId) return state;
    const fixture = eligibleFixtures(state).find(v => v.homeClubId === player.clubId || v.awayClubId === player.clubId);
    return fixture && !previous.fixtureIds.includes(fixture.id) ? save({ ...previous, fixtureIds: [...previous.fixtureIds, fixture.id] }) : state;
  }
  if (previous && !previous.closed && !previous.nominationId) {
    const receipt = previous.id + "/expired";
    if (!state.inbox.some(m => m.id === receipt)) state = { ...state, inbox: [...state.inbox,
      { id: receipt, week: now.week, season: now.season, type: "feedback", title: "First-team call closed",
        body: (state.clubs[previous.clubId]?.name ?? "The director") + " reached the " + previous.position + " deadline without your recommendation.",
        read: false, actionRequired: false }] };
  }
  const fixtures = eligibleFixtures(state);
  if (!fixtures.length) return state;
  const rng = createRNG([state.seed, "first-team-scouting-call", now.season, now.week].join("/"));
  const domesticClubs = [...new Set(fixtures.flatMap(fix => [fix.homeClubId, fix.awayClubId]))];
  const candidates = new Map<Position, { player: Player; fixture: Fixture }[]>();
  for (const fx of rng.shuffle(fixtures)) {
    for (const id of [fx.homeClubId, fx.awayClubId]) {
      for (const p of getEligibleMatchRoster(state.clubs[id], state.players, state.disciplinaryRecords)) {
        if (p.age < 18 || p.age > 25 || p.onLoan || p.contractClubId && p.contractClubId !== id || p.id === previous?.playerId) continue;
        const group = candidates.get(p.position) ?? [];
        group.push({ player: p, fixture: fx });
        candidates.set(p.position, group);
      }
    }
  }
  const liveDepartures = f.pendingMandateVacancies ?? [];
  const loanCover = activeTrialLoanPositions(state);
  const lineups = new Map<string, Set<string>>();
  const loanPriority = createLoanSelectionPriorityIndex(state.activeLoans ?? []);
  const inProjectedLineup = ({ player }: { player: Player }) => {
    let xi = lineups.get(player.clubId);
    if (!xi) {
      xi = new Set(selectStartingXI(state.clubs[player.clubId], state.players, state.disciplinaryRecords,
        loanPriority, state.managerProfiles?.[player.clubId]).map(p => p.id));
      lineups.set(player.clubId, xi);
    }
    return xi.has(player.id);
  };
  const clubs = rng.shuffle(domesticClubs).sort((a, b) =>
    Number(liveDepartures.some(v => v.clubId === b)) - Number(liveDepartures.some(v => v.clubId === a)));
  for (const id of clubs) {
    const club = state.clubs[id];
    if (club.budget <= 0) continue;
    const roster = club.playerIds.map(pid => state.players[pid]).filter(Boolean);
    const opening = liveDepartures.find(v => v.clubId === id);
    const positions = rng.shuffle([...candidates.keys()]).filter(position =>
      (opening && (opening.position ?? "GK") === position) || roster.filter(p => p.position === position).length === 1)
      .sort((a, b) => Number(opening && (opening.position ?? "GK") === b || false) - Number(opening && (opening.position ?? "GK") === a || false));
    for (const position of positions) {
      if (loanCover.get(id)?.has(position) && (!opening || (opening.position ?? "GK") !== position)) continue;
      if (state.loanRecommendations?.some(r => r.targetClubId === id && r.agencyTrial?.position === position && r.status === "pending")) continue;
      if (Object.values(state.seniorIntroductions ?? {}).some(i => i.clubId === id && i.vacancyTrial?.position === position
        && (i.status === "open" || (i.status === "registered" && (!opening || (opening.position ?? "GK") !== position) && club.playerIds.includes(i.playerId)
          && state.players[i.playerId]?.position !== position && state.players[i.playerId]?.secondaryPositions?.includes(position))))) continue;
      const targets = candidates.get(position)!.filter(c => c.player.clubId !== id);
      const available = rng.shuffle(targets).find(inProjectedLineup);
      if (!available) continue;
      const { player, fixture } = available;
      const reason = opening?.departed && (opening.position ?? "GK") === position
        ? club.name + " sold or released " + opening.departed.firstName + " " + opening.departed.lastName
        : club.name + " has one registered first-team player at " + position;
      return save({ id: ["senior-call", id, player.id, now.season, now.week].join("/"), clubId: id,
        kind: previous?.kind === "openVacancy" ? "namedOpinion" : "openVacancy",
        playerId: player.id, sourceClubId: player.clubId, position, opened: now,
        expires: addGameWeeks(state.fixtures, now, 4), fixtureIds: [fixture.id], reason,
        playersAtPosition: roster.filter(p => p.position === position).map(p => p.id) });
    }
  }
  return state;
}
