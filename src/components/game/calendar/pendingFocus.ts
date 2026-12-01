import { ACTIVITY_SLOT_COSTS } from "@/engine/core/calendar";
import type { PendingCalendarActivity } from "@/stores/gameStoreTypes";
import type { Activity, GameState } from "@/engine/core/types";

export function resolvePendingFeaturedActivity(
  engineActivities: readonly Activity[],
  pending: PendingCalendarActivity | null,
  players?: GameState["players"],
): Activity | null {
  if (!pending) return null;
  const match = engineActivities.find(activity => activity.type === pending.type && (
    activity.targetId === pending.targetId || activity.targetPool?.some(target => target.id === pending.targetId)
  ));
  const target = {
    targetId: pending.targetId, description: pending.label,
    scoutingQuestionId: pending.scoutingQuestionId, scoutingQuestionIds: pending.scoutingQuestionIds,
    ...(pending.eyeTestFollowUp ? { eyeTestFollowUp: pending.eyeTestFollowUp } : {}),
  };
  if (match && (pending.type === "followUpSession" || pending.type === "watchVideo" || pending.type === "writePlacementReport" || pending.type === "academyTrialDay")) {
    return { ...match, ...target, targetPool: undefined };
  }
  if (match) return match;

  // The youth venue picker lists unsigned prospects. A signed player's dossier
  // can also request a specific second look while the scout is fit to work.
  if (pending.type === "followUpSession" && players?.[pending.targetId]
    && engineActivities.some(activity => activity.type !== "rest")) {
    return {
      type: "followUpSession", slots: ACTIVITY_SLOT_COSTS.followUpSession,
      ...target,
    };
  }
  return null;
}
