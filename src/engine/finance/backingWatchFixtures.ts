import type { Activity, GameState, WeekSchedule } from "../core/types";
import { ACTIVITY_SLOT_COSTS, addActivity, canScheduleActivity } from "../core/calendar";
import { gameDateOrdinal } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { setFollowUpQuestion } from "../observation/followUpQuestions";
import type { FollowUpQuestionId } from "../observation/watchQuestionDefinitions";
import { continentalVisitRestriction } from "../world/continentalCompetition";
import { getScoutHomeCountry, isScoutAbroad } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { backingWatchEvidence } from "./backingWatch";
import { backingDestinations } from "../reports/prospectBackingAccess";
import { laterBackingMovement } from "../reports/prospectBackingMovement";
import { backingOfficeReply } from "../reports/prospectBackingMarket";
import { bookOrdinaryFixture, ordinaryCoverageEvents, ordinaryFixtureObservers, ordinaryFixtureVisit, reserveOrdinaryClashes } from "./ordinaryFixtureCoverage";

interface BookingHooks {
  teamSheet: (state: GameState, activity: Activity, day: number) => Activity;
  dateGrounds: (state: GameState, schedule: WeekSchedule) => WeekSchedule;
}

export function backingWatchFixtures(state: GameState, playerId: string, teamSheet: BookingHooks["teamSheet"]) {
  const player = state.players[playerId];
  if (!player || player.injured || state.retiredPlayerIds?.includes(playerId)) return [];
  const at = isScoutAbroad(state.scout,state.currentWeek,state.currentSeason) ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout);
  const today = state.schedule.decisionProgress?.day ?? 0;
  const reserved = state.finances?.ordinaryFixtureBookings ?? [];
  const availableCash = (state.finances?.balance ?? 0) - reserved.reduce((sum,b) => sum+b.fee+b.expenses,0);
  return ordinaryCoverageEvents(state).flatMap(event => {
    const fixture = state.fixtures[event.id];
    if (event.type !== "attendMatch" || !fixture || fixture.played || ![fixture.homeClubId,fixture.awayClubId].includes(player.clubId)) return [];
    const existingDay = state.schedule.activities.findIndex(a => a?.type === "attendMatch" && a.targetId === fixture.id);
    const day = event.fixedDay ?? (existingDay >= 0 ? existingDay : 5);
    if (day < today) return [];
    const activity: Activity = { type:"attendMatch",slots:ACTIVITY_SLOT_COSTS.attendMatch,targetId:fixture.id,
      watchQuestionPlayerId:playerId,description:"Scout: "+event.label };
    const covered = reserved.find(b => b.eventId === fixture.id);
    const blocked = existingDay < 0 ? state.schedule.activities.slice(day,day+activity.slots).find(slot => !!slot) : undefined;
    const away = !at || normalizeCountryKey(at) !== normalizeCountryKey(event.country);
    const reason = covered ? "This fixture already has a booked observer." : state.scout.primarySpecialization === "youth" ? "Your career does not cover senior matches in person."
      : away ? "Travel to " + event.country + " to attend in person." : continentalVisitRestriction(state,fixture,day)
      ?? (blocked ? "Your calendar already includes " + blocked.description + "." : undefined);
    const ownSlot = existingDay >= 0 ? state.schedule.activities[existingDay] : undefined;
    const conflictingFocus = ownSlot?.watchQuestionPlayerId && ownSlot.watchQuestionPlayerId !== playerId;
    const canBookOwner = !reason && !conflictingFocus && (existingDay >= 0 || canScheduleActivity(state.schedule,activity,day,state.scout));
    const details = covered || existingDay >= 0 ? undefined : ordinaryFixtureVisit(state,event,day,teamSheet);
    const observers = details?.visit.roster?.includes(playerId) ? ordinaryFixtureObservers(state,details.visit)
      .filter(o => o.fee + details.expenses <= availableCash) : [];
    return [{ fixtureId:fixture.id, label:event.label, day, expenses:details?.expenses ?? 0, observers, covered, canBookOwner, activity,
      ownerReason: reason ?? (conflictingFocus ? "You have already committed this visit to a different player." : undefined),
      ownerBooked: !!ownSlot, existingDay }];
  });
}

