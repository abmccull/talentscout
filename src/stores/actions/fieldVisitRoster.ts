import type { Activity, FieldVisitRoster, GameState, YouthVenueType } from "@/engine/core/types";
import { getActiveEquipmentBonuses } from "@/engine/finance/equipmentBonuses";
import { createRNG } from "@/engine/rng";
import { getActiveToolBonuses } from "@/engine/tools/unlockables";
import { getYouthVenuePool } from "@/engine/youth/venues";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { buildScoutQualityDataForState } from "./scoutQualityData";

const venueTypes: Partial<Record<Activity["type"], YouthVenueType>> = {
  schoolMatch: "schoolMatch",
  grassrootsTournament: "grassrootsTournament",
  streetFootball: "streetFootball",
  academyTrialDay: "academyTrialDay",
  youthFestival: "youthFestival",
  agencyShowcase: "youthFestival",
  youthTournament: "youthFestival",
  academyVisit: "academyTrialDay",
};

/** Freeze the public names at booking. The rest of the team sheet can appear as anonymous shirts on film. */
export function bookFieldVisitNames(state: GameState, activity: Activity): string[] | undefined {
  const venue = venueTypes[activity.type];
  const ground = activity.observationGround;
  if (!venue || !ground || !activity.groundRoster || state.scout.primarySpecialization !== "youth") return;
  const rng = createRNG([state.seed, ground.season, ground.week, ground.day, ground.pitchId,
    activity.targetId ?? activity.type, "field-sheet"].join("/"));
  const tournament = activity.targetId ? state.youthTournaments?.[activity.targetId] : undefined;
  const equipment = state.finances?.equipment;
  const names = getYouthVenuePool(rng, venue, state.unsignedYouth, state.scout,
    activity.type === "streetFootball" && activity.targetId && state.subRegions?.[activity.targetId] ? activity.targetId : undefined,
    activity.employerTrialBriefId ? activity.targetId : undefined,
    equipment ? getActiveEquipmentBonuses(equipment.loadout).youthDiscoveryBonus : 0,
    ground.week, tournament, buildScoutQualityDataForState(state, ground.country),
    getActiveToolBonuses(state.unlockedTools).extraYouthCandidates ?? 0, activity.groundRoster);
  return Array.from(new Set([...(activity.hostIntroductions ?? []), ...names.map(youth => youth.player.id)]))
    .filter(id => activity.groundRoster!.includes(id));
}

/** An abandoned or merely scheduled visit never calls this. Replaying or settling the same day is idempotent. */
export function recordFieldVisit(state: GameState, activity: Activity | null | undefined, day: number): GameState {
  if (!activity?.observationGround || !activity.groundRoster || !venueTypes[activity.type]) return state;
  const ground = activity.observationGround;
  if (activity.fieldFixtureSourceId) {
    const firstDay = state.schedule.activities.findIndex(slot => slot?.fieldFixtureSourceId === activity.fieldFixtureSourceId);
    if (firstDay >= 0) day = firstDay;
  }
  const activityInstanceId = getInteractiveActivityCompletionKey(activity, day);
  const id = ["field", ground.season, ground.week, activityInstanceId].join(":");
  if (state.fieldVisitRosters?.[id]) return state;
  // Earlier saves can already have a dated team sheet without a saved list of identifiable names.
  const playerIds = activity.identifiableYouthIds ?? bookFieldVisitNames(state, activity);
  if (!playerIds) return state;
  const visit: FieldVisitRoster = {
    id, activityInstanceId, activityType: activity.type, groundName: ground.groundName,
    season: ground.season, week: ground.week, day, playerIds,
    ...(activity.fieldFixtureSourceId && { fixtureSourceId: activity.fieldFixtureSourceId }),
  };
  return { ...state, fieldVisitRosters: { ...state.fieldVisitRosters, [id]: visit } };
}
