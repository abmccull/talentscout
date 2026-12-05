import { currentClubRoleDemand } from "./clubRoleDemand";
import { isClubBlacklisted } from "../network/clubAccess";
import type { GameState, Player, Position, UnsignedYouth } from "../core/types";
import type { GoalkeeperMandate, MandateProspectRole, MandateVacancy, MandateVisit } from "../core/types/goalkeeperMandate";
import { createRNG } from "../rng";
import { getScoutHomeCountry } from "../world/travel";
import { resolveGroundBooking } from "../world/observationGrounds";
import { generateRegionalCohort } from "../youth/generation";
import { getRegionalYouthCountries } from "../youth/regionalIntake";
import { normalizeCountryKey } from "@/lib/country";
import { availableAssessmentFee, MIN_ASSESSMENT_FEE, MAX_ASSESSMENT_FEE } from "./mandateTerms";

const isWinger = (p: Player) => p.position === "LW" || p.position === "RW";
const name = (p: Pick<Player, "firstName" | "lastName">) => p.firstName + " " + p.lastName;

/** A new opening always has both roles in the local football population, irrespective of the owner's decision. */
export function completeOpeningMandatePool(state: GameState): GameState {
  if (
    state.currentWeek !== 1 || state.currentSeason !== 1 || state.scout.primarySpecialization !== "youth" ||
    state.scout.careerPath !== "independent" ||
    state.activeScenarioId
  )
    return state;
  const country = normalizeCountryKey(getScoutHomeCountry(state.scout));
  const profile = country && getRegionalYouthCountries(state)[country];
  if (!profile) return state;
  const domestic = Object.values(state.unsignedYouth).filter(
    (y) =>
      normalizeCountryKey(y.country) === country && !y.sourceLeagueId && !y.placed && !y.retired && !y.player.injured,
  );
  const missing: Position[] = [];
  if (!domestic.some((y) => y.player.position === "GK")) missing.push("GK");
  if (!domestic.some((y) => isWinger(y.player))) missing.push("RW");
  if (!missing.length) return state;
  const regions = Object.values(state.subRegions).filter(
    (r) => normalizeCountryKey(r.countryKey ?? r.country) === country,
  );
  const newcomers = generateRegionalCohort(
    createRNG(state.seed + "/opening-fixture-registration"),
    profile,
    state.currentSeason,
    state.currentWeek,
    regions,
    missing.length,
    1,
    "localFixture",
    undefined,
    missing,
  );
  return {
    ...state,
    unsignedYouth: { ...state.unsignedYouth, ...Object.fromEntries(newcomers.map((y) => [y.id, y])) },
  };
}

export function makeMandateVisit(
  state: GameState,
  mandate: Pick<GoalkeeperMandate, "id" | "clubId" | "country" | "season" | "keeper" | "winger" | "advice">,
  role: MandateProspectRole,
  week: number,
  purpose: MandateVisit["purpose"],
  funded = false,
): MandateVisit {
  const target = (purpose === "trial" ? mandate.advice?.alternative?.prospect : undefined) ?? mandate[role],
    youth = state.unsignedYouth[target.youthId];
  const id = [mandate.id, role, week, purpose].join("/");
  const day = 5;
  const settings = createRNG(id + "/competition");
  const setting = purpose === "trial" ? "academy" : !mandate.keeper.position ? (role === "keeper" ? "grassroots" : "street")
    : role === "keeper" ? settings.pick(["grassroots", "tournament", "academy"] as const)
    : settings.pick(["street", "park", "futsal"] as const);
  const ground = resolveGroundBooking({
    seed: id,
    country: mandate.country,
    season: mandate.season,
    week,
    day,
    setting,
    clubId: purpose === "trial" ? mandate.clubId : undefined,
    subRegionName: youth && state.subRegions[youth.regionId]?.name,
  });
  const pool = Object.values(state.unsignedYouth).filter(
    (y) =>
      y.id !== mandate.keeper.youthId &&
      y.id !== mandate.winger.youthId &&
      y.id !== target.youthId &&
      !y.sourceLeagueId &&
      !y.retired &&
      !y.placed &&
      !y.player.injured &&
      normalizeCountryKey(y.country) === mandate.country &&
      (!youth || Math.abs(y.player.age - youth.player.age) <= 2),
  );
  const rng = createRNG(id + "/teams");
  const local = rng.shuffle(
    pool
      .filter((y) => y.regionId === youth?.regionId)
      .map((y) => y.player.id)
      .sort(),
  );
  // Divide the available local matchday players between simultaneous fixtures.
  const eligible = rng.shuffle(
    pool
      .filter((y) => y.regionId !== youth?.regionId)
      .map((y) => y.player.id)
      .sort(),
  );
  const assigned = (pid: string) => createRNG([mandate.id, week, pid].join("/")).chance(0.5) === (role === "keeper");
  const host =
    purpose === "trial"
      ? (state.clubs[mandate.clubId]?.academyPlayerIds ?? []).filter((pid) => !state.players[pid]?.injured)
      : [];
  const academyPlayers = Object.values(state.clubs)
    .filter((c) => normalizeCountryKey(state.leagues[c.leagueId]?.country) === mandate.country)
    .flatMap((c) => c.academyPlayerIds ?? [])
    .filter((pid) => !!state.players[pid] && !state.players[pid].injured && assigned(pid));
  const roster = [
    ...new Set([
      target.playerId,
      ...host,
      ...local.filter(assigned),
      ...eligible.filter(assigned),
      ...rng.shuffle(academyPlayers.sort()),
    ]),
  ].slice(0, ground.playersPerSide * 2);
  return {
    id,
    sourceId: id + "/" + ground.pitchId,
    playerId: target.playerId,
    role,
    country: mandate.country,
    season: mandate.season,
    week,
    day,
    ground,
    roster,
    purpose,
    funded,
    status: "open",
  };
}

