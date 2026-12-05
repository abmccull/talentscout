import { describe, expect, it } from "vitest";
import type { GameState, NewGameConfig, RetainerContract } from "@/engine/core/types";
import type { GoalkeeperMandate, MandateVisit } from "@/engine/core/types/goalkeeperMandate";
import { createScout } from "@/engine/scout/creation";
import { createRNG } from "@/engine/rng";
import { getAgencyRecruitmentCandidates } from "@/engine/finance/employeeRecruitment";
import { getAgencyCashCalendar, getPayrollCoverage } from "@/engine/finance/agencyCashCalendar";
import { hireRecruitmentCandidate } from "@/engine/finance/agency";
import { initializeFinances, settleWeeklyOperatingCash } from "@/engine/finance/expenses";

function career(week = 1) {
  const config: NewGameConfig = { scoutFirstName: "Ellis", scoutLastName: "Roy", scoutAge: 30, specialization: "youth",
    difficulty: "normal", worldSeed: "dated-cash", startingCountry: "england",
    skillAllocations: { technicalEye: 2, physicalAssessment: 1, psychologicalRead: 1, tacticalUnderstanding: 1,
      dataLiteracy: 1, playerJudgment: 1, potentialAssessment: 1 } };
  const scout = createScout(config, createRNG(config.worldSeed));
  return { scout, currentWeek: week, currentSeason: 1, countries: ["england"], difficulty: "normal",
    seed: config.worldSeed, runManifest: { rootSeed: config.worldSeed, selectedCountries: ["england"] },
    reports: {}, observations: {}, fixtures: {}, clubs: {}, youthTournaments: {},
    schedule: { activities: Array(7).fill(null), season: 1, week, completed: false },
    finances: initializeFinances(scout, "independent", "normal") } as GameState;
}

describe("dated cash decisions", () => {
  it("quotes a mid-period named hire against the actual pro-rated payday, including rent and off-payday stipend", () => {
    const state = career(3);
    const candidate = getAgencyRecruitmentCandidates(state, "mentee")[0];
    const before = JSON.stringify(state);
    const quote = getAgencyCashCalendar(state, { candidate, weeks: 5 });
    let live = hireRecruitmentCandidate(state, candidate.role, candidate.id)!;
    for (const row of quote) {
      const opening = live.balance;
      live = settleWeeklyOperatingCash(live, state.scout, row.date.week, row.date.season, 38, "normal", state);
      expect(row.balance).toBe(live.balance);
      expect(opening + row.entries.reduce((sum, e) => sum + e.amount, 0)).toBe(row.balance);
    }
    expect(quote[0].entries.some(e => e.label === "Starter scouting stipend")).toBe(true);
    expect(quote[0].payroll).toBe(0);
    expect(quote[1].payroll).toBe(Math.round(candidate.salary / 2));
    expect(quote[1].entries.some(e => e.label.includes("Rent") && e.amount < 0)).toBe(true);
    expect(quote[4].payroll).toBe(candidate.salary);
    expect(JSON.stringify(state)).toBe(before);
  });

  it("counts a delivered retainer once on the contractual date, excluding unearned work and hypothetical football outcomes", () => {
    const state = career();
    const contracted = { id: "keep", clubId: "town", monthlyFee: 500, requiredReportsPerMonth: 2,
      reportsDeliveredThisMonth: 2, status: "active", nextSettlementSeason: 1, nextSettlementWeek: 3 } as RetainerContract;
    state.finances!.retainerContracts = [contracted, { ...contracted, id: "open", monthlyFee: 1_000, reportsDeliveredThisMonth: 0 }];
    const rows = getAgencyCashCalendar(state);
    expect(rows.flatMap(r => r.entries).filter(e => e.label === "Retainer payment received").map(e => [e.date.week, e.amount])).toEqual([[3, 500]]);
    expect(rows[2].conditional.map(c => c.amount)).toContain(1_000);
    const quote = getAgencyCashCalendar(state, { events: [
      { date: {season: 1, week: 4}, label: "Cover Saturday", amount: -(rows[3].balance + 35) },
    ] });
    expect(quote[2].balance).toBe(rows[2].balance);
    expect(getPayrollCoverage(quote).firstShort).toMatchObject({ date: {season: 1, week: 4}, balance: -35 });
  });

  it("carries the twelve-period calendar over season rollover without billing a prepaid trip twice", () => {
    const state = career(38);
    state.scout.travelBooking = { destinationCountry: "Germany", departureWeek: 37, departureSeason: 1,
      returnWeek: 2, returnSeason: 2, isAbroad: true, cost: 900 };
    const rows = getAgencyCashCalendar(state, { weeks: 5 });
    expect(rows.filter(r => r.periodClose).map(r => [r.date.season, r.date.week])).toEqual([[1, 38], [2, 4]]);
    const travel = rows.flatMap(r => r.entries).filter(event => event.label === "Routine travel");
    expect(travel[0].amount - travel[1].amount).toBe(-100);
    expect(rows.flatMap(r => r.entries).some(event => event.amount === -900)).toBe(false);
  });

  it("reserves one-visit cover when booked and only puts club money into the calendar after earning it", () => {
    const state = career(2);
    const solo = getAgencyCashCalendar(state);
    const visit = { id: "saturday", role: "keeper", season: 1, week: 3, ground: {groundName: "Fen Common"},
      status: "booked", funded: true, coverFee: 85 } as MandateVisit;
    const mandate = { season: 1, deadlineWeek: 6, keeper: {name: "A. Fowler"}, visits: [visit], assessmentFee: 210 } as GoalkeeperMandate;
    state.finances!.goalkeeperMandate = mandate;
    const booked = getAgencyCashCalendar(state);
    expect(booked[1].balance - solo[1].balance).toBe(-130);
    expect(booked[2].balance - solo[2].balance).toBe(-130);
    state.finances!.goalkeeperMandate = { ...mandate, advice: {week: 5, sourceIds: ["first", "second"], verdict: "pass"},
      visits: [{ ...visit, status: "attended", travelPaid: 45 }] };
    const earned = getAgencyCashCalendar(state);
    expect(earned[1].balance - solo[1].balance).toBe(0);
    expect(earned[2].balance - solo[2].balance).toBe(45);
    expect(earned[5].balance - solo[5].balance).toBe(255);
    state.finances!.goalkeeperMandate = { ...state.finances!.goalkeeperMandate!, assessmentPaid: true,
      visits: [{ ...visit, status: "attended", travelPaid: 45, reimbursed: 45 }] };
    expect(getAgencyCashCalendar(state)).toEqual(solo);
  });

  it("settles an actual debt instalment before deciding whether a delegated Saturday can go ahead", () => {
    const state = career(2);
    state.finances = { ...state.finances!, balance: 200,
      starterBonus: { ...state.finances!.starterBonus, starterStipendWeeksRemaining: 0 },
      activeLoan: { id: "business", type: "business", principal: 180, monthlyInterestRate: 0, remainingBalance: 180,
        monthlyPayment: 180, status: "active", startSeason: 1, startWeek: 1, nextPaymentSeason: 1, nextPaymentWeek: 2 } };
    const fee = { date: {season: 1, week: 2}, label: "Fen Common delegate", amount: -100, requiresAvailableCash: true };
    const [row] = getAgencyCashCalendar(state, { weeks: 1, events: [fee] });
    expect(row.balance).toBe(20);
    expect(row.overdueDebt).toBe(0);
    expect(row.unfunded).toEqual([fee]);
    expect(row.entries.map(event => event.amount)).toEqual([-180]);
  });
});
