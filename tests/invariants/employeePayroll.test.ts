import { describe, expect, it } from "vitest";
import type { GameState, NewGameConfig } from "@/engine/core/types";
import { createScout } from "@/engine/scout/creation";
import { createRNG } from "@/engine/rng";
import { getAgencyRecruitmentCandidates } from "@/engine/finance/employeeRecruitment";
import { hireRecruitmentCandidate } from "@/engine/finance/agency";
import { getEarnedEmployeePay } from "@/engine/finance/employeePayroll";
import { endEmployeeContract, getDismissalCost } from "@/engine/finance/employeeDeparture";
import { calculateMonthlyExpenses, initializeFinances, processWeeklyFinances } from "@/engine/finance/expenses";
import { getEmployeePayEffects, normalizeEmployeeContract } from "@/engine/finance/employeeEconomics";
import { isFinancialPeriodClose } from "@/engine/core/annualization";
import { migrateFinancialRecord } from "@/engine/finance/saveMigration";

function hireAt(week: number) {
  const config: NewGameConfig = {
    scoutFirstName: "Pay", scoutLastName: "Roll", scoutAge: 30, specialization: "youth",
    difficulty: "normal", worldSeed: "payroll", startingCountry: "england",
    skillAllocations: { technicalEye: 2, physicalAssessment: 1, psychologicalRead: 1, tacticalUnderstanding: 1,
      dataLiteracy: 1, playerJudgment: 1, potentialAssessment: 1 },
  };
  const scout = createScout(config, createRNG("payroll"));
  const state = { scout, currentWeek: week, currentSeason: 1,
    countries: ["england"], runManifest: { rootSeed: "payroll", selectedCountries: ["england"] },
    finances: initializeFinances(scout, "independent", "normal") } as GameState;
  const [candidate] = getAgencyRecruitmentCandidates(state, "mentee");
  return { finances: hireRecruitmentCandidate(state, "mentee", candidate.id)!, scout };
}

