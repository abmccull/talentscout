import type { GameState, UnsignedYouth } from "../core/types";
import { getScoutHomeCountry, isScoutAbroad } from "./travel";
import { normalizeCountryKey } from "@/lib/country";

export const isSchoolMatchProspect = (youth: UnsignedYouth) =>
  youth.player.age >= 14 && youth.player.age <= 16 && youth.visibility < 30;

/** An advertised local school match must have eligible participants in the booked country. */
export function hasSchoolMatchEntrants(state: GameState): boolean {
  const location = isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout);
  const country = normalizeCountryKey(location);
  return Object.values(state.unsignedYouth ?? {}).some(y =>
    !y.placed && !y.retired && !y.sourceLeagueId && isSchoolMatchProspect(y)
    && normalizeCountryKey(y.country) === country);
}
