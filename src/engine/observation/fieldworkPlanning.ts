import type { Activity, GameState } from "../core/types";
import { canScheduleActivity } from "../core/calendar";
import { isWeekPlanningLocked } from "../core/quickScout";
import { canAttendReturnWatch } from "../world/observationBooking";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { validReturnWatch } from "./eyeTestFollowUp";
import { captureEyeTestClip } from "./eyeTestPossessions";
import type { ObservationSession } from "./types";

export { WEEKDAY_NAMES as FIELDWORK_DAYS } from "../core/gameDate";

/** An incomplete passage can identify the specific person bookmarked without admitting its whole roster. */
export function fieldworkNamedPlayers(session: ObservationSession): string[] {
  if (session.fieldAccount) {
    const visits = [session.fieldAccount,...(session.fieldPitches ?? []).map(p => p.account)];
    return [...new Set(visits.flatMap(v => v.witnessed.flatMap(w => w.facts.flatMap(f => f.subject?.playerId ? [f.subject.playerId] : []))))];
  }
  return [...new Set([
    ...(session.fieldwork?.completedPassages ?? []).flatMap(index => captureEyeTestClip(session, index)?.actors
      .filter(actor => !actor.contextual).map(actor => actor.id) ?? []),
    ...(session.eyeTestMarks ?? []).filter(mark => !mark.contextual).map(mark => mark.playerId),
  ])];
}

export function isVisitChoice(state: GameState, sessionId: string, activity: Activity) {
  const entry = state.reflectionJournal?.[sessionId];
  if (!entry || activity.slots !== 1 || !["followUpSession", "watchVideo", "study"].includes(activity.type)) return false;
  if (activity.fieldVisitReturn) {
    return activity.type === "followUpSession" && !activity.eyeTestFollowUp && Boolean(activity.targetId && entry.fieldworkRoster?.includes(activity.targetId))
      && activity.fieldVisitReturn.sourceSessionId === sessionId && ["smallSided", "fullPitch"].includes(activity.fieldVisitReturn.match);
  }
  const booking = activity.eyeTestFollowUp;
  if (booking) return activity.type === "followUpSession" && validReturnWatch(booking) &&
    (entry.eyeTestMarks?.some(mark => !mark.contextual && mark.id === booking.markId && mark.playerId === activity.targetId)
      || (entry.eyeTestFollowUp?.markId === booking.markId && entry.eyeTestFollowUp.playerId === activity.targetId));
  return true;
}

type VisitDate = { season: number; week: number; watchedDayIndex?: number };

export function fieldworkDays(state: GameState, activity: Activity, visit: VisitDate) {
  if (isWeekPlanningLocked(state)) return [];
  const seasonDelta = state.currentSeason - visit.season;
  const weekDelta = seasonDelta || state.currentWeek - visit.week;
  if (weekDelta < 0) return [];
  const afterDay = weekDelta === 0 ? visit.watchedDayIndex ?? -1 : -1;
  return state.schedule.activities.flatMap((_, day) => day > afterDay && canScheduleActivity(state.schedule, activity, day, state.scout) ? [day] : []);
}

/** A note can outlive a trip, a player or the opportunity that originally prompted it. */
export function canScheduleFieldworkPlan(state: GameState, activity: Activity, available: readonly Activity[]) {
  if (activity.type !== "followUpSession" || !activity.targetId || (!activity.eyeTestFollowUp && !activity.fieldVisitReturn)) {
    return available.some(option => option.type === activity.type && option.slots === activity.slots &&
      (!activity.targetId || option.targetId === activity.targetId || option.targetPool?.some(target => target.id === activity.targetId)));
  }
  const player = resolvePlayerEntity(state, activity.targetId);
  return Boolean(player && !player.isRetired && !player.player.injured && canAttendReturnWatch(state, activity.targetId) &&
    available.some(option => option.type !== "rest"));
}
