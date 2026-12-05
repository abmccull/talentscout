import type { Activity, GameState } from "../core/types";
import type { GoalkeeperMandate, MandateVisit } from "../core/types/goalkeeperMandate";
import { addActivity, canScheduleActivity } from "../core/calendar";
import { isWeekPlanningLocked } from "../core/quickScout";
import { getScoutHomeCountry, isScoutAbroad } from "./travel";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { mandateVisitSubject } from "../finance/mandateTerms";

function presentAtFixture(state: GameState, visit: MandateVisit): boolean {
  const subject = resolvePlayerEntity(state, visit.playerId);
  const location = isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout);
  return Boolean(subject && !subject.isRetired && !subject.player.injured && !subject.unsignedYouth?.placed
    && visit.roster.includes(subject.playerId) && normalizeCountryKey(location) === visit.ground.country);
}

/** The appointment uses the invitation's original pitch, team sheet and source through reload. */
export function bookMandateOwnerVisit(state: GameState, mandate: GoalkeeperMandate, visit: MandateVisit): GameState {
  if (visit.week !== state.currentWeek || visit.season !== state.currentSeason || isWeekPlanningLocked(state)
    || !presentAtFixture(state, visit)) return state;
  const activity: Activity = {
    type: "followUpSession", slots: 1, attendPersonally: true, instanceId: "mandate-visit:" + visit.id,
    mandateVisit: { mandateId: mandate.id, visitId: visit.id, role: visit.role },
    targetId: visit.playerId, description: mandateVisitSubject(mandate, visit).name + " · " + visit.ground.groundName,
    observationGround: visit.ground, groundRoster: visit.roster, fieldFixtureSourceId: visit.sourceId,
  };
  if (!canScheduleActivity(state.schedule, activity, visit.day, state.scout)) return state;
  return { ...state, schedule: addActivity(state.schedule, activity, visit.day) };
}

/** Only a personal booking for this Saturday can generate the owner's observation. */
export function canAttendBookedMandateVisit(state: GameState, activity: Activity, day: number): boolean {
  if (!activity.mandateVisit) return true;
  const mandate = state.finances?.goalkeeperMandate;
  const visit = mandate?.visits.find(item => item.id === activity.mandateVisit!.visitId);
  return Boolean(visit && mandate?.id === activity.mandateVisit.mandateId && visit.role === activity.mandateVisit.role
    && (visit.role !== "keeper" || mandate.vacancy !== "filled")
    && visit.status === "booked" && visit.cover === "owner" && visit.season === state.currentSeason
    && visit.week === state.currentWeek && visit.day === day && activity.targetId === visit.playerId
    && activity.fieldFixtureSourceId === visit.sourceId && activity.observationGround?.pitchId === visit.ground.pitchId
    && activity.groundRoster?.includes(visit.playerId) && presentAtFixture(state, visit));
}
