import { isClubBlacklisted } from "../network/clubAccess";
import type { Club, GameState, Position } from "../core/types";
import type { GoalkeeperMandate, MandateVacancy, PendingMandateVacancy } from "../core/types/goalkeeperMandate";
import { getSeasonLength } from "../core/gameDate";
import { createRNG } from "../rng";
import { getScoutHomeCountry } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { makeOpeningGoalkeeperMandate } from "./goalkeeperMandateOffer";
import { availableAssessmentFee, MIN_ASSESSMENT_FEE } from "./mandateTerms";

function markets(state: GameState) {
  const trials = (state.finances?.territoryTrials ?? []).filter(t => !t.withdrawn && t.started.season === state.currentSeason && t.throughWeek >= state.currentWeek);
  return new Set([getScoutHomeCountry(state.scout), ...(state.finances?.satelliteOffices ?? []).map(o => o.region), ...trials.map(t => t.country)]
    .map(normalizeCountryKey));
}

function recordQueue(state: GameState, queue: PendingMandateVacancy[]): GameState {
  const keeper = queue.find(v => (v.position ?? "GK") === "GK" && v.departed);
  return { ...state, finances: { ...state.finances!, pendingMandateVacancies: queue,
    pendingGoalkeeperVacancy: keeper?.departed ? { clubId: keeper.clubId, movementId: keeper.movementId,
      season: keeper.season, departed: keeper.departed, remainingKeeperIds: keeper.remainingKeeperIds } : undefined } };
}

/** Capture completed squad moves even while another club has first call. Recheck the actual vacancy before offering it. */
export function collectMandateVacancies(before: GameState, state: GameState): GameState {
  const f = state.finances;
  if (!f || state.scout?.careerPath !== "independent" || state.activeScenarioId) return state;
  const prior: PendingMandateVacancy[] = f.pendingMandateVacancies ?? (f.pendingGoalkeeperVacancy ? [f.pendingGoalkeeperVacancy] : []);
  const coverage = markets(state);
  const inMarket = (club: Club | undefined) => club && !isClubBlacklisted(f, club.id) && coverage.has(normalizeCountryKey(state.leagues[club.leagueId]?.country));
  const queue = prior.filter((v: PendingMandateVacancy) => {
    const club = state.clubs[v.clubId];
    return inMarket(club) && state.currentSeason <= v.season + 1 &&
      !club.playerIds.some(id => state.players[id]?.position === (v.position ?? "GK") && !v.remainingKeeperIds.includes(id));
  });
  for (const e of state.playerMovementHistory ?? []) {
    if (e.season !== before.currentSeason || e.week !== before.currentWeek || !e.fromClubId ||
      (e.type !== "permanentTransfer" && e.type !== "release")) continue;
    const club = state.clubs[e.fromClubId], player = before.players[e.playerId];
    if (!inMarket(club) || !player || !before.clubs[e.fromClubId]?.playerIds.includes(player.id) || club.playerIds.includes(player.id)
      || queue.some(v => v.movementId === e.id)) continue;
    const remaining = club.playerIds.filter(id => state.players[id]?.position === player.position);
    // A contemporaneous signing or promotion already answered this departure.
    if (remaining.some(id => !before.clubs[club.id].playerIds.includes(id))) continue;
    const priorForPosition = queue.findIndex((v: PendingMandateVacancy) => v.clubId === club.id && (v.position ?? "GK") === player.position);
    if (priorForPosition >= 0) queue.splice(priorForPosition, 1);
    queue.push({ clubId: club.id, movementId: e.id, season: before.currentSeason, position: player.position,
      departed: { id: player.id, firstName: player.firstName, lastName: player.lastName }, remainingKeeperIds: remaining });
  }
  if (queue.length === prior.length && queue.every((v, i) => prior[i] === v)) return state;
  return recordQueue(state, queue);
}

