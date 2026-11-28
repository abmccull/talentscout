import type { Activity, WeekSchedule } from "@/engine/core/types";

export function getInteractiveActivityCompletionKey(
  activity: Pick<Activity, "type" | "instanceId">,
  dayIndex: number,
): string {
  return activity.instanceId
    ? `${activity.instanceId}:d${dayIndex}`
    : `${activity.type}-d${dayIndex}`;
}

/** Live sessions complete a single day, including within a multi-day activity. */
export function getScheduledObservationDays(schedule: WeekSchedule, type: Activity["type"]) {
  return schedule.activities.flatMap((activity, day) => activity?.type === type
    ? [{ activity, day, activityInstanceId: getInteractiveActivityCompletionKey(activity, day) }]
    : []);
}
