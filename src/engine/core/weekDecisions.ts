import type { Activity, DayResult, GameState, WeekSimulationState } from "./types";
import { WEEKDAY_NAMES, gameDateOrdinal } from "./gameDate";
import { ACTIVITY_MODE_MAP } from "../observation/types";
import { canAcceptJobOffer } from "../career/progression";
import { selectOfferedInboxCareerDecisions } from "../world/inboxActionAuthority";
import { getPlacementPitchOptions } from "../youth/placement";
import { getProspectOffers } from "../youth/placementOffers";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { canBookOwnerCommissionVisit, eligibleCoverageStaff, isCurrentOwnerCommissionSlot } from "../finance/clientCoverage";
import { removeActivity } from "./calendar";
import { canAttendBookedMandateVisit } from "../world/mandateBooking";
import { buildInteractivePlayerPool } from "../observation/interactivePlayerPool";
import { clientAdviceRestriction } from "../finance/clientAdvice";
import { canRunEmployerTrial } from "../youth/employerVacancy";
import { canResolveSeasonEvent } from "./seasonEventEffects";

type Call = Pick<NonNullable<DayResult["interaction"]>, "selectedOptionId" | "focusedPlayerId" | "focusedPlayerIds" | "resolutionMode" | "delegationPolicyId">;
export interface WeekDecisionProgress {
  day: number;
  slots: string[];
  calls: (Call | null)[];
  deferred: string[];
  pauseId?: string;
}
export interface WeekDecision {
  kind: "family" | "commission" | "coverage" | "job" | "inbox" | "seasonal" | "watch" | "pitch" | "touchline";
  id: string;
  title: string;
  detail: string;
  day?: number;
  target?: string;
}

export function canMarkPersonalVisit(activity: Activity | null): boolean {
  if (activity?.type === "attendMatch") return Boolean(activity.targetId);
  return Boolean(activity && activity.observationGround &&
    (activity.fieldVisitReturn || activity.eyeTestFollowUp || activity.commissionVisitId || activity.mandateVisit || activity.staffReferralWatch || ACTIVITY_MODE_MAP[activity.type] === "fullObservation"));
}