/** Re-read the actual case and reserve either the owner's published appointment or one available human observer. */
export function bookBackingVisit(state: GameState, caseId: string, fixtureId: string, observerId: string, hooks: BookingHooks): GameState {
  const problem = state.prospectBacking?.[caseId], destination = problem?.destination;
  if (!problem || !destination || problem.status !== "investigating" || (problem.reserve && !problem.reserve.ready) || state.activeObservationSession || isWeekPlanningLocked(state) ||
    state.finances?.agencySolvency?.status === "bankrupt" || laterBackingMovement(state,problem) ||
    gameDateOrdinal({season:state.currentSeason,week:state.currentWeek}) > gameDateOrdinal(problem.expires) ||
    backingOfficeReply(problem,destination.clubId)?.status === "decline" ||
    !backingDestinations(state,problem).some(c => c.clubId === destination.clubId && c.position === destination.position) ||
    backingWatchEvidence(state,problem.playerId,destination.clubId,destination.question,problem.opened)) return state;
  const pending = state.followUpQuestions?.[problem.playerId];
  if (state.finances?.ordinaryFixtureBookings?.some(b => b.backingCaseId === caseId && b.specificPlayer && b.playerId === problem.playerId)
    || state.schedule.activities.some(a => a?.backingWatch?.caseId === caseId && a.targetId !== fixtureId)) return state;
  // A paid or personally booked visit owns its question through settlement.
  if (pending?.question !== destination.question && (state.finances?.ordinaryFixtureBookings?.some(b => b.playerId === problem.playerId && b.question)
    || state.schedule.activities.some(a => a?.watchQuestionPlayerId === problem.playerId))) return state;
  const selected = backingWatchFixtures(state,problem.playerId,hooks.teamSheet).find(f => f.fixtureId === fixtureId);
  if (!selected || selected.covered ||
    (observerId === "owner" ? !selected.canBookOwner : !selected.observers.some(o => o.id === observerId))) return state;
  const existing = selected.ownerBooked ? state.schedule.activities[selected.existingDay]?.backingWatch : undefined;
  if (existing && (existing.caseId !== caseId || existing.clubId !== destination.clubId || existing.question !== destination.question)) return state;
  const prepared = setFollowUpQuestion(state,problem.playerId,destination.question);
  if (prepared.followUpQuestions?.[problem.playerId]?.question !== destination.question) return state;
  if (observerId !== "owner") {
    const covered = bookOrdinaryFixture(prepared,fixtureId,selected.day,observerId,problem.playerId,hooks.teamSheet);
    if (covered === prepared || !covered.finances?.ordinaryFixtureBookings) return state;
    return { ...covered, finances:{...covered.finances,ordinaryFixtureBookings:covered.finances.ordinaryFixtureBookings.map(b =>
      b.eventId === fixtureId ? {...b,backingCaseId:caseId,backingClubId:destination.clubId} : b)} };
  }
  const backingWatch = {caseId,clubId:destination.clubId,question:destination.question};
  if (selected.ownerBooked) {
    const booked = state.schedule.activities[selected.existingDay]!;
    if (booked.watchQuestionPlayerId === problem.playerId && booked.backingWatch?.caseId === caseId
      && booked.backingWatch.clubId === destination.clubId && booked.backingWatch.question === destination.question) return prepared;
    const activity = { ...booked, watchQuestionPlayerId:problem.playerId, backingWatch };
    const activities = prepared.schedule.activities.map(a => a?.type === activity.type && a.targetId === fixtureId ? activity : a);
    return { ...prepared, schedule:{...prepared.schedule,activities} };
  }
  const schedule = hooks.dateGrounds(prepared,addActivity(prepared.schedule,{...selected.activity,backingWatch},selected.day));
  return reserveOrdinaryClashes({...prepared,schedule},hooks.teamSheet);
}

export function backingQuestionOpen(state: GameState, playerId: string, question: FollowUpQuestionId) {
  const pending = state.followUpQuestions?.[playerId];
  return pending?.question === question ? pending.latest : undefined;
}
