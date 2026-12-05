import type { Activity, GameState, UnsignedYouth } from "../core/types";
import { getScoutHomeCountry, isScoutAbroad } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";

/** Retaining a tip opens a visit to a player at their ground. Only attendance produces personal evidence. */
export function availableStaffReferrals(state: GameState): Map<string, UnsignedYouth> {
  const available = new Map<string, UnsignedYouth>();
  const work = state.finances?.staffWorkProducts;
  if (!work?.length || state.scout.careerPath !== "independent") return available;
  const country = normalizeCountryKey(isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout));
  for (const product of work) {
    if (product.status !== "keptPrivate" && product.status !== "approved" && product.status !== "delivered") continue;
    const youth = product.unsignedYouthId && state.unsignedYouth?.[product.unsignedYouthId];
    if (youth && youth.player.id === product.playerId && !youth.sourceLeagueId && !youth.retired && !youth.placed && !youth.player.injured
      && country && normalizeCountryKey(youth.country) === country) available.set(youth.player.id, youth);
  }
  return available;
}

export function canAttendBookedStaffReferral(state: GameState, activity: Activity) {
  if (!activity.staffReferralWatch) return true;
  const id = activity.targetId;
  return !!id && activity.groundRoster?.includes(id) === true && availableStaffReferrals(state).has(id);
}