export function weekOwnerDecision(state: GameState, day: number): WeekDecision | undefined {
  const deferred = state.schedule.decisionProgress?.deferred ?? [];
  const now = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const due = (date: { season: number; week: number }) => gameDateOrdinal(date) === now;
  const job = (state.jobOffers ?? []).find(o => o.expiresWeek === state.currentWeek && canAcceptJobOffer(o, state.currentWeek, state.currentSeason) && !deferred.includes("job:" + o.id));
  if (job) return { kind: "job", id: "job:" + job.id, title: "A contract offer expires this week",
    detail: (state.clubs[job.clubId]?.name ?? "The club") + " is waiting for your answer on the " + job.role + " role." };
  const commission = state.finances?.clientFieldwork?.find(j => j.status === "active");
  const canAnswer = commission && (commission.question ? !clientAdviceRestriction(state, commission.id, {
    decision: "insufficient", playerId: commission.playerId, observationIds: [],
  }) : state.scout.careerPath !== "club" && state.finances?.careerPath !== "club" &&
    state.clubs[commission.clubId] && !state.finances?.blacklistedClubs?.includes(commission.clubId));
  const visit = commission?.visit;
  if (commission && canAnswer && visit?.status === "open" && visit.week === state.currentWeek && visit.season === state.currentSeason
    && visit.day >= day && state.schedule.activities[visit.day]?.commissionVisitId !== commission.id && !deferred.includes("coverage:" + visit.sourceId)) {
    const booked = state.schedule.activities[visit.day];
    const freeSlot = booked ? { ...state, schedule: removeActivity(state.schedule, visit.day) } : state;
    const coverageNeeded = booked || commission.question?.evidenceRule === "commissionVisit" || commission.verifyingFrom;
    if (coverageNeeded && (canBookOwnerCommissionVisit(freeSlot, commission) || eligibleCoverageStaff(state, commission).length))
      return { kind: "coverage", id: "coverage:" + visit.sourceId, target: commission.id,
        title: booked ? "Two bookings need the same day" : "A client visit needs cover",
        detail: WEEKDAY_NAMES[visit.day] + " · " + visit.ground.groundName + (booked ? ". Your diary already has " + booked.description + "." : ". Choose who will attend.") };
  }
  if (commission && canAnswer && due(commission.due) && !deferred.includes("commission:" + commission.id))
    return { kind: "commission", id: "commission:" + commission.id, target: commission.id,
    title: "A client assessment is due", detail: (state.clubs[commission.clubId]?.name ?? "Your client") + " is waiting for your advice." };
  const seenFamilies = new Set<string>();
  for (const pitch of Object.values(state.placementReports ?? {})) {
    if (pitch.scoutId !== state.scout.id || pitch.offer?.status !== "open" || seenFamilies.has(pitch.unsignedYouthId)) continue;
    seenFamilies.add(pitch.unsignedYouthId);
    const offers = getProspectOffers(state, pitch.unsignedYouthId).filter(({ offer }) =>
      gameDateOrdinal({ season: offer.expiresSeason, week: offer.expiresWeek }) >= now &&
      gameDateOrdinal({ season: offer.openedSeason, week: offer.openedWeek }) <= now);
    const awaiting = offers.filter(p => !p.offer.advice || (p.offer.advice.kind === "wait" && due({ season: p.offer.expiresSeason, week: p.offer.expiresWeek })
      && (p.offer.advice.season !== state.currentSeason || p.offer.advice.week !== state.currentWeek)));
    if (!awaiting.length) continue;
    const id = "family:" + awaiting.map(p => p.id).join("/");
    const youth = state.unsignedYouth[pitch.unsignedYouthId];
    if (youth && !youth.placed && !youth.retired && !deferred.includes(id)) return { kind: "family", id, target: youth.id, title: "A family is waiting for advice",
      detail: `${youth.player.firstName} ${youth.player.lastName} has ${offers.length === 1 ? "a club offer" : offers.length + " club offers"} to consider.` };
  }
  const decision = selectOfferedInboxCareerDecisions(state).find(d => d.options.length && gameDateOrdinal(d.offeredAt) <= now && due(d.deadlineAt) && !deferred.includes("inbox:" + d.id));
  if (decision) {
    const inboxSubject = state.inbox.find(m => m.relatedId === decision.id || m.relatedId === decision.source.id)?.title;
    const subject = typeof decision.metadata?.title === "string" && decision.metadata.title.trim()
      ? decision.metadata.title.trim() : inboxSubject;
    const premise = typeof decision.metadata?.premise === "string" ? decision.metadata.premise.trim() : "";
    const deadline = `Answer by the end of season ${decision.deadlineAt.season}, week ${decision.deadlineAt.week}.`;
    return { kind: "inbox", id: "inbox:" + decision.id, target: decision.id, title: subject || "An inbox decision is due",
      detail: [deadline, premise].filter(Boolean).join(" ") };
  }
  const seasonal = (state.seasonEvents ?? []).find(
    (event) =>
      Boolean(event.decisionPrompt) &&
      event.endWeek === state.currentWeek &&
      canResolveSeasonEvent(event, state.currentWeek, state.scout.primarySpecialization) &&
      !deferred.includes("seasonal:" + event.id),
  );
  if (seasonal) {
    return {
      kind: "seasonal",
      id: "seasonal:" + seasonal.id,
      target: seasonal.id,
      title: `${seasonal.name} closes this week`,
      detail: seasonal.decisionPrompt || `${seasonal.name} requires a decision before Week ${seasonal.endWeek} closes.`,
    };
  }
}

