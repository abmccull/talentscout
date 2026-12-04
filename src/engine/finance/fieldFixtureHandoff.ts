import type { Activity, GameState, WeekSchedule } from "../core/types";
import { getScheduledActivityInstances, isElapsedScheduleSlot } from "../core/calendar";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";

export const FIELD_HANDOFF_TYPES = new Set<Activity["type"]>([
  "schoolMatch", "streetFootball", "academyVisit", "academyTrialDay", "trainingVisit", "reserveMatch", "youthTournament",
]);

export interface CoveredFieldSource {
  id: string;
  pitchId: string;
  type: Activity["type"];
  occupiedDays: number[];
}

function fieldIdentity(state: GameState, a: Activity, day: number) {
  if (a.type === "attendMatch" && a.targetId) return "fixture:" + a.targetId;
  if (a.fieldVisitReturn && a.observationGround) return ["return-game", state.seed, state.currentSeason, state.currentWeek,
    day, a.observationGround.pitchId, a.fieldVisitReturn.match, a.returnOpponent?.clubId ?? "local-bibs"].join(":");
  return a.fieldFixtureSourceId ?? ["ground", state.seed, a.observationGround?.pitchId, state.currentSeason, state.currentWeek, day,
    a.targetId && state.youthTournaments?.[a.targetId] ? a.targetId : a.type].join(":");
}

/** Only an unstarted appointment with saved football can be handed over. Private duties need the owner there. */
export function delegableFieldVisits(state: GameState, includeShared = false) {
  return getScheduledActivityInstances(state.schedule).flatMap(({activity:a,dayIndex,slotIndexes}) => {
    const ground = a.observationGround;
    const questionVisit = a.type === "followUpSession" && a.fieldVisitReturn && a.targetId && state.followUpQuestions?.[a.targetId]
      && a.groundRoster?.includes(a.targetId);
    const questionMatch = a.type === "attendMatch" && !a.seniorCallId && a.targetId && !state.fixtures[a.targetId]?.played
      && a.watchQuestionPlayerId && state.followUpQuestions?.[a.watchQuestionPlayerId] && a.groundRoster?.includes(a.watchQuestionPlayerId);
    const fixture = a.type === "attendMatch" && a.targetId && state.fixtures[a.targetId];
    const tournament = a.targetId && state.youthTournaments?.[a.targetId];
    const mandate = state.finances?.goalkeeperMandate;
    const mandateVisit = a.mandateVisit && mandate?.id === a.mandateVisit.mandateId
      ? mandate.visits.find(visit=>visit.id===a.mandateVisit?.visitId && visit.purpose==="fixture" && visit.cover==="owner" && visit.status==="booked") : undefined;
    const sharedMandate = includeShared && mandateVisit && ground && ["park","street","grassroots","tournament","futsal"].includes(ground.setting);
    const sharedPublic = Boolean(includeShared && ((fixture && !fixture.played) || (tournament && tournament.discovered && !tournament.attended)));
    if (!ground || !a.groundRoster?.length || ground.season !== state.currentSeason || ground.week !== state.currentWeek
      || (!FIELD_HANDOFF_TYPES.has(a.type) && !questionVisit && !questionMatch && !sharedPublic && !sharedMandate) || (a.mandateVisit && !sharedMandate) || a.commissionVisitId || a.employerTrialBriefId
      || a.briefId || a.caseObligationId || a.fieldworkPlanId || a.scoutPractice || a.hiddenLeagueId || (a.fieldVisitReturn && !questionVisit) || a.eyeTestFollowUp
      || (a.targetId && !questionMatch && !sharedPublic && (state.fixtures?.[a.targetId] || state.youthTournaments?.[a.targetId]))) return [];
    const namedTarget = sharedMandate ? mandateVisit?.playerId : questionMatch ? a.watchQuestionPlayerId : questionVisit ? a.targetId : undefined;
    const publicFocus = [...new Set([...(a.identifiableYouthIds ?? []), ...(a.hostIntroductions ?? []), ...(namedTarget ? [namedTarget] : [])])];
    const source: CoveredFieldSource = { id:fieldIdentity(state,a,dayIndex), pitchId:ground.pitchId, type:a.type, occupiedDays:slotIndexes };
    const keys = new Set(slotIndexes.map(day => getInteractiveActivityCompletionKey(a,day)));
    const active = state.activeObservationSession;
    if ((a.targetId && state.activeFixtureWatch?.fixtureId === a.targetId) || slotIndexes.some(day => isElapsedScheduleSlot(state.schedule,day))
      || state.completedInteractiveSessions?.some(id => keys.has(id))
      || active && (keys.has(active.activityInstanceId ?? "") || active.watchSourceId === source.id)
      || Object.values(state.fieldVisitRosters ?? {}).some(v => v.season === state.currentSeason && v.week === state.currentWeek
        && (keys.has(v.activityInstanceId) || v.fixtureSourceId === source.id))
      || Object.values(state.observations ?? {}).some(o => o.season === state.currentSeason && o.week === state.currentWeek
        && (keys.has(o.activityInstanceId ?? "") || o.watchSourceId === source.id))) return [];
    return [{ eventId: questionMatch || sharedPublic ? a.targetId! : "booked-field/" + source.id, day:dayIndex, activity:a, source, publicFocus, sharedOnly: Boolean(sharedMandate || sharedPublic && !questionMatch) }];
  });
}

/** A handoff frees the owner's time; reselecting the same pitch and date cannot produce a second visit. */
export function alreadyHandedOff(state: GameState, schedule: WeekSchedule) {
  const held = state.finances?.ordinaryFixtureBookings?.filter(b => b.fieldSource && b.mode !== "coAttend");
  if (!held?.length) return schedule;
  const overlaps = new Set<number>();
  for (const {activity,slotIndexes} of getScheduledActivityInstances(schedule)) {
    if (!held.some(b => activity.type === b.fieldSource!.type && activity.observationGround?.pitchId === b.fieldSource!.pitchId
      && slotIndexes.some(i => b.fieldSource!.occupiedDays.includes(i)))) continue;
    for (const day of slotIndexes) overlaps.add(day);
  }
  return overlaps.size ? { ...schedule, activities: schedule.activities.map((a,day) => overlaps.has(day) ? null : a) } : schedule;
}
