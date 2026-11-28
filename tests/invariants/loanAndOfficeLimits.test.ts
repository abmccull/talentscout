import { describe, expect, it } from "vitest";
import { createRNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";
import { initializeFinances } from "@/engine/finance/expenses";
import { getCreditScore } from "@/engine/finance/creditScore";
import { getLoanEligibility, processLoanPayment, repayLoanEarly, takeLoan } from "@/engine/finance/loans";
import { hireEmployee, upgradeOffice } from "@/engine/finance/agency";
import { assignEmployeeToSatellite, getSatelliteSetupCost, openSatelliteOffice, unassignEmployeeFromSatellite } from "@/engine/finance/internationalExpansion";

function finances() {
  const scout = createScout({
    scoutFirstName: "Test", scoutLastName: "Scout", scoutAge: 30, specialization: "youth",
    difficulty: "normal", worldSeed: "lease", startingCountry: "england", selectedCountries: ["england"],
    skillAllocations: {
      technicalEye: 2, physicalAssessment: 1, psychologicalRead: 1, tacticalUnderstanding: 1,
      dataLiteracy: 1, playerJudgment: 1, potentialAssessment: 1,
    },
  }, createRNG("lease"));
  return { ...initializeFinances(scout, "independent", "normal"), balance: 800, monthlyIncome: 5_000 };
}

describe("loan underwriting and earned credit", () => {
  it.each([["business", 1_000], ["equipment", 500], ["emergency", 250]] as const)(
    "requires the published minimum principal for a %s loan", (type, minimum) => {
      const opened = finances();
      expect(getLoanEligibility(opened, 2).offers[type]?.minAmount).toBe(minimum);
      for (const amount of [1, minimum - 1, minimum - 0.1, NaN, Infinity]) {
        expect(takeLoan(opened, type, amount, 1, 1, 2)).toBeNull();
      }
      const loan = takeLoan(opened, type, minimum, 1, 1, 2)?.activeLoan;
      expect(loan).toMatchObject({ principal: minimum, startWeek: 1, startSeason: 1, paymentsMade: 0 });
      expect(loan!.remainingBalance).toBeGreaterThan(minimum);
      expect(takeLoan(opened, type, minimum + 0.5, 1, 1, 2)?.activeLoan?.principal).toBe(minimum + 1);
    },
  );

  it("rejects same-week credit churn and enforces the eight-week interval across seasons", () => {
    const opened = finances();
    const borrowed = takeLoan(opened, "equipment", 501, 36, 1, 2, 38)!;
    expect(borrowed.activeLoan!.remainingBalance).toBe(742);
    const repaid = repayLoanEarly(borrowed, 36, 1)!;
    expect(getCreditScore(repaid)).toBe(getCreditScore(opened));
    expect(repaid.nextLoanEligibleAt).toEqual({ week: 6, season: 2 });
    expect(repayLoanEarly(repaid, 36, 1)).toBeNull();
    const reloaded = structuredClone(repaid);
    expect(getLoanEligibility(reloaded, 2, { week: 5, season: 2 }).eligible).toBe(false);
    expect(takeLoan(reloaded, "emergency", 250, 5, 2, 2, 38)).toBeNull();
    expect(takeLoan(reloaded, "emergency", 250, 6, 2, 2, 38)).not.toBeNull();
  });

  it("awards one point per full on-time installment and three once at completion", () => {
    const opened = finances();
    const borrowed = takeLoan(opened, "emergency", 250, 1, 1, 2)!;
    const score = getCreditScore(borrowed);
    const first = processLoanPayment(borrowed, 5, 1);
    expect(getCreditScore(first)).toBe(score + 1);
    expect(first.activeLoan?.paymentsMade).toBe(1);
    expect(processLoanPayment(first, 5, 1)).toBe(first);
    const early = repayLoanEarly(first, 5, 1)!;
    expect(getCreditScore(early)).toBe(score + 4);
    let scheduled = first;
    for (const week of [9, 13, 17]) scheduled = processLoanPayment(scheduled, week, 1);
    expect(scheduled.activeLoan).toBeUndefined();
    expect(getCreditScore(scheduled)).toBe(score + 7);
    expect(processLoanPayment(scheduled, 17, 1)).toBe(scheduled);
    const partial = processLoanPayment({ ...borrowed, balance: 1 }, 5, 1);
    expect(partial.activeLoan?.paymentsMade).toBe(0);
    expect(getCreditScore(repayLoanEarly({ ...partial, balance: 1_000 }, 6, 1)!)).toBe(getCreditScore(partial));
  });
});

describe("agency leases and satellite staffing", () => {
  it("charges an upgrade deposit once, requires an independent agency and enforces capacity on downsizing", () => {
    const initial = finances();
    expect(upgradeOffice({ ...initial, careerPath: "club" }, "coworking", 2, 1)).toBeNull();
    expect(upgradeOffice({ ...initial, balance: 199 }, "coworking", 2, 1)).toBeNull();
    const leased = upgradeOffice(initial, "coworking", 2, 1)!;
    expect(leased.balance).toBe(initial.balance - leased.office.monthlyCost);
    expect(leased.transactions.at(-1)).toMatchObject({ amount: -200, week: 2, season: 1 });
    expect(upgradeOffice(leased, "coworking", 2, 1)).toBe(leased);
    const staffed = hireEmployee(createRNG("office"), leased, "scout", 2, 1)!;
    expect(upgradeOffice(staffed, "home", 3, 1)).toBeNull();
    const reduced = upgradeOffice({ ...leased, balance: -50 }, "home", 3, 1)!;
    expect(reduced.balance).toBe(-50);
    expect(reduced.office.tier).toBe("home");
  });

  it("charges the quoted regional price and returns assigned employees to the main office", () => {
    const initial = { ...finances(), balance: 35_000 };
    expect(getSatelliteSetupCost("South Korea")).toBe(getSatelliteSetupCost("southkorea"));
    expect(getSatelliteSetupCost("southkorea")).not.toBe(getSatelliteSetupCost("ghana"));
    const quoted = getSatelliteSetupCost("ghANA");
    const opened = openSatelliteOffice(initial, "ghANA", 2, 1)!;
    expect(opened.balance).toBe(initial.balance - quoted);
    expect(opened.transactions.at(-1)?.amount).toBe(-quoted);
    expect(openSatelliteOffice(opened, "Ghana", 3, 1)).toBeNull();
    const leased = upgradeOffice(opened, "coworking", 3, 1)!;
    const staffed = hireEmployee(createRNG("satellite"), leased, "scout", 3, 1)!;
    const id = staffed.employees[0].id;
    const posted = assignEmployeeToSatellite(staffed, id, opened.satelliteOffices[0].id);
    expect(posted.satelliteOffices[0].employeeIds).toEqual([id]);
    const returned = unassignEmployeeFromSatellite(posted, id);
    expect(returned.satelliteOffices[0].employeeIds).toEqual([]);
    expect(returned.employees).toBe(staffed.employees);
    expect(unassignEmployeeFromSatellite(returned, id)).toBe(returned);
  });
});
