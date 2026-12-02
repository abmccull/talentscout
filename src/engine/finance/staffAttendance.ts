import type { AgencyEmployee, EmployeeAssignment, GameState } from "../core/types";
import { getScoutHomeCountry } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";

/** A regional specialty describes expertise. A posting or a field assignment establishes presence. */
export function canAttendStaffVisit(
  state: GameState,
  employee: AgencyEmployee,
  country: string | undefined,
  roster: readonly string[],
  priorAssignment: EmployeeAssignment | undefined,
): boolean {
  const destination = normalizeCountryKey(country);
  if (!destination || employee.onLeave || employee.activeTraining ||
    (employee.role !== "scout" && employee.role !== "mentee")) return false;
  const office = state.finances?.satelliteOffices?.find(item => item.employeeIds.includes(employee.id));
  if (office && normalizeCountryKey(office.region) !== destination) return false;
  if (priorAssignment?.type === "scoutRegion") return normalizeCountryKey(priorAssignment.targetRegion) === destination;
  if (priorAssignment?.type === "scoutPlayer") return roster.includes(priorAssignment.targetPlayerId ?? "");
  if (priorAssignment && priorAssignment.type !== "idle") return false;
  return Boolean(office) || normalizeCountryKey(getScoutHomeCountry(state.scout)) === destination;
}
