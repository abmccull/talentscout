import type { GameState } from "../core/types";

export const caseDayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** A planned intention or a club fixture on its own is not a confirmed visit for this subject. */
export function caseBookingDay(state: GameState, ids: ReadonlySet<string>): number {
  const week = state.schedule;
  if (!week || week.completed || week.week !== state.currentWeek || week.season !== state.currentSeason) return -1;
  const opening = state.openingCase;
  return week.activities.findIndex(activity => Boolean(activity && (ids.has(activity.watchQuestionPlayerId ?? "")
    || activity.groundRoster?.some(id => ids.has(id))
    || (ids.has(activity.targetId ?? "") && (activity.type === "followUpSession" || activity.eyeTestFollowUp || activity.fieldVisitReturn
      || (opening && activity.instanceId === "opening-followup-" + opening.id))))));
}