export function makeOpeningGoalkeeperMandate(
  state: GameState,
  vacancy?: MandateVacancy,
): GoalkeeperMandate | undefined {
  if (
    !state.finances ||
    (!vacancy && (state.currentWeek !== 1 || state.currentSeason !== 1 || state.scout.primarySpecialization !== "youth")) ||
    state.scout.careerPath !== "independent" ||
    state.activeScenarioId
  )
    return;
  const client = vacancy && state.clubs[vacancy.clubId];
  if (vacancy && !client) return;
  const country = normalizeCountryKey(client ? state.leagues[client.leagueId]?.country : getScoutHomeCountry(state.scout));
  if (!country) return;
  const locals = Object.values(state.unsignedYouth ?? {})
    .filter(
      (y) =>
        normalizeCountryKey(y.country) === country &&
        !y.sourceLeagueId &&
        !y.retired &&
        !y.placed &&
        !y.player.injured,
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  const rng = createRNG([state.seed, "keeper-mandate", state.currentSeason, state.currentWeek].join("/"));
  const recentlyBooked = vacancy && [state.finances.goalkeeperMandate, ...(state.finances.goalkeeperMandateHistory ?? []).slice(-2)]
    .flatMap(m => m ? [m.keeper.playerId, m.winger.playerId] : []);
  const select = (matches: UnsignedYouth[]) => {
    const fresh = recentlyBooked && matches.filter(y => !recentlyBooked.includes(y.player.id));
    return matches.length ? rng.pick(fresh?.length ? fresh : matches) : undefined;
  };
  const position = vacancy?.position ?? "GK";
  const keeper = select(locals.filter((y) => y.player.position === position));
  const leads = locals.filter(y => vacancy ? y.player.position !== position : isWinger(y.player));
  const winger =
    select(leads.filter((y) => !y.discoveredBy?.includes(state.scout.id))) ?? select(leads);
  const clubs = Object.values(state.clubs)
    .filter(
      (c) =>
        normalizeCountryKey(state.leagues[c.leagueId]?.country) === country &&
        !isClubBlacklisted(state.finances, c.id) && (!vacancy || c.id === vacancy.clubId) &&
        (!!vacancy || c.playerIds.some((pid) => state.players[pid]?.position === position)),
    )
    .sort((a, b) => a.reputation - b.reputation || a.id.localeCompare(b.id));
  if (!keeper || !winger || !clubs.length) return;
  const club = rng.pick(clubs.slice(0, Math.max(1, Math.ceil(clubs.length / 2))));
  const current = club.playerIds
    .map((pid) => state.players[pid])
    .filter((p) => p?.position === position)
    .sort((a, b) => a.contractExpiry - b.contractExpiry || b.age - a.age || a.id.localeCompare(b.id));
  const incumbent = vacancy?.departed ?? current[0];
  const start = state.currentWeek;
  // A sale can require a quick answer. A club planning succession can afford another weekend.
  const leadWeeks = !vacancy || position === "GK" ? 6 : vacancy.departed ? 4 : 7;
  const secondVisit = start + (leadWeeks === 4 ? 2 : leadWeeks === 7 ? 4 : 3);
  const prospect = (y: UnsignedYouth) => ({ playerId: y.player.id, youthId: y.id, name: name(y.player) });
  const fee = rng.nextInt(MIN_ASSESSMENT_FEE / 10, MAX_ASSESSMENT_FEE / 10) * 10;
  const m: GoalkeeperMandate = {
    id: ["goalkeeper-mandate", state.scout.id, state.currentSeason, start, club.id].join("/"),
    country,
    clubId: club.id,
    season: state.currentSeason,
    openingWeek: start,
    roleDemand: currentClubRoleDemand(state,club,position,{season:state.currentSeason,week:start},{season:state.currentSeason,week:start+leadWeeks}),
    deadlineWeek: start + leadWeeks,
    closingWeek: start + 11,
    keeper: { ...prospect(keeper), ...(vacancy && { position }) },
    winger: { ...prospect(winger), ...(vacancy && { position: winger.player.position }) },
    ...(vacancy?.reason && { source: vacancy.reason }),
    ...(vacancy?.briefId && { sourceBriefId: vacancy.briefId }),
    ...(incumbent && { incumbent: { playerId: incumbent.id, name: name(incumbent) } }),
    initialKeeperIds: current.map((p) => p.id),
    academyKeeperIds: (club.academyPlayerIds ?? []).filter((pid) => state.players[pid]?.position === position),
    visits: [],
    status: "offered",
    vacancy: vacancy?.departed ? "departed" : "expected",
    reservedExpenses: 0,
    assessmentFee: vacancy ? Math.min(fee, availableAssessmentFee(club)) : fee,
    history: [],
  };
  m.visits.push(
    makeMandateVisit(state, m, "keeper", start + 1, "fixture", true),
    makeMandateVisit(state, m, "winger", start + 1, "fixture"),
    makeMandateVisit(state, m, "keeper", secondVisit, "fixture", true),
  );
  const furtherClashes = rng
    .shuffle(Array.from({ length: leadWeeks - 1 }, (_, i) => i + 2))
    .slice(0, rng.nextInt(0, 5))
    .map((offset) => start + offset);
  for (const week of furtherClashes) {
    if (week !== secondVisit) m.visits.push(makeMandateVisit(state, m, "keeper", week, "fixture"));
    m.visits.push(makeMandateVisit(state, m, "winger", week, "fixture"));
  }
  m.visits.sort((a, b) => a.week - b.week || a.role.localeCompare(b.role));
  return m;
}
