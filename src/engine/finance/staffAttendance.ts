import type { AgencyEmployee, EmployeeAssignment, FinancialRecord, GameDate, GameState } from "../core/types";
import { getScoutHomeCountry } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { isInStaffTraining } from "./employeeSkills";

/** A delegated fixture uses the observer's weekly field assignment, including after its report is filed. */
export function hasWeeklyFixtureDuty(finances: FinancialRecord | undefined, employeeId: string, date: GameDate, exceptFixtureId?: string) {
  return Boolean(finances?.goalkeeperMandate?.visits.some(visit => visit.id !== exceptFixtureId && visit.cover === employeeId
    && visit.status === "booked" && visit.season === date.season && visit.week === date.week)
    || finances?.ordinaryFixtureBookings?.some(visit => visit.id !== exceptFixtureId && visit.observerId === employeeId
      && visit.season === date.season && visit.week === date.week)
    || finances?.staffWorkProducts?.some(work => work.fixtureVisit && work.fixtureVisit.id !== exceptFixtureId &&
      work.employeeId === employeeId && work.createdSeason === date.season && work.createdWeek === date.week));
}

/** A regional specialty describes expertise. A posting or a field assignment establishes presence. */
export function canAttendStaffVisit(
  state: GameState,
  employee: AgencyEmployee,
  country: string | undefined,
  roster: readonly string[],
  priorAssignment: EmployeeAssignment | undefined,
  date: GameDate = { season: state.currentSeason, week: state.currentWeek },
  exceptFixtureId?: string,
): boolean {
  const destination = normalizeCountryKey(country);
  if (!destination || employee.onLeave || isInStaffTraining(employee, date) || hasWeeklyFixtureDuty(state.finances, employee.id, date, exceptFixtureId) ||
    (employee.role !== "scout" && employee.role !== "mentee")) return false;
  const office = state.finances?.satelliteOffices?.find(item => item.employeeIds.includes(employee.id));
  if (office && normalizeCountryKey(office.region) !== destination) return false;
  if (priorAssignment?.type === "scoutRegion") return normalizeCountryKey(priorAssignment.targetRegion) === destination;
  if (priorAssignment?.type === "scoutPlayer") return roster.includes(priorAssignment.targetPlayerId ?? "");
  if (priorAssignment && priorAssignment.type !== "idle") return false;
  return Boolean(office) || normalizeCountryKey(getScoutHomeCountry(state.scout)) === destination;
}