describe("earned staff payroll", () => {
  it("finishes the legacy pay period and accrues future weeks without adding notice to the old contract", () => {
    const { finances, scout } = hireAt(2);
    const legacyEmployee = { ...finances.employees[0], recruitment: undefined };
    const legacy = { ...finances, employees: [legacyEmployee] };
    const beforePayday = processWeeklyFinances(legacy, scout, 3, 1, 38);
    expect(beforePayday.employees[0].accruedPay).toBeUndefined();
    const paid = processWeeklyFinances(beforePayday, scout, 4, 1, 38);
    expect(paid.expenses.employeeSalaries).toBe(legacyEmployee.salary);
    expect(paid.transactions.filter(tx => tx.employeeCredit?.kind === "salary")).toHaveLength(1);
    expect(getEarnedEmployeePay(paid.employees[0])).toBe(0);
    const reload = migrateFinancialRecord(JSON.parse(JSON.stringify(paid)), { ...scout, careerPath: "independent" });
    expect(processWeeklyFinances(reload, scout, 4, 1, 38)).toBe(reload);
    const worked = processWeeklyFinances(reload, scout, 5, 1, 38);
    const earned = Math.round(legacyEmployee.salary / 3);
    expect(getEarnedEmployeePay(worked.employees[0])).toBe(earned);
    expect(getDismissalCost(worked.employees[0])).toBe(0);
    const ended = endEmployeeContract(worked, legacyEmployee.id, "dismissed", { week: 6, season: 1 });
    expect(ended.balance).toBe(worked.balance - earned);
    expect(ended.transactions.at(-1)).toMatchObject({ amount: -earned, employeeCredit: { employeeId: legacyEmployee.id, kind: "salary" } });
    expect(endEmployeeContract(ended, legacyEmployee.id, "dismissed", { week: 6, season: 1 })).toBe(ended);
  });
  it("reloads an in-progress pay period and restores a founder tier held on the scout", () => {
    const { finances, scout } = hireAt(2);
    const working = processWeeklyFinances(finances, scout, 2, 1, 38);
    const loaded = migrateFinancialRecord(
      JSON.parse(JSON.stringify({ ...working, independentTier: undefined })),
      { ...scout, careerPath: "independent", independentTier: 3 },
    );
    expect(loaded.independentTier).toBe(3);
    expect(loaded.recruitmentWindow).toEqual(working.recruitmentWindow);
    expect(loaded.employees[0].accruedPay).toEqual(working.employees[0].accruedPay);
    expect(processWeeklyFinances(loaded, scout, 2, 1, 38)).toBe(loaded);
  });
  it.each([38, 46, 50])("pays exactly twelve contracted salaries over %i weeks and survives rollover", seasonLength => {
    const signed = hireAt(1);
    const { salary } = signed.finances.employees[0];
    let finances = signed.finances;
    for (let season = 1; season <= 2; season++) {
      for (let week = 1; week <= seasonLength; week++) {
        finances = processWeeklyFinances(finances, signed.scout, week, season, seasonLength);
        const duplicate = processWeeklyFinances(finances, signed.scout, week, season, seasonLength);
        expect(duplicate).toBe(finances);
        if (isFinancialPeriodClose(week, seasonLength)) {
          expect(getEarnedEmployeePay(finances.employees[0])).toBe(0);
          expect(finances.expenses.employeeSalaries).toBe(salary);
        }
      }
    }
    const payments = finances.transactions.filter(tx => tx.employeeCredit?.kind === "salary");
    expect(payments).toHaveLength(24);
    expect(payments.reduce((n, tx) => n - tx.amount, 0)).toBe(24 * salary);
  });

  it.each(["dismissed", "poached", "resigned", "practiceClosed", "distress"] as const)(
    "pays outstanding salary once on %s and keeps dismissal notice separate", reason => {
      const { finances, scout } = hireAt(2);
      const afterWork = processWeeklyFinances(finances, scout, 2, 1, 38);
      const employee = afterWork.employees[0];
      const earned = Math.round(employee.salary / 4);
      const notice = reason === "dismissed" ? getDismissalCost(employee) : 0;
      expect(getEarnedEmployeePay(employee)).toBe(earned);
      const ended = endEmployeeContract(structuredClone(afterWork), employee.id, reason, { week: 3, season: 1 });
      expect(ended.balance).toBe(afterWork.balance - earned - notice);
      expect(ended.transactions.filter(tx => tx.employeeCredit?.kind === "salary")).toHaveLength(1);
      expect(endEmployeeContract(ended, employee.id, reason, { week: 3, season: 1 })).toBe(ended);
      const close = processWeeklyFinances(ended, scout, 4, 1, 38);
      expect(close.transactions.filter(tx => tx.employeeCredit?.kind === "salary")).toHaveLength(1);
    });

  it("uses the rates actually worked following a mid-period raise and keeps the forecast at full wage", () => {
    const { finances, scout } = hireAt(2);
    const first = processWeeklyFinances(finances, scout, 2, 1, 38);
    const employee = first.employees[0];
    const salary = employee.salary + 50;
    const raised = { ...first, employees: [{ ...employee, salary }] };
    const third = processWeeklyFinances(raised, scout, 3, 1, 38);
    const close = processWeeklyFinances(third, scout, 4, 1, 38);
    expect(close.expenses.employeeSalaries).toBe(Math.round((employee.salary + 2 * salary) / 4));
    expect(calculateMonthlyExpenses(scout, close).employeeSalaries).toBe(salary);
    expect(close.transactions.findLast(tx => tx.employeeCredit?.kind === "salary")?.amount).toBe(-close.expenses.employeeSalaries);
    expect(getEarnedEmployeePay(close.employees[0])).toBe(0);
  });

  it("preserves an agreed trainee rate even after growth places it below the new market band", () => {
    const [employee] = hireAt(1).finances.employees;
    const specialist = { ...employee, quality: 20, experience: 1500 };
    const repaired = normalizeEmployeeContract(specialist, 100);
    expect(repaired.band.minimum).toBeGreaterThan(employee.salary);
    expect(repaired.employee.salary).toBe(employee.salary);
    expect(getEmployeePayEffects(specialist, 100).position).toBe("underMarket");
    expect(normalizeEmployeeContract({ ...specialist, salary: Number.NaN }, 100).employee.salary).toBe(repaired.band.marketRate);
  });
});