export function bookedDayDecision(state: GameState, day: number, dayResult?: DayResult): WeekDecision | undefined {
  const deferred = state.schedule.decisionProgress?.deferred ?? [];
  const encounter = dayResult?.touchlineEncounter;
  if (encounter && !encounter.selectedOptionId && !deferred.includes("touchline:" + encounter.id)) {
    return {
      kind: "touchline",
      id: "touchline:" + encounter.id,
      day,
      target: encounter.id,
      title: encounter.headline,
      detail: `${WEEKDAY_NAMES[day]} · ${encounter.stakes}`,
    };
  }
  const activity = state.schedule.activities[day];
  if (!activity) return;
  const key = getInteractiveActivityCompletionKey(activity, day);
  if (activity.type !== "attendMatch" && activity.attendPersonally && canMarkPersonalVisit(activity) && !deferred.includes("watch:" + key)
    && isCurrentOwnerCommissionSlot(state, activity, day) && canAttendBookedMandateVisit(state, activity, day) && canRunEmployerTrial(state, activity)
    && (!dayResult || buildInteractivePlayerPool(dayResult, state).length > 0)
    && !state.completedInteractiveSessions?.includes(key)) return { kind: "watch", id: "watch:" + key, day,
    title: "You marked this visit to attend", detail: WEEKDAY_NAMES[day] + " · " + activity.observationGround!.groundName };
  if (activity.type === "writePlacementReport" && !activity.destinationClubId && activity.targetId && !deferred.includes("pitch:" + key)
    && getPlacementPitchOptions(state, activity.targetId)?.clubs.length) return { kind: "pitch", id: "pitch:" + key, day,
    title: "Choose a recipient club", detail: WEEKDAY_NAMES[day] + " · Your booked pitch has an eligible report and needs a recipient." };
}

export function nextWeekDecision(state: GameState, day: number, dayResult?: DayResult) {
  return weekOwnerDecision(state, day) ?? bookedDayDecision(state, day, dayResult);
}

function slotKeys(activities: (Activity | null)[]) {
  return activities.map((a, day) => a ? JSON.stringify([getInteractiveActivityCompletionKey(a, day), a.targetId,
    a.destinationClubId, a.observationGround?.pitchId, a.attendPersonally]) : "");
}

export function weekBookingChanged(state: GameState, sim: WeekSimulationState): boolean {
  const booked = slotKeys(state.schedule.activities);
  return slotKeys(sim.dayResults.map(d => d.activity)).some((key, index) => key !== booked[index]);
}

/** Only owner choices and elapsed slots are saved. Previewed players and future outcomes are regenerated by the usual week setup. */
export function decisionCheckpoint(state: GameState, sim: WeekSimulationState | null, day: number, pauseId?: string): WeekDecisionProgress {
  const previous = state.schedule.decisionProgress;
  return { day, slots: slotKeys(state.schedule.activities), deferred: previous?.deferred ?? [], pauseId,
    calls: sim ? sim.dayResults.slice(0, Math.min(day + 1, 7)).map(d => {
      const i = d.interaction;
      if (!i?.selectedOptionId) return null;
      return { selectedOptionId: i.selectedOptionId, focusedPlayerId: i.focusedPlayerId, focusedPlayerIds: i.focusedPlayerIds,
        resolutionMode: i.resolutionMode, delegationPolicyId: i.delegationPolicyId };
    }) : previous?.calls ?? [] };
}

export function restoreDecisionDays(state: GameState, sim: WeekSimulationState): WeekSimulationState {
  const saved = state.schedule.decisionProgress;
  if (!saved || !Array.isArray(saved.slots) || !Array.isArray(saved.calls) || !Number.isInteger(saved.day)) return sim;
  const keys = slotKeys(state.schedule.activities);
  const changed = keys.findIndex((key, index) => key !== saved.slots[index]);
  const day = Math.min(Math.max(0, saved.day), 6, changed < 0 ? 6 : changed);
  const days = sim.dayResults.map((d, i) => {
    const call = saved.calls[i];
    return i <= day && keys[i] === saved.slots[i] && d.interaction && call &&
      d.interaction.options.some(option => option.id === call.selectedOptionId)
      ? { ...d, interaction: { ...d.interaction, ...call } } : d;
  });
  const focus = days.slice(0, day + 1).map(d => d.interaction).findLast(i => i?.selectedOptionId === "focus" && i.focusedPlayerIds?.length);
  return { ...sim, currentDay: day, dayResults: days, ...(focus && { focusedYouthPlayerId: focus.focusedPlayerId, focusedYouthPlayerIds: focus.focusedPlayerIds }) };
}
