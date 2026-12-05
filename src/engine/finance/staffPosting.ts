import type { EmployeeAssignment } from "../core/types";
import { normalizeCountryKey } from "@/lib/country";

/** A posted field scout can cover only the posting's country. Office work has no field destination. */
export function postingAllowsAssignment(posting: string | undefined, assignment?: EmployeeAssignment,
  targetPlayerCountry?: string): boolean {
  if (!posting || !assignment || (assignment.type !== "scoutRegion" && assignment.type !== "scoutPlayer")) return true;
  const destination = normalizeCountryKey(assignment.type === "scoutRegion" ? assignment.targetRegion : targetPlayerCountry);
  return Boolean(destination && normalizeCountryKey(posting) === destination);
}
