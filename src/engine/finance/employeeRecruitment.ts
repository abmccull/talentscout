import type { AgencyEmployee, AgencyEmployeeRole, EmployeeSkills, FinancialRecord, GameState } from "../core/types";
import { createRNG, type RNG } from "../rng";
import { normalizeCountryKey } from "@/lib/country";
import { getEmployeeSalaryBand } from "./employeeEconomics";
import { deriveQuality, generateEmployeeSkills } from "./employeeSkills";
import { getAgencyOperatingPolicyDefinition, normalizeAgencyStrategyState } from "./agencyStrategyState";

const ROLES: AgencyEmployeeRole[] = ["scout", "analyst", "administrator", "relationshipManager", "mentee"];

const FIRST_NAMES = [
  "James", "Maria", "David", "Sophie", "Marco", "Elena",
  "Carlos", "Anna", "Pierre", "Yuki", "Ahmed", "Ingrid",
  "Luis", "Sarah", "Dmitri", "Fatima", "Henrik", "Chiara",
];
const LAST_NAMES = [
  "Smith", "Garcia", "Mueller", "Rossi", "Martin", "Silva",
  "Chen", "Patel", "Kim", "Johansson", "Ali", "Dubois",
  "Santos", "Williams", "Petrov", "Tanaka", "Berg", "Costa",
];

export function generateEmployeeName(rng: RNG): string {
  return `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
}

export interface AgencyRecruitmentCandidate {
  id: string;
  name: string;
  role: AgencyEmployeeRole;
  level: NonNullable<AgencyEmployee["recruitment"]>["level"];
  yearsExperience: number;
  experience: number;
  skills: EmployeeSkills;
  quality: number;
  salary: number;
  regionSpecialization?: string;
}

export function recruitmentStartWeek(week: number): number {
  return 1 + 4 * Math.floor((week - 1) / 4);
}

/** Rebuild the same applications from immutable career identity throughout the window. */
export function getAgencyRecruitmentCandidates(state: GameState, role?: AgencyEmployeeRole): AgencyRecruitmentCandidate[] {
  const finances = state.finances;
  if (!finances || finances.careerPath !== "independent") return [];
  const startWeek = recruitmentStartWeek(state.currentWeek);
  const windowKey = `${state.runManifest.rootSeed}:recruitment:s${state.currentSeason}w${startWeek}`;
  const previous = finances.recruitmentWindow;
  const accepted = previous?.season === state.currentSeason && previous.startWeek === startWeek
    ? previous.acceptedCandidateIds : [];
  const selected = state.runManifest.selectedCountries?.length ? state.runManifest.selectedCountries : state.countries;
  const regions = [...new Set(selected.map(normalizeCountryKey).filter((value): value is string => !!value))].sort();
  const candidates: AgencyRecruitmentCandidate[] = [];
  for (const profession of role ? [role] : ROLES) {
    const markets = createRNG(`${windowKey}:${profession}:regions`).shuffle(regions);
    for (const slot of [0, 1]) {
      const rng = createRNG(`${windowKey}:${profession}:${slot}`);
      const id = `candidate_s${state.currentSeason}w${startWeek}_${profession}_${slot}_${rng.nextInt(0, 0x7fffffff).toString(36)}`;
      if (accepted.includes(id)) continue;
      const level = profession === "mentee" ? "trainee" : slot === 0 ? "practitioner" : "senior";
      const yearsExperience = level === "trainee" ? rng.nextInt(0, 1)
        : level === "senior" ? rng.nextInt(8, 18) : rng.nextInt(2, 6);
      const experience = Math.min(1500, yearsExperience * 75 + rng.nextInt(0, 30));
      const skills = generateEmployeeSkills(rng, profession);
      if (level === "senior") {
        skills.skill1 += 4;
        skills.skill2 += 4;
        skills.skill3 += 4;
      }
      const strength = rng.pick(["skill1", "skill2", "skill3"] as const);
      skills[strength] = Math.min(20, skills[strength] + 2);
      const quality = deriveQuality(skills);
      // An applicant's quoted terms stay fixed until this shortlist expires.
      const salary = getEmployeeSalaryBand({ role: profession, quality, experience }).marketRate;
      const fieldRole = profession === "scout" || profession === "mentee";
      candidates.push({
        id, name: generateEmployeeName(rng), role: profession, level, yearsExperience, experience,
        skills, quality, salary, regionSpecialization: fieldRole && markets.length ? markets[slot % markets.length] : undefined,
      });
    }
  }
  return candidates;
}

/** Graduates keep their skills and assignments and become full scouts on a new wage. */
export function getEmployeePromotionBlockReason(employee: AgencyEmployee, finances: FinancialRecord): string | undefined {
  if (employee.role !== "mentee") return "This position is already on full staff terms.";
  if (employee.onLeave || employee.activeTraining) return "The trainee must return to work before promotion.";
  if (!employee.skills || employee.skills.skill1 < 7 || employee.skills.skill2 < 7 || employee.experience < 120) {
    return "Earn 120 experience and reach 7 in both Coverage and Accuracy.";
  }
  if (finances.careerPath !== "independent" || (finances.independentTier ?? 1) < 3 || finances.office.tier === "home") {
    return "A full scout position requires agency founder tier and a staffed office.";
  }
  const policy = normalizeAgencyStrategyState(finances.agencyStrategyState)?.policy;
  if (policy && getAgencyOperatingPolicyDefinition(policy).blocksFixedCostGrowth) return "Your cash defence policy prevents a higher payroll.";
}

export function getEmployeePromotionOffer(employee: AgencyEmployee, employerReputation: number, finances: FinancialRecord) {
  if (getEmployeePromotionBlockReason(employee, finances)) return;
  return { monthlySalary: getEmployeeSalaryBand({ ...employee, role: "scout" }, employerReputation).marketRate };
}
