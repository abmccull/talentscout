import { describe, expect, it } from "vitest";
import type { FinancialRecord, GameState } from "@/engine/core/types";
import { getAgencyRecruitmentCandidates, getEmployeePromotionOffer } from "@/engine/finance/employeeRecruitment";
import { fireEmployee, hireRecruitmentCandidate, OFFICE_TIERS, processEmployeeWeek, promoteAgencyTrainee } from "@/engine/finance/agency";
import { enrollInTraining } from "@/engine/finance/employeeSkills";
import { getEmployeeSalaryBand } from "@/engine/finance/employeeEconomics";
import { RNG } from "@/engine/rng";

function stateAt(week = 1): GameState {
  return {
    scout: { reputation: 43, careerPath: "independent" },
    currentWeek: week, currentSeason: 1, countries: ["england", "brazil"],
    runManifest: { rootSeed: "independent-agency", selectedCountries: ["england", "brazil"] },
    finances: { careerPath: "independent", independentTier: 1, office: OFFICE_TIERS.home, balance: 3000,
      employees: [], transactions: [], satelliteOffices: [], staffWorkProducts: [], pendingEmployeeEvents: [] },
  } as unknown as GameState;
}

describe("agency recruitment and qualifications", () => {
  it("binds visible terms to the career, window and role across reloads and reputation changes", () => {
    const state = stateAt();
    const applications = getAgencyRecruitmentCandidates(state, "scout");
    const changed = structuredClone(state);
    changed.scout.reputation = 95;
    changed.currentWeek = 4;
    changed.countries.reverse();
    expect(getAgencyRecruitmentCandidates(changed, "scout")).toEqual(applications);
    const [practitioner, senior] = applications;
    expect(senior.yearsExperience).toBeGreaterThan(practitioner.yearsExperience);
    expect(senior.salary).toBeGreaterThan(practitioner.salary);
    expect(practitioner.regionSpecialization).not.toEqual(senior.regionSpecialization);
    const founder = { ...state.finances!, office: OFFICE_TIERS.small, independentTier: 3 as const };
    const eligible = { ...state, finances: founder };
    expect(hireRecruitmentCandidate({ ...eligible, currentWeek: 5 }, "scout", senior.id)).toBeNull();
    expect(hireRecruitmentCandidate(eligible, "analyst", senior.id)).toBeNull();
    expect(hireRecruitmentCandidate({ ...eligible, runManifest: { ...eligible.runManifest, rootSeed: "other-career" } }, "scout", senior.id)).toBeNull();
    const hired = hireRecruitmentCandidate(eligible, "scout", senior.id)!;
    expect(hired.employees[0]).toMatchObject({ name: senior.name, salary: senior.salary, skills: senior.skills,
      experience: senior.experience, regionSpecialization: senior.regionSpecialization, recruitment: { candidateId: senior.id } });
    expect(hired.balance).toBe(founder.balance);
    expect(hireRecruitmentCandidate({ ...eligible, finances: structuredClone(hired) }, "scout", senior.id)).toBeNull();
    const departed = fireEmployee(hired, hired.employees[0].id, 2, 1);
    expect(hireRecruitmentCandidate({ ...eligible, finances: { ...departed, transactions: [] } }, "scout", senior.id)).toBeNull();
  });

  it("develops one supervised home trainee into a salaried founder-tier scout", () => {
    const state = stateAt();
    const [trainee, second] = getAgencyRecruitmentCandidates(state, "mentee");
    const [senior] = getAgencyRecruitmentCandidates(state, "scout").slice(1);
    expect(trainee.salary).toBeLessThan(senior.salary);
    expect(hireRecruitmentCandidate(state, "scout", senior.id)).toBeNull();
    const hired = hireRecruitmentCandidate(state, "mentee", trainee.id)!;
    const employee = hired.employees[0];
    expect(hireRecruitmentCandidate({ ...state, finances: hired }, "mentee", second.id)).toBeNull();
    expect(getEmployeePromotionOffer(employee, state.scout.reputation, hired)).toBeUndefined();
    let finances: FinancialRecord = enrollInTraining(hired, employee.id, 2)!;
    expect(finances.balance).toBeLessThan(hired.balance);
    expect(finances.employees[0].onLeave).toBe(true);
    const rng = new RNG("home-training");
    const duration = finances.employees[0].activeTraining!.weeksRemaining;
    for (let week = 1; week <= duration; week++) finances = processEmployeeWeek(rng, finances, state.scout.reputation, week, 1);
    expect(finances.employees[0].skills!.skill2).toBe(trainee.skills.skill2 + 1);
    expect(finances.employees[0].recruitment!.startingSkills).toEqual(trainee.skills);
    const role = { type: "scoutRegion" as const, targetRegion: trainee.regionSpecialization, assignedWeek: duration + 1, assignedSeason: 1 };
    finances = { ...finances, employees: [{ ...finances.employees[0], currentAssignment: role }] };
    for (let week = duration + 1; week <= 38; week++) finances = processEmployeeWeek(rng, finances, state.scout.reputation, week, 1);
    const qualified = finances.employees[0];
    expect(qualified.experience).toBeGreaterThanOrEqual(120);
    expect(qualified.skills!.skill2).toBeGreaterThanOrEqual(7);
    expect(getEmployeePromotionOffer(qualified, state.scout.reputation, finances)).toBeUndefined();
    const founder = { ...finances, independentTier: 3 as const, office: OFFICE_TIERS.coworking };
    const offer = getEmployeePromotionOffer(qualified, state.scout.reputation, founder)!;
    expect(offer.monthlySalary).toBe(getEmployeeSalaryBand({ ...qualified, role: "scout" }, state.scout.reputation).marketRate);
    expect(promoteAgencyTrainee({ ...state, finances: founder }, employee.id, offer.monthlySalary - 1)).toBeNull();
    const promoted = promoteAgencyTrainee({ ...state, finances: founder }, employee.id, offer.monthlySalary)!;
    expect(promoted.employees[0]).toMatchObject({ id: employee.id, role: "scout", salary: offer.monthlySalary, currentAssignment: role,
      skills: qualified.skills, experience: qualified.experience, recruitment: employee.recruitment });
    expect(promoteAgencyTrainee({ ...state, finances: promoted }, employee.id, offer.monthlySalary)).toBeNull();
  });
});
