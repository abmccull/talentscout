import type { Club, Position } from "../core/types";
import type { GoalkeeperMandate, MandateProspectRole, MandateVisit } from "../core/types/goalkeeperMandate";
import { getClubScoutingBudget } from "./reportMarketplace";

export const MANDATE_TRAVEL = 45;
export const MIN_ASSESSMENT_FEE = 140;
export const MAX_ASSESSMENT_FEE = 280;

export function mandateTrialist(mandate: GoalkeeperMandate) {
  return mandate.advice?.alternative?.prospect ?? mandate.keeper;
}

export function mandateVisitSubject(mandate: GoalkeeperMandate, visit: MandateVisit) {
  return visit.purpose === "trial" ? mandateTrialist(mandate) : mandate[visit.role];
}

/** Two funded visits are reserved separately from the opinion fee. */
export function availableAssessmentFee(club: Club): number {
  return Math.floor((Math.min(club.budget, getClubScoutingBudget(club)) - 2 * MANDATE_TRAVEL) / 10) * 10;
}

const roleNames: Record<Position, string> = {
  GK: "goalkeeper", CB: "centre-back", LB: "left-back", RB: "right-back", CDM: "defensive midfielder",
  CM: "central midfielder", CAM: "attacking midfielder", LW: "left winger", RW: "right winger", ST: "striker",
};
export function mandateRoleName(m: GoalkeeperMandate, role: MandateProspectRole = "keeper") {
  const position = m[role].position;
  return position ? roleNames[position] : role === "keeper" ? "goalkeeper" : "winger";
}