/** Find an advertised academy brief or a club visibly relying on one player at the position. */
function publicMandate(state: GameState, positions: Map<string, Set<Position>>, previous?: GoalkeeperMandate): MandateVacancy | undefined {
  const coverage = markets(state);
  const clubs = Object.values(state.clubs ?? {}).filter(club => !isClubBlacklisted(state.finances, club.id) && coverage.has(normalizeCountryKey(state.leagues[club.leagueId]?.country))
    && availableAssessmentFee(club) >= MIN_ASSESSMENT_FEE).sort((a,b) => a.id.localeCompare(b.id));
  const rng = createRNG([state.seed, "agency-demand", state.currentSeason, state.currentWeek].join("/"));
  const callback = previous?.callback && state.currentSeason > previous.season;
  const ordered = rng.shuffle(clubs).sort((a,b) => callback
    ? Number(b.id === previous.clubId) - Number(a.id === previous.clubId)
    : Number(a.id === previous?.clubId) - Number(b.id === previous?.clubId));
  const briefs = Object.values(state.youthRecruitmentBriefs ?? {}).filter(b => b.status === "open"
    && (b.expiresSeason > state.currentSeason || (b.expiresSeason === state.currentSeason && b.expiresWeek > state.currentWeek)));
  for (const club of ordered) {
    const local = positions.get(normalizeCountryKey(state.leagues[club.leagueId]?.country) ?? "");
    if (!local || local.size < 2) continue;
    const roster = club.playerIds.map(id => state.players[id]).filter(Boolean);
    const counts = new Map<Position, number>();
    for (const p of roster) counts.set(p.position, (counts.get(p.position) ?? 0) + 1);
    const brief = briefs.find(b => b.clubId === club.id && b.requiredPositions.length);
    const requested = (brief?.requiredPositions ?? []).filter(p => local.has(p));
    const thin = [...counts.entries()].filter(([p, n]) => n === 1 && local.has(p)).map(([p]) => p);
    const options = requested.length ? requested : thin;
    if (options.length) return { clubId: club.id, position: rng.pick(options), briefId: requested.length ? brief?.id : undefined,
      reason: callback && club.id === previous.clubId ? "callback" : "depth" };
  }
}

export function offerNextMandate(state: GameState, previous?: GoalkeeperMandate): GameState {
  const f = state.finances;
  if (!f || state.scout?.careerPath !== "independent" || state.activeScenarioId ||
    (previous && state.currentSeason === previous.season && state.currentWeek < previous.closingWeek + 4) ||
    state.currentWeek + 11 > getSeasonLength(state.fixtures, state.currentSeason)) return state;
  const queue: PendingMandateVacancy[] = f.pendingMandateVacancies ?? (f.pendingGoalkeeperVacancy ? [f.pendingGoalkeeperVacancy] : []);
  const positions = new Map<string, Set<Position>>();
  for (const youth of Object.values(state.unsignedYouth ?? {})) {
    const country = normalizeCountryKey(youth.country);
    if (!country || youth.placed || youth.retired || youth.sourceLeagueId || youth.player.injured) continue;
    const local = positions.get(country) ?? new Set<Position>();
    local.add(youth.player.position);
    positions.set(country, local);
  }
  const request = queue.find(v => {
    const club = state.clubs[v.clubId];
    const local = club && positions.get(normalizeCountryKey(state.leagues[club.leagueId]?.country) ?? "");
    return !isClubBlacklisted(f, v.clubId) && local && local.size >= 2 && local.has(v.position ?? "GK") && availableAssessmentFee(club) >= MIN_ASSESSMENT_FEE;
  });
  const vacancy = request ?? publicMandate(state, positions, previous);
  if (!vacancy) return state;
  const mandate = makeOpeningGoalkeeperMandate(state, vacancy);
  if (!mandate) return state;
  const remaining = request ? queue.filter(v => v.movementId !== request.movementId) : queue;
  const next = recordQueue(state, remaining);
  return { ...next, finances: { ...next.finances!, goalkeeperMandate: mandate,
    goalkeeperMandateHistory: previous ? [...(f.goalkeeperMandateHistory ?? []), previous].slice(-12) : f.goalkeeperMandateHistory } };
}
