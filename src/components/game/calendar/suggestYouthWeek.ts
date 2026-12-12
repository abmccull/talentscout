import { addActivity, canScheduleActivity, getScheduledActivityInstances } from "@/engine/core/calendar";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import type { Activity, GameState } from "@/engine/core/types";
import { INTERACTIVE_ACTIVITIES } from "@/engine/observation/types";
import { fieldworkReports, findAvailableFieldwork } from "@/engine/finance/clientFieldwork";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { getFreshReportObservationIds, getLatestReportInScope } from "@/engine/reports/reportAccountability";

export interface SuggestedDay {
  day: number;
  activity: Activity;
}

type PlannerWork =
  | { kind: "report"; playerId: string; label: string }
  | { kind: "client"; offerId?: string; playerId?: string; label: string };

function preparedSubject(state: GameState, targetId?: string) {
  for (const item of Object.values(state.reportWorkItems ?? {})) {
    if (item.status !== "ready" || item.scoutId !== state.scout.id || (targetId && item.playerId !== targetId)) continue;
    const retained = item.freshObservationIds.map(id => state.observations[id])
      .filter(o => o?.scoutId === state.scout.id && o.playerId === item.playerId);
    if (!retained.length) continue;
    const previous = getLatestReportInScope(Object.values(state.reports), state.scout.id, item.playerId);
    if (!getFreshReportObservationIds(retained, previous, Object.values(state.reports)).length) continue;
    const entity = resolvePlayerEntity(state, item.playerId);
    if (entity && !entity.isRetired && !entity.unsignedYouth?.placed) return entity;
  }
}

/** A shortcut opens the real writer or client desk. Filing and delivery still need the scout's decision. */
export function nextPlannerWork(state: GameState): PlannerWork | undefined {
  if (state.scout.primarySpecialization !== "youth" || isWeekPlanningLocked(state)) return;
  const job = state.finances?.clientFieldwork?.find(j => j.status === "active");
  if (job?.question && job.due.week === state.currentWeek && job.due.season === state.currentSeason) {
    return { kind: "client", offerId: job.id, playerId: job.playerId, label: "Review advice due for " + (state.clubs[job.clubId]?.name ?? "your client") };
  }
  if (job && fieldworkReports(state, job).length) return { kind: "client", label: "Review report for " + (state.clubs[job.clubId]?.name ?? "your client") };
  const entity = preparedSubject(state, job?.playerId);
  if (entity) {
    return { kind: "report", playerId: entity.playerId, label: "Open prepared report · " + entity.player.firstName + " " + entity.player.lastName };
  }
  if (job) return { kind: "client", offerId: job.id, playerId: job.playerId, label: job.question ? "Review advice for " + (state.clubs[job.clubId]?.name ?? "your client") : "Review commission" };
  const match = findAvailableFieldwork(state);
  if (match) return { kind: "client", offerId: match.offer.id, playerId: match.playerId,
    label: `View £${match.offer.fee} brief · ${state.clubs[match.offer.clubId].name}` };
}

