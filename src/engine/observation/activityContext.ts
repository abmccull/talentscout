import type { ActivityType, ObservationContext } from "../core/types";

export function getInteractiveObservationContext(
  activityType: ActivityType,
): ObservationContext | null {
  const directContext = new Set<ObservationContext>([
    "schoolMatch",
    "grassrootsTournament",
    "streetFootball",
    "academyTrialDay",
    "youthFestival",
    "academyVisit",
    "youthTournament",
    "followUpSession",
    "parentCoachMeeting",
    "databaseQuery",
    "statsBriefing",
    "deepVideoAnalysis",
    "oppositionAnalysis",
    "agentShowcase",
    "reserveMatch",
    "trialMatch",
  ]);
  if (directContext.has(activityType as ObservationContext)) {
    return activityType as ObservationContext;
  }
  if (activityType === "attendMatch" || activityType === "scoutingMission") {
    return "liveMatch";
  }
  if (activityType === "trainingVisit") return "trainingGround";
  if (activityType === "watchVideo") return "videoAnalysis";
  return null;
}
