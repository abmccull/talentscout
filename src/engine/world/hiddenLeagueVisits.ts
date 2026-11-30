import type { CountryData } from "@/data/types";
import type { Activity, GameState, HiddenLeague, TournamentEvent } from "../core/types";
import { ACTIVITY_SLOT_COSTS } from "../core/calendar";
import { createRNG } from "../rng";
import { generateRegionalYouth } from "../youth/generation";
import { HIDDEN_LEAGUE_DEFINITIONS } from "./hiddenLeagues";
import { getScoutHomeCountry, isScoutAbroad } from "./travel";
import { bookTournamentEdition } from "../youth/tournamentGround";
import { normalizeCountryKey } from "@/lib/country";

export const LOCAL_LEAGUE_ADMISSION = 40;

export function hiddenLeagueVisitActivity(state: GameState, league: HiddenLeague): Activity {
  return {
    type: "grassrootsTournament", slots: ACTIVITY_SLOT_COSTS.grassrootsTournament,
    targetId: `visit_${league.id}_s${state.currentSeason}_w${state.currentWeek}`,
    hiddenLeagueId: league.id, description: `Watch ${league.name} · local circuit`,
  };
}

/** Validate again inside the synchronous store action, even after an asynchronous country load. */
export function prepareHiddenLeagueVisit(state: GameState, activity: Activity, country?: CountryData): GameState | null {
  const league = HIDDEN_LEAGUE_DEFINITIONS.find(l => l.id === activity.hiddenLeagueId);
  if (!league || country?.key !== league.countryId || state.scout.primarySpecialization !== "youth") return null;
  const knowledge = state.regionalKnowledge?.[league.countryId];
  const location = isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? normalizeCountryKey(state.scout.travelBooking?.destinationCountry) : getScoutHomeCountry(state.scout);
  if (location !== league.countryId || !knowledge?.discoveredLeagues.includes(league.id)) return null;
  const visit = hiddenLeagueVisitActivity(state, league);
  if (activity.type !== visit.type || activity.slots !== visit.slots || activity.targetId !== visit.targetId ||
      state.schedule.activities.some(existing => existing?.targetId === visit.targetId) ||
      !state.finances || state.finances.balance < LOCAL_LEAGUE_ADMISSION) return null;
  const id = visit.targetId!;
  if (state.youthTournaments?.[id]?.attended) return null;
  const tournament: TournamentEvent = {
    id, sourceLeagueId: league.id, name: league.name, country: league.countryId,
    groundAssignment: bookTournamentEdition({ id, country: league.countryId, season: state.currentSeason, startWeek: state.currentWeek }),
    participantCountries: [league.countryId], category: "named", prestige: "regional",
    startWeek: state.currentWeek, endWeek: state.currentWeek, season: state.currentSeason,
    discovered: true, discoverySource: "familiarity", attended: false,
    poolSizeMultiplier: 1, observationBonus: 0, extraAttributes: 0, organizationCost: LOCAL_LEAGUE_ADMISSION,
  };
  const result = { ...state, youthTournaments: { ...state.youthTournaments, [id]: tournament } };
  if (knowledge.leagueIntakeSeasons?.[league.id] === state.currentSeason) return result;

  // The cohort belongs to this competition and season. Cancelling, revisiting or
  // placing its best player does not regenerate the draw.
  const rng = createRNG(`${state.seed}:local-league:${league.id}:${state.currentSeason}`);
  const cohort = generateRegionalYouth(rng, country, state.currentSeason, 1,
    Object.values(state.subRegions).filter(region => region.countryKey === league.countryId),
    1, league.id, 1, league);
  return {
    ...result, unsignedYouth: { ...state.unsignedYouth, ...Object.fromEntries(cohort.map(youth => [youth.id, youth])) },
    regionalKnowledge: { ...state.regionalKnowledge, [league.countryId]: {
      ...knowledge, leagueIntakeSeasons: { ...knowledge.leagueIntakeSeasons, [league.id]: state.currentSeason },
    } },
  };
}