/** Fill the gaps around the scout's own bookings. Keep at most one new interactive watch. */
export function suggestYouthWeek(
  state: GameState,
  available: readonly Activity[],
  canBookDay?: (activity: Activity, day: number) => boolean,
): SuggestedDay[] {
  if (state.scout.primarySpecialization !== "youth" || isWeekPlanningLocked(state)) return [];
  let schedule = state.schedule;
  const booked = getScheduledActivityInstances(schedule).map(({ activity }) => activity);
  const suggestions: SuggestedDay[] = [];
  const client = state.finances?.clientFieldwork?.find(job => job.status === "active");
  const appointment = client?.visit;
  const reservedDay = appointment?.status === "open" && appointment.season === state.currentSeason
    && appointment.week === state.currentWeek ? appointment.day : undefined;

  // Leave an uncovered invitation available for the owner's choice, including across multi-day bookings.
  const leavesAppointmentOpen = (day: number, slots: number) =>
    reservedDay === undefined || reservedDay < day || reservedDay >= day + slots;

  function place(activity: Activity | undefined): boolean {
    if (!activity) return false;
    const day = schedule.activities.findIndex((_, index) =>
      leavesAppointmentOpen(index, activity.slots)
      && (!canBookDay || canBookDay(activity, index))
      && canScheduleActivity(schedule, activity, index, state.scout));
    if (day < 0) return false;
    schedule = addActivity(schedule, activity, day);
    suggestions.push({ day, activity });
    return true;
  }

  const option = (type: Activity["type"]) => available.find(activity => activity.type === type && !activity.hiddenLeagueId);
  const rest = option("rest");
  const isExhausted = state.scout.fatigue >= 85;
  if (state.scout.fatigue >= 70) place(rest);
  if (!isExhausted && !booked.some(activity => INTERACTIVE_ACTIVITIES.has(activity.type))) {
    // Preparation for an accepted commission takes precedence over another speculative lead.
    const clientTarget = client && !client.visit && !client.employeeId && !client.verifiedObservationId ? client.playerId : undefined;
    const followUp = option("followUpSession");
    const followed = followUp?.targetPool?.filter(target => state.watchlist.includes(target.id)) ?? [];
    // Alternate finding new prospects with returning to the shortlist. A paid client takes priority.
    const rotatingTarget = state.currentWeek % 2 === 0 && followed.length > 0
      ? followed[(Math.floor(state.currentWeek / 2) - 1) % followed.length]?.id : undefined;
    const playerId = clientTarget ?? rotatingTarget;
    const target = playerId && followUp?.targetPool?.find(entry => entry.id === playerId);
    const visit = target && followUp ? { ...followUp, targetId: target.id, targetPool: undefined } : undefined;
    if (!place(visit)) {
      if (!place(option("schoolMatch"))) place(option("streetFootball"));
    }
  }
  const hasPreparedWork = preparedSubject(state, client?.playerId);
  const hasReportEvidence = client?.question?.evidenceRule !== "commissionVisit" || Object.values(state.observations)
    .some(observation => observation.scoutId === state.scout.id && observation.playerId === client.playerId);
  if (!isExhausted && hasReportEvidence && !hasPreparedWork && !(client && fieldworkReports(state, client).length) && !booked.some(activity => activity.type === "writeReport" && (!client || activity.targetId === client.playerId))) {
    const writing = option("writeReport");
    const seen = new Set(Object.values(state.observations).filter(o => o.scoutId === state.scout.id).map(o => o.playerId));
    const reported = new Set(Object.values(state.reports).filter(r => r.scoutId === state.scout.id).map(r => r.playerId));
    const target = writing?.targetPool?.find(entry => client ? entry.id === client.playerId : seen.has(entry.id) && !reported.has(entry.id));
    if (target && writing) place({ ...writing, targetId: target.id, targetPool: undefined });
  }
  if (!isExhausted && !booked.some(activity => activity.type === "study")) place(option("study"));
  if (!isExhausted && state.scout.fatigue < 60 && !booked.some(activity => activity.type === "watchVideo")) {
    const video = option("watchVideo");
    if (video) {
      if (video.targetPool?.length) {
        const videoTarget = video.targetPool.find(entry => state.watchlist.includes(entry.id)) ?? video.targetPool[0];
        if (videoTarget) place({ ...video, targetId: videoTarget.id, targetPool: undefined });
      } else {
        place(video);
      }
    }
  }
  if (!isExhausted && state.scout.fatigue < 55 && !booked.some(activity => activity.type === "networkMeeting")) {
    const meeting = option("networkMeeting");
    if (meeting) {
      if (meeting.targetPool?.length) {
        const bestContact = [...meeting.targetPool].sort((a, b) => (b.relationship ?? 0) - (a.relationship ?? 0))[0];
        if (bestContact) place({ ...meeting, targetId: bestContact.id, targetPool: undefined });
      } else {
        place(meeting);
      }
    }
  }

  // Only fill remaining slots with recovery proportional to fatigue so fresh scouts
  // aren't flooded with 4 redundant rest days at 0% fatigue.
  const restLimit = isExhausted
    ? schedule.activities.length
    : state.scout.fatigue >= 55
      ? 2
      : 1;
  let restPlanned = suggestions.filter(({ activity }) => activity.type === "rest").length
    + booked.filter(activity => activity.type === "rest").length;
  for (let day = 0; rest && restPlanned < restLimit && day < schedule.activities.length; day++) {
    if (
      leavesAppointmentOpen(day, rest.slots)
      && (!canBookDay || canBookDay(rest, day))
      && canScheduleActivity(schedule, rest, day, state.scout)
    ) {
      schedule = addActivity(schedule, rest, day);
      suggestions.push({ day, activity: rest });
      restPlanned += 1;
    }
  }
  return suggestions;
}
