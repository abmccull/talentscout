import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import type { AgencyEmployee, GameState, PlacementReport, ScoutReport } from "@/engine/core/types";
import { openPlacementAftercare } from "@/engine/youth/placementAftercare";
import { createAlumniRecord } from "@/engine/youth/alumni";
import { createPlacementOffer } from "@/engine/youth/placementOffers";
import { availablePlacementStaff, completeStaffPlacementChecks, reservePlacementCheck } from "@/engine/finance/placementCheckAssignment";
import { useGameStore } from "@/stores/gameStore";
import { processWeeklyEconomy } from "@/stores/actions/weeklyEconomy";

let career: GameState;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Lee", scoutLastName: "Ward", scoutAge: 30, specialization: "youth", difficulty: "normal",
    worldSeed: "agency-alumni-visit", selectedCountries: ["england"], startingCountry: "england", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  career = useGameStore.getState().gameState!;
});

function desk(): GameState {
  const youth = Object.values(career.unsignedYouth)[0];
  const club = Object.values(career.clubs)[0];
  const employee: AgencyEmployee = { id: "helper", name: "Em Ward", role: "scout", quality: 11, salary: 800, morale: 78,
    fatigue: 8, hiredSeason: 1, hiredWeek: 1, experience: 45, weeklyLog: [], regionFocusWeeks: 2,
    currentAssignment: { type: "scoutRegion", targetRegion: "england", assignedWeek: 1, assignedSeason: 1 } };
  const report: ScoutReport = { id: "recommendation", caseId: "case", playerId: youth.player.id,
    scoutId: career.scout.id, submittedWeek: 1, submittedSeason: 1, attributeAssessments: [], strengths: [], weaknesses: [],
    conviction: "recommend", summary: "Can compete here.", estimatedValue: 1000, qualityScore: 80 };
  const pitch: PlacementReport = { id: "signing", reportId: report.id, caseId: report.caseId, unsignedYouthId: youth.id,
    targetClubId: club.id, scoutId: career.scout.id, week: 1, season: 1, conviction: "recommend",
    clubResponse: "accepted", qualityScore: 80, proposalMandate: { path: "independent" } };
  pitch.offer = { ...createPlacementOffer(career, pitch, youth, club, 46, 250), status: "signed" };
  const alumnus = createAlumniRecord(youth, club.id, 1, 1, { caseId: report.caseId, originatingReportId: report.id, placementReportId: pitch.id });
  alumnus.aftercare = { check: { id: "pathway", reason: "managerChanged", detail: "A new coach is in charge.", opened: { season: 1, week: 2 } } };
  return { ...career, currentWeek: 2, scout: { ...career.scout, careerPath: "independent", independentTier: 3 },
    reports: { [report.id]: report }, placementReports: { [pitch.id]: pitch }, alumniRecords: [alumnus],
    players: { ...career.players, [youth.player.id]: { ...youth.player, clubId: club.id } },
    finances: { ...career.finances!, careerPath: "independent", employees: [employee] } };
}

describe("a paid staff member's post-signing visit", () => {
  it("uses one employee week, attributes the result, and restores coverage without charging a second fee", () => {
    const state = desk();
    expect(openPlacementAftercare(state)?.id).toBe("pathway");
    useGameStore.setState({ gameState: state });
    useGameStore.getState().delegatePlacementCheck("pathway", "helper");
    const assigned = useGameStore.getState().gameState!;
    expect(assigned.schedule).toBe(state.schedule);
    expect(assigned.finances!.balance).toBe(state.finances!.balance);
    expect(assigned.finances!.employees[0].currentAssignment?.placementCheckId).toBe("pathway");
    expect(reservePlacementCheck(assigned, "pathway", "helper")).toBe(assigned);
    expect(completeStaffPlacementChecks(assigned)).toBe(assigned);
    useGameStore.getState().assignAgencyEmployee("helper", { type: "idle", assignedSeason: 1, assignedWeek: 2 });
    expect(useGameStore.getState().gameState).toBe(assigned);
    const loaded = structuredClone(assigned);
    const result = processWeeklyEconomy(loaded, loaded);
    const check = result.alumniRecords[0].aftercare?.check;
    expect(check).toMatchObject({ id: "pathway", author: "Em Ward", outcome: "checked", closed: { season: 1, week: 2 } });
    expect(check?.findings).toContain("other");
    expect(result.finances!.employees[0].currentAssignment).toEqual(state.finances!.employees[0].currentAssignment);
    expect(result.finances!.employees[0].weeklyLog.at(-1)?.action).toContain("Checked");
    expect(result.finances!.staffWorkProducts ?? []).toHaveLength(0);
    expect(Object.keys(result.reports)).toEqual(Object.keys(state.reports));
    expect(completeStaffPlacementChecks(result)).toBe(result);
  });

  it("rejects conflicting personal bookings, occupied field staff, and former employers", () => {
    const state = desk();
    const occupied = { ...state, schedule: { ...state.schedule, activities: [
      { type: "study" as const, description: "Check in", slots: 1, instanceId: "aftercare:pathway" }, ...state.schedule.activities.slice(1),
    ] } };
    expect(reservePlacementCheck(occupied, "pathway", "helper")).toBe(occupied);
    const closed = { ...state, schedule: { ...state.schedule, completed: true } };
    expect(reservePlacementCheck(closed, "pathway", "helper")).toBe(closed);
    const staff = state.finances!.employees[0];
    for (const employee of [{ ...staff, onLeave: true }, { ...staff, role: "administrator" as const },
      { ...staff, currentAssignment: { ...staff.currentAssignment!, fieldworkId: "client-job" } }]) {
      expect(availablePlacementStaff({ ...state, finances: { ...state.finances!, employees: [employee] } })).toHaveLength(0);
    }
    const next = reservePlacementCheck(state, "pathway", "helper");
    const changed = completeStaffPlacementChecks({ ...next, currentWeek: 3, scout: { ...next.scout, careerPath: "club" } });
    expect(changed.alumniRecords[0].aftercare?.check?.closed).toBeUndefined();
    expect(changed.finances!.employees[0].currentAssignment).toEqual(staff.currentAssignment);
  });

  it("honors an employee assigned on the last available week", () => {
    const state = { ...desk(), currentWeek: 5 };
    const booked = reservePlacementCheck(state, "pathway", "helper");
    expect(booked).not.toBe(state);
    const completed = completeStaffPlacementChecks({ ...booked, currentWeek: 6 });
    expect(completed.alumniRecords[0].aftercare?.check).toMatchObject({ author: "Em Ward", outcome: "checked" });
  });
});
