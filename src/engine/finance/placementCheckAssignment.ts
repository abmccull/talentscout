import type { AgencyEmployee, GameDate, GameState } from "../core/types";
import { gameWeeksBetween } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { openPlacementAftercare, settlePlacementAftercareCheck } from "../youth/placementAftercare";
import { isAgencyCareer } from "./agency";

export function availablePlacementStaff(state: GameState): AgencyEmployee[] {
  const f = state.finances;
  if (!f || isWeekPlanningLocked(state) || !isAgencyCareer(state.scout, f)) return [];
  return f.employees.filter(e => (e.role === "scout" || e.role === "mentee") && !e.onLeave
    && !e.activeTraining && !e.currentAssignment?.fieldworkId && !e.currentAssignment?.placementCheckId
    && !f.satelliteOffices.some(office => office.employeeIds.includes(e.id)));
}

export function reservePlacementCheck(state: GameState, eventId: string, employeeId: string): GameState {
  const f = state.finances;
  if (!f || (f.lastEmployeeWorkWeek?.season === state.currentSeason && f.lastEmployeeWorkWeek.week === state.currentWeek)
    || f.employees.some(e => e.currentAssignment?.placementCheckId === eventId)
    || state.schedule.activities.some(slot => slot?.instanceId === "aftercare:" + eventId)) return state;
  const employee = availablePlacementStaff(state).find(e => e.id === employeeId);
  const event = openPlacementAftercare(state);
  if (!employee || !event || event.id !== eventId) return state;
  return { ...state, finances: { ...f, employees: f.employees.map(e => e.id === employeeId ? {
    ...e, currentAssignment: {
      type: "scoutPlayer", targetPlayerId: event.playerId, targetClubId: event.clubId, placementCheckId: eventId,
      assignedWeek: state.currentWeek, assignedSeason: state.currentSeason, resumeAfterPlacementCheck: e.currentAssignment,
    },
  } : e) } };
}

/** Called after this week's normal employee work and payroll. The reserved scout has already used their capacity. */
export function completeStaffPlacementChecks(state: GameState, completedWeek?: GameDate): GameState {
  const staff = state.finances?.employees;
  if (!staff?.some(e => e.currentAssignment?.placementCheckId)) return state;
  let result = state;
  for (const employee of staff) {
    const job = employee.currentAssignment;
    if (!job?.placementCheckId) continue;
    const completingBookedWeek = completedWeek?.season === job.assignedSeason && completedWeek.week === job.assignedWeek;
    if (state.currentSeason < job.assignedSeason || (state.currentSeason === job.assignedSeason
      && (state.currentWeek < job.assignedWeek || (state.currentWeek === job.assignedWeek && !completingBookedWeek)))) continue;
    const f = result.finances!;
    const eligible = isAgencyCareer(result.scout, f) && !employee.onLeave && !employee.activeTraining
      && (employee.role === "scout" || employee.role === "mentee")
      && !f.satelliteOffices.some(office => office.employeeIds.includes(employee.id));
    const booked = { season: job.assignedSeason, week: job.assignedWeek };
    const earnedOn = gameWeeksBetween(state.fixtures, booked, { week: state.currentWeek, season: state.currentSeason }) === 1
      ? booked : undefined;
    const event = eligible ? openPlacementAftercare(result, earnedOn) : undefined;
    const settled = event?.id === job.placementCheckId && event.playerId === job.targetPlayerId && event.clubId === job.targetClubId
      ? settlePlacementAftercareCheck(result, job.placementCheckId, employee.name, earnedOn)
      : result;
    const completed = settled !== result;
    const log = { week: state.currentWeek, season: state.currentSeason, action: completed
      ? "Checked the signed player's pathway. The finding is in the placement record."
      : "The placement visit could not take place. Regular duties resumed." };
    result = { ...settled, finances: { ...settled.finances!, employees: settled.finances!.employees.map(e => e.id === employee.id
      ? { ...e, currentAssignment: job.resumeAfterPlacementCheck, weeklyLog: [...e.weeklyLog, log].slice(-8) }
      : e) } };
  }
  return result;
}
