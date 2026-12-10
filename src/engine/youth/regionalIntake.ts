import type { YouthCountryProfile } from "@/data/types";
import type { GameState, Player, UnsignedYouth } from "../core/types";
import { getDifficultyModifiers } from "../core/difficulty";
import { getSeasonalYouthIntakeMultiplier } from "../core/seasonEventModifiers";
import { createRNG } from "../rng";
import { getRunSimulationModifiers } from "../run/worldTraits";
import { getWorldConditionModifiers } from "../world/worldConditions";
import { getActiveWorldShockModifiers } from "../world/worldShocks";
import { countryKeyFromNationality, getCountryDisplayName, normalizeCountryKey } from "@/lib/country";
import { generateRegionalCohort } from "./generation";

/** Legacy worlds already contain domestic people. Freeze their local name pools once on upgrade. */
export function getRegionalYouthCountries(state: GameState): Record<string, YouthCountryProfile> {
  if (state.regionalYouthCountries) return state.regionalYouthCountries;
  const regions = new Map<string, Player[]>();
  const group = (country: string | undefined, player: Player) => {
    if (!country) return;
    const members = regions.get(country) ?? [];
    members.push(player);
    regions.set(country, members);
  };
  for (const person of Object.values(state.players)) group(countryKeyFromNationality(person.nationality), person);
  for (const youth of Object.values(state.unsignedYouth)) group(normalizeCountryKey(youth.country) ?? youth.country, youth.player);
  const profiles: Record<string, YouthCountryProfile> = {};
  for (const key of state.countries) {
    const people = regions.get(key);
    if (!people?.length) continue;
    const names = (field: "firstName" | "lastName") => [...new Set(people.map(p => p[field]).filter(Boolean))].sort();
    const domestic = people.find(p => countryKeyFromNationality(p.nationality) === key) ?? people[0];
    profiles[key] = { key, name: getCountryDisplayName(key), nativeNationality: domestic.nationality,
      nativeNamePool: { firstNames: names("firstName"), lastNames: names("lastName") } };
  }
  return profiles;
}

/** One registration date in each part of the football year. The opening class and rollover are separate. */
export function regionalIntakeDue(seed: string, country: string, season: number, week: number, length: number, windows: number): boolean {
  if (week < 2 || week >= length) return false;
  const span = length - 2;
  const window = Math.floor((week - 2) * windows / span);
  const start = 2 + Math.ceil(window * span / windows);
  const end = 1 + Math.ceil((window + 1) * span / windows);
  const rng = createRNG([seed, country, season, "registration-date", window].join("/"));
  return week === rng.nextInt(start, end);
}

/** Independent of bookings and the scout's RNG stream. Entrants join real regional pools before the new week opens. */
export function regionalIntakeForNextWeek(state: GameState, seasonLength: number): UnsignedYouth[] {
  const week = state.currentWeek + 1;
  if (week >= seasonLength) return [];
  const fullCountries = new Set(Object.values(state.leagues)
    .filter(league => league.coverageTier !== "abstract").map(league => normalizeCountryKey(league.country) ?? league.country));
  const profiles = getRegionalYouthCountries(state);
  const newcomers: UnsignedYouth[] = [];
  for (const country of Object.values(profiles)) {
    const full = fullCountries.has(country.key);
    if (!regionalIntakeDue(state.seed, country.key, state.currentSeason, week, seasonLength, full ? 6 : 2)) continue;
    const rng = createRNG([state.seed, country.key, state.currentSeason, week, "registration"].join("/"));
    // Detailed pyramids register roughly one opening-sized class per season. Abstract leagues
    // run two small intakes. Regional prospects still leave through the existing annual lifecycle.
    const base = full ? rng.nextInt(6, 10) : rng.nextInt(2, 4);
    // The year's football climate affects registration volume. Reactions that improve only
    // this scout's access can influence who they meet later, never who joins the cohort.
    const seasonalYouthMult = getSeasonalYouthIntakeMultiplier(state);
    const shockYouthMult = getActiveWorldShockModifiers(state).youthIntakeMultiplier;
    const combinedYouthMult = seasonalYouthMult * shockYouthMult;
    const volume = getWorldConditionModifiers({ worldConditionState: state.worldConditionState }, country.key).discoveryMultiplier
      * combinedYouthMult;
    const count = Math.max(1, Math.min(full ? 14 : 6, Math.round(base * volume)));
    const regions = Object.values(state.subRegions).filter(region =>
      (region.countryKey ?? normalizeCountryKey(region.country)) === country.key).sort((a, b) => a.id.localeCompare(b.id));
    const talent = getDifficultyModifiers(state.difficulty).wonderkidRateMultiplier
      * getRunSimulationModifiers(state.runManifest).youthTalentMultiplier
      * Math.max(0.88, Math.min(1.2, 1 + (combinedYouthMult - 1) * 0.25));
    newcomers.push(...generateRegionalCohort(rng, country, state.currentSeason, week, regions, count, talent, "registration"));
  }
  return newcomers;
}
