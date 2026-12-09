import type { Club, Fixture, GameState, Player } from "../core/types";
import { listRegisteredAtClub } from "../match/eligibleRoster";
import { createRNG } from "../rng";
import { fixtureWeather, generateSeasonFixtures } from "./fixtures";
import { readArchivedClubSeason } from "./archivedSeasonSnapshots";
import { getContinentId, getScoutHomeCountry, isScoutAbroad } from "./travel";
import { normalizeCountryKey } from "@/lib/country";

const names = {
  europe: "European Club Shield", southamerica: "South American Club Shield",
  northamerica: "North American Club Shield", africa: "African Club Shield",
  asia: "Asian Club Shield", oceania: "Oceanian Club Shield",
};
export interface ContinentalCompetition {
  id: string;
  name: string;
  season: number;
  registrationWeek: number;
  squads: Record<string, string[]>;
  fixtureIds: string[];
}

/** The manager files up to 23 currently registered players, including keeper cover. */
function registerSquad(club: Club, players: Record<string, Player>) {
  const available = listRegisteredAtClub(club, players).filter(p => !p.injured)
    .sort((a, b) => b.currentAbility - a.currentAbility || a.id.localeCompare(b.id));
  const keepers = available.filter(p => p.position === "GK").slice(0, 2).map(p => p.id);
  if (!keepers.length || available.length < 11) return [];
  return [...new Set([...keepers, ...available.map(p => p.id)])].slice(0, 23);
}

/** No historical entry is invented for a new or migrated career. Week five is the registration deadline. */
export function openContinentalCompetitions(state: GameState): GameState {
  if (state.currentWeek !== 5 || state.currentSeason < 2
    || state.continentalCompetitions?.some(c => c.season === state.currentSeason)) return state;
  const history = state.worldHistory?.seasons.find(s => s.season === state.currentSeason - 1);
  if (!history) return state;
  const groups = new Map<keyof typeof names, Map<string, string>>();
  const clubs = history.clubs.map(readArchivedClubSeason);
  for (const league of history.leagues) {
    const continent = getContinentId(league.country);
    if (continent === "unknown" || league.tier !== 1 || league.clubCount < 2
      || league.playedFixtures !== league.clubCount * (league.clubCount - 1)) continue;
    const winner = clubs.find(c => c.leagueId === league.leagueId && c.standing?.position === 1);
    if (!winner?.standing || winner.standing.played !== 2 * (league.clubCount - 1) || !state.clubs[winner.clubId]) continue;
    const champions = groups.get(continent) ?? new Map<string, string>();
    champions.set(league.country, winner.clubId);
    groups.set(continent, champions);
  }
  const editions: ContinentalCompetition[] = [];
  const newFixtures: Record<string, Fixture> = {};
  for (const [region, champions] of groups) {
    if (champions.size < 2) continue;
    const squads: Record<string, string[]> = {};
    const countries: Record<string, string> = {};
    for (const [country, clubId] of champions) {
      const squad = registerSquad(state.clubs[clubId], state.players);
      if (!squad.length) continue;
      squads[clubId] = squad;
      countries[clubId] = country;
    }
    const clubIds = Object.keys(squads).sort();
    if (clubIds.length < 2) continue;
    const season = state.currentSeason;
    const id = `continental-${region}-s${season}`;
    const rng = createRNG(`${state.seed}/${id}`);
    const schedule = generateSeasonFixtures(rng, { id, name: names[region], shortName: names[region],
      country: region, tier: 1, clubIds, season }, season);
    const fixtureIds: string[] = [];
    for (const round of schedule) {
      const week: number = round.week + state.currentWeek;
      const fixtureId = `${id}/w${week}/${round.homeClubId}/${round.awayClubId}`;
      const country = countries[round.homeClubId];
      fixtureIds.push(fixtureId);
      newFixtures[fixtureId] = { ...round, id: fixtureId, week, continentalHostCountry: country,
        weather: fixtureWeather(rng, week, season, country) };
    }
    editions.push({ id, name: names[region], season, registrationWeek: state.currentWeek, squads, fixtureIds });
  }
  if (!editions.length && !state.continentalCompetitions?.length) return state;
  return { ...state, fixtures: { ...state.fixtures, ...newFixtures }, continentalCompetitions: editions };
}

/** Both live and unattended lineups must come from the filed list and still belong to this club. */
export function clubForOfficialFixture(club: Club, fixture: Fixture, editions?: ContinentalCompetition[]): Club {
  if (!fixture.continentalHostCountry) return club;
  const ids = editions?.find(c => c.id === fixture.leagueId && c.season === fixture.season)?.squads[club.id] ?? [];
  const registered = new Set([...club.playerIds, ...(club.academyPlayerIds ?? []), ...(club.loanedInPlayerIds ?? [])]);
  return { ...club, playerIds: ids.filter(id => registered.has(id)), academyPlayerIds: [], loanedInPlayerIds: [] };
}

export function continentalRegistration(state: GameState, clubId: string, playerId: string, season: number, week: number) {
  const cup = state.continentalCompetitions?.find(c => c.season === season && c.registrationWeek === week
    && c.squads[clubId]?.includes(playerId));
  if (cup) return { sourceId: `${cup.id}/squad/${clubId}/${playerId}`, date: { season, week },
    label: `${state.clubs[clubId]?.name ?? "The club"} registered the player for the ${cup.name}` };
}

/** A contingent place is negotiable only where two simulated top divisions can actually supply champions. */
export function hasContinentalRoute(state: GameState, club: Club) {
  const home = state.leagues?.[club.leagueId];
  if (!home || home.tier !== 1 || home.coverageTier === "contactOnly") return false;
  const continent = getContinentId(home.country);
  return continent !== "unknown" && Object.values(state.leagues).some(l => l.country !== home.country
    && l.tier === 1 && l.coverageTier !== "contactOnly" && getContinentId(l.country) === continent);
}

export const CONTINENTAL_MATCH_DAY = 2;

export function continentalVisitRestriction(state: GameState, fixture: Fixture, day: number) {
  if (!fixture.continentalHostCountry) return;
  if (day !== CONTINENTAL_MATCH_DAY) return "This fixture kicks off on Wednesday.";
  const country = isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout);
  if (normalizeCountryKey(country) !== normalizeCountryKey(fixture.continentalHostCountry)) return "Travel to the host country to attend.";
}
