import type { AgencyEmployee, AgencyEmployeeRole, EmployeeSkills, FinancialRecord, GameState } from "../core/types";
import { createRNG, type RNG } from "../rng";
import { getCountryDisplayName, normalizeCountryKey } from "@/lib/country";
import { getContactCoverageCountry, isContactAccessSuspended } from "../network/contacts";
import { getTravelEligibleCountryKeys } from "../world/countryAvailability";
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
  hiringSource?: string;
}

export function recruitmentStartWeek(week: number): number {
  return 1 + 4 * Math.floor((week - 1) / 4);
}

function localHiringMarkets(state: GameState): Map<string, string> {
  const markets = new Map<string, string>();
  const live = new Set(getTravelEligibleCountryKeys(state));
  const now = { season: state.currentSeason, week: state.currentWeek };
  const add = (region: string | undefined, source: string) => {
    const key = normalizeCountryKey(region);
    if (key && live.has(key) && !markets.has(key)) markets.set(key, source);
  };
  for (const trial of state.finances?.territoryTrials ?? []) {
    const contact = state.contacts?.[trial.contactId];
    if (contact && !contact.dormant && !isContactAccessSuspended(contact, now) && !trial.withdrawn
      && trial.started.season === now.season && trial.started.week <= now.week && trial.throughWeek >= now.week) {
      add(trial.country, trial.contactName);
    }
  }
  for (const contact of Object.values(state.contacts ?? {}).sort((a, b) => a.id.localeCompare(b.id))) {
    if (contact.relationship >= 60 && !contact.dormant && !isContactAccessSuspended(contact, now)) {
      add(getContactCoverageCountry(contact), contact.name);
    }
  }
  for (const office of state.finances?.satelliteOffices ?? []) {
    add(office.region, `your office in ${getCountryDisplayName(office.region)}`);
  }
  add(state.scout.homeCountry, "your headquarters");
  return markets;
}

/** New local connections add field applicants without changing anyone else's terms. */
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
  const localMarkets = localHiringMarkets(state);
  for (const profession of role ? [role] : ROLES) {
    const markets = createRNG(`${windowKey}:${profession}:regions`).shuffle(regions);
    const fieldRole = profession === "scout" || profession === "mentee";
    const slots: { slot: string | number; region?: string; source?: string }[] = [0, 1].map(slot => ({
      slot, region: fieldRole && markets.length ? markets[slot % markets.length] : undefined,
    }));
    if (fieldRole) {
      const advertised = new Set(slots.map(item => item.region));
      for (const [region, source] of localMarkets) {
        if (!advertised.has(region)) slots.push({ slot: "local-" + region, region, source });
      }
    }
    for (const { slot, region, source } of slots) {
      const rng = createRNG(`${windowKey}:${profession}:${slot}`);
      const id = `candidate_s${state.currentSeason}w${startWeek}_${profession}_${slot}_${rng.nextInt(0, 0x7fffffff).toString(36)}`;
      if (accepted.includes(id)) continue;
      const senior = typeof slot === "number" ? slot === 1 : rng.chance(0.4);
      const level = profession === "mentee" ? "trainee" : senior ? "senior" : "practitioner";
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
      candidates.push({
        id, name: generateEmployeeName(rng), role: profession, level, yearsExperience, experience,
        skills, quality, salary, regionSpecialization: region, ...(source && { hiringSource: source }),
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
