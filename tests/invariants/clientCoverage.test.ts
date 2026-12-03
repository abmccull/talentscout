import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AgencyEmployee, ClientFieldwork, GameState, Observation } from "@/engine/core/types";
import { addActivity, createWeekSchedule } from "@/engine/core/calendar";
import { bookOwnerCommissionVisit, buildCommissionVisit, commissionVisitEvidence, delegateCommissionVisit,
  eligibleCoverageStaff, isCommissionVisitSource, offerVisitRestriction, releaseCommissionEmployee, settleCommissionCoverage } from "@/engine/finance/clientCoverage";
import { clientAdviceEvidence, deliverClientAdvice } from "@/engine/finance/clientFieldwork";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { useGameStore } from "@/stores/gameStore";
import { buildInteractivePlayerPool } from "@/components/game/WeekSimulationScreen";
import { isHalfTimePhase } from "@/engine/observation/session";
import { resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { getTravelEligibleCountryKeys } from "@/engine/world/countryAvailability";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }), isSupabaseCloudSaveActive: async () => false,
}));

const store = useGameStore.getState;
let base: GameState;
let client: string;
let own: string;
const employee: AgencyEmployee = { id: "field-scout", name: "Tess Park", role: "scout", quality: 12,
  salary: 350, morale: 70, fatigue: 6, hiredWeek: 1, hiredSeason: 1, experience: 5, regionFocusWeeks: 2, weeklyLog: [],
  currentAssignment: { type: "scoutRegion", targetRegion: "england", assignedWeek: 1, assignedSeason: 1 } };
const current = (s: GameState) => s.finances!.clientFieldwork![0];
beforeAll(async () => {
  await store().startNewGame({ scoutFirstName: "Dee", scoutLastName: "Mills", scoutAge: 30, specialization: "youth",
    worldSeed: "client-coverage-regression", selectedCountries: ["england"], startingCountry: "england",
    difficulty: "normal", openingMode: "desk", skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  const start = store().gameState!;
  [client, own] = Object.values(start.unsignedYouth).filter(y => y.country === "england" && !y.player.injured).map(y => y.player.id);
  const known = (id: string): Observation => ({ id: "original-" + id, playerId: id, scoutId: start.scout.id,
    week: 1, season: 1, context: "schoolMatch", notes: [], flaggedMoments: [],
    attributeReadings: [{ attribute: "passing", perceivedValue: 10, confidence: 0.55, observationCount: 1 }] });
  base = { ...start, schedule: createWeekSchedule(1, 1), observations: { a: known(client), b: known(own) },
    scout: { ...start.scout, careerPath: "independent", independentTier: 3, fatigue: 0 },
    finances: { ...start.finances!, careerPath: "independent", independentTier: 3, employees: [employee] } };
  const job: ClientFieldwork = { id: "named-client-visit", kind: "brief", playerId: client,
    clubId: Object.keys(base.clubs)[0], fee: 150, opened: { week: 1, season: 1 }, due: { week: 3, season: 1 }, status: "active" };
  job.visit = buildCommissionVisit(base, job)!;
  base = { ...base, finances: { ...base.finances!, clientFieldwork: [job] } };
});

describe("commissioned date and staff coverage", () => {
  it("requires a field scout's standing assignment and satellite posting to agree in either order", () => {
    const abroad = getTravelEligibleCountryKeys(base).find(country => country !== "england");
    expect(abroad, "generated overseas player pool").toBeTruthy();
    const office = { id: "overseas-office", region: abroad!, employeeIds: [], maxEmployees: 2,
      monthlyCost: 1200, qualityBonus: 0.1, openedWeek: 1, openedSeason: 1 };
    const available = { ...base, countries: ["england"], finances: { ...base.finances!,
      employees: [{ ...employee, currentAssignment: undefined }], satelliteOffices: [office] } };
    const assignment = { type: "scoutRegion" as const, targetRegion: "England", assignedWeek: 1, assignedSeason: 1 };
    useGameStore.setState({ gameState: available });
    store().assignAgencyEmployee(employee.id, assignment);
    store().assignEmployeeToAgencySatellite(employee.id, office.id);
    expect(store().gameState!.finances!.satelliteOffices[0].employeeIds).toEqual([]);
    useGameStore.setState({ gameState: available });
    store().assignEmployeeToAgencySatellite(employee.id, office.id);
    store().assignAgencyEmployee(employee.id, assignment);
    store().assignAgencyEmployee(employee.id, { type: "scoutPlayer", targetPlayerId: client, assignedWeek: 1, assignedSeason: 1 });
    expect(store().gameState!.finances!.employees[0].currentAssignment).toBeUndefined();
    store().assignAgencyEmployee(employee.id, { ...assignment, targetRegion: office.region });
    expect(store().gameState!.finances!.employees[0].currentAssignment?.targetRegion).toBe(office.region);
  });

  it("turns an assigned Brazilian office into a real overseas visit and preserves the owner's day", async () => {
    await store().startNewGame({ scoutFirstName: "Dee", scoutLastName: "Mills", scoutAge: 30, specialization: "youth",
      worldSeed: "satellite-client-visit", selectedCountries: ["england", "brazil"], startingCountry: "england",
      difficulty: "normal", openingMode: "desk", skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
    const start = store().gameState!;
    const prospect = Object.values(start.unsignedYouth).find(y => y.country === "brazil" && !y.player.injured)!;
    const worker = { ...employee, currentAssignment: undefined, regionSpecialization: "brazil" };
    const finances = { ...base.finances!, office: { ...base.finances!.office, tier: "professional" as const },
      employees: [worker], balance: 10_000 };
    const world: GameState = { ...start, scout: { ...base.scout, homeCountry: "england" }, finances };
    const brazilianClub = Object.values(world.clubs).find(club => world.leagues[club.leagueId]?.country.toLowerCase() === "brazil");
    expect(brazilianClub).toBeDefined();
    const job: ClientFieldwork = { ...current(base), playerId: prospect.player.id, clubId: brazilianClub!.id };
    job.visit = buildCommissionVisit(world, job)!;
    expect(job.visit.ground.country).toBe("brazil");
    const offered = { ...world, finances: { ...finances, clientFieldwork: [job] } };
    expect(eligibleCoverageStaff(offered, job)).toHaveLength(0);
    useGameStore.setState({ gameState: offered });
    store().openAgencySatelliteOffice("brazil");
    const opened = store().gameState!.finances!;
    expect(opened.balance).toBe(4_000);
    store().assignEmployeeToAgencySatellite(worker.id, opened.satelliteOffices[0].id);
    const stationed = store().gameState!;
    expect(eligibleCoverageStaff(stationed, job).map(e => e.id)).toEqual([worker.id]);
    const booked = delegateCommissionVisit(stationed, job, worker.id);
    expect(booked.schedule).toEqual(stationed.schedule);
    const completed = settleCommissionCoverage({ ...booked, currentWeek: 2 }, booked);
    expect(commissionVisitEvidence(completed, current(completed))[0]?.sourceId).toBe(job.visit.sourceId);
    useGameStore.setState({ gameState: booked });
    store().unassignEmployeeFromAgencySatellite(worker.id);
    const moved = store().gameState!;
    expect(current(settleCommissionCoverage({ ...moved, currentWeek: 2 }, moved)).visit?.status).toBe("missed");
  });

  it("publishes a reproducible date, actual ground and eligible squad before assignment", () => {
    const job = current(base);
    expect(buildCommissionVisit(JSON.parse(JSON.stringify(base)), job)).toEqual(job.visit);
    expect(job.visit!.roster).toContain(client);
    expect(job.visit!.ground).toMatchObject({ country: "england", season: 1, week: 1, day: job.visit!.day });
    const dates = new Set(Array.from({ length: 10 }, (_, i) =>
      buildCommissionVisit({ ...base, currentWeek: i + 1 }, { ...job, due: { season: 1, week: 15 } })!.day));
    expect(dates.size).toBeGreaterThan(3);
    expect(eligibleCoverageStaff(base, job).map(e => e.id)).toEqual([employee.id]);
    for (const unavailable of [{ onLeave: true }, { activeTraining: { skillIndex: 1 as const, skillName: "Networks", weeksRemaining: 2, cost: 90 } },
      { currentAssignment: { ...employee.currentAssignment!, targetRegion: "brazil" } }, { role: "analyst" as const }]) {
      const state = { ...base, finances: { ...base.finances!, employees: [{ ...employee, ...unavailable }] } };
      expect(delegateCommissionVisit(state, job, employee.id)).toBe(state);
    }
  });

  it("uses one member of staff's capacity while the owner covers a different player on the same day", async () => {
    const job = current(base), visit = job.visit!;
    const booked = bookOwnerCommissionVisit(base, job);
    const assigned = delegateCommissionVisit(booked, job, employee.id);
    expect(assigned.schedule.activities[visit.day]).toBeNull();
    expect(current(assigned).visit?.status).toBe("assigned");
    expect(settleCommissionCoverage(assigned, assigned)).toBe(assigned);
    expect(bookOwnerCommissionVisit(assigned, current(assigned))).toBe(assigned);
    expect(releaseCommissionEmployee(assigned, current(assigned)).finances!.employees[0].currentAssignment).toEqual(employee.currentAssignment);
    useGameStore.setState({ gameState: JSON.parse(JSON.stringify(assigned)), weekSimulation: null, activeSession: null });
    store().scheduleActivity({ type: "followUpSession", slots: 1, targetId: own, description: "Personal return" }, visit.day);
    expect(store().gameState!.schedule.activities[visit.day]?.targetId).toBe(own);
    store().startWeekSimulation();
    await store().fastForwardWeek();
    const finished = store().gameState!;
    expect(current(finished).visit?.status).toBe("attended");
    const [source] = commissionVisitEvidence(finished, current(finished));
    expect(source).toMatchObject({ playerId: client, sourceId: visit.sourceId });
    const note = current(finished).staffNote!;
    expect(source.label).toContain(note.readings[0]);
    expect(source.attributes).toEqual(note.attributes);
    for (const changed of [{ date: { week: visit.week + 1, season: visit.season } }, { employeeId: "wrong employee" },
      { sourceId: "different pitch" }, { readings: [] }]) {
      const forged = { ...current(finished), staffNote: { ...note, ...changed } };
      expect(commissionVisitEvidence({ ...finished, finances: { ...finished.finances!, clientFieldwork: [forged] } }, forged)).toEqual([]);
    }
    expect(isCommissionVisitSource(finished, current(finished), source.id)).toBe(true);
    expect(Object.values(finished.observations).some(o => o.playerId === own && o.activityInstanceId)).toBe(true);
    expect(Object.values(finished.observations).some(o => o.watchSourceId === visit.sourceId)).toBe(false);
    expect(finished.finances!.employees.find(e => e.id === employee.id)?.currentAssignment).toEqual(employee.currentAssignment);
    expect(finished.finances!.staffWorkProducts?.filter(p => p.employeeId === employee.id) ?? []).toHaveLength(0);
    expect(finished.finances!.transactions.some(t => t.referenceId === "fieldwork:" + job.id)).toBe(false);
  }, 60_000);

  it("declines an unreachable mandatory visit and records no reading if the player cannot attend", () => {
    const job = current(base);
    const forcedRest = { ...base, scout: { ...base.scout, fatigue: 100 }, finances: { ...base.finances!, employees: [] } };
    const question = { kind: "secondWatch", evidenceRule: "commissionVisit", scope: "single", prompt: "Second look?", decisionContext: "Upcoming trial",
      positions: [], minimumSources: 1, maxAge: 21 } as const;
    const mandatory = { ...job, question: { ...question, positions: [] } };
    expect(offerVisitRestriction(forcedRest, mandatory, client)).toBeTruthy();
    expect(offerVisitRestriction(base, mandatory, client)).toBeUndefined();
    const assigned = delegateCommissionVisit(base, job, employee.id);
    const row = Object.values(assigned.unsignedYouth).find(y => y.player.id === client)!;
    const injured = { ...assigned, unsignedYouth: { ...assigned.unsignedYouth, [row.id]: { ...row, player: { ...row.player, injured: true } } } };
    const finished = settleCommissionCoverage(injured, injured);
    expect(current(finished).visit!.status).toBe("missed");
    expect(current(finished).staffNote).toBeUndefined();
    expect(commissionVisitEvidence(finished, current(finished))).toEqual([]);
    expect(settleCommissionCoverage(finished, injured)).toBe(finished);
  });

  it("locks elapsed appointments while preserving earlier attendance and the employee's independent calendar", () => {
    const template = current(base);
    const subject = Object.values(base.unsignedYouth).map(y => y.player.id).find(playerId => {
      const day = buildCommissionVisit(base, { ...template, playerId })?.day;
      return day !== undefined && day > 0 && day < 6;
    })!;
    const visit = buildCommissionVisit(base, { ...template, playerId: subject })!;
    const job: ClientFieldwork = { ...template, playerId: subject, visit, question: { kind: "secondWatch", evidenceRule: "commissionVisit",
      scope: "single", prompt: "Second look?", decisionContext: "Trial place", minimumSources: 1, positions: [], maxAge: 21 } };
    const state = { ...base, finances: { ...base.finances!, clientFieldwork: [job] } };
    const paused = (s: GameState, day: number): GameState => ({ ...s, schedule: { ...s.schedule,
      decisionProgress: { day, slots: [], calls: [], deferred: [] } } });
    const overdue = paused(state, visit.day + 1);
    expect(buildCommissionVisit(overdue, job)).toBeUndefined();
    expect(offerVisitRestriction(overdue, job, subject)).toContain("passed");
    expect(eligibleCoverageStaff(overdue, job)).toEqual([]);
    expect(delegateCommissionVisit(overdue, job, employee.id)).toBe(overdue);
    expect(bookOwnerCommissionVisit(overdue, job)).toBe(overdue);
    const missed = settleCommissionCoverage({ ...overdue, currentWeek: 2 }, overdue);
    expect(current(missed).visit?.status).toBe("missed");
    expect(commissionVisitEvidence(missed, current(missed))).toEqual([]);

    const started = addActivity(state.schedule, { type: "schoolMatch", slots: 2, description: "School fixture" }, visit.day - 1);
    const busy = paused({ ...state, schedule: started }, visit.day);
    expect(offerVisitRestriction({ ...busy, finances: { ...busy.finances!, employees: [] } }, job, subject)).toBeTruthy();
    expect(offerVisitRestriction(busy, job, subject)).toBeUndefined();
    expect(buildCommissionVisit(busy, job)).toEqual(visit);
    expect(bookOwnerCommissionVisit(busy, job)).toBe(busy);
    expect(eligibleCoverageStaff(paused(state, visit.day - 1), job).map(e => e.id)).toContain(employee.id);
    const committed = delegateCommissionVisit(busy, job, employee.id);
    expect(committed.schedule.activities[visit.day]?.type).toBe("schoolMatch");
    const after = paused(committed, visit.day + 1);
    const settled = settleCommissionCoverage({ ...after, currentWeek: 2 }, after);
    expect(current(settled).visit?.status).toBe("attended");
    expect(commissionVisitEvidence(settled, current(settled))[0].sourceId).toBe(visit.sourceId);

    const booked = bookOwnerCommissionVisit(paused(state, visit.day), job);
    const key = getInteractiveActivityCompletionKey(booked.schedule.activities[visit.day]!, visit.day);
    const attended = paused({ ...booked, completedInteractiveSessions: [key] }, visit.day + 1);
    expect(current(settleCommissionCoverage({ ...attended, currentWeek: 2 }, attended)).visit?.status).toBe("attended");
  });

  it.each(["summary", "interpreted", "bookmark", "unmarked"] as const)("settles owner %s attendance on the actual source and never assigns staff credit", async (mode) => {
    const job: ClientFieldwork = { ...current(base), question: { kind: "secondWatch", evidenceRule: "commissionVisit", scope: "single",
      prompt: "What did you see?", decisionContext: "Trial place", minimumSources: 1, positions: [], maxAge: 21 } };
    const visit = job.visit!;
    const solo = { ...base, finances: { ...base.finances!, employees: [], clientFieldwork: [job] } };
    const booked = bookOwnerCommissionVisit(solo, job);
    const activity = booked.schedule.activities[visit.day]!;
    const key = getInteractiveActivityCompletionKey(activity, visit.day);
    useGameStore.setState({ gameState: booked, weekSimulation: null, activeSession: null });
    store().scheduleActivity({ type: "followUpSession", targetId: own, slots: 1, description: "Personal return" }, visit.day);
    expect(store().gameState!.schedule.activities[visit.day]?.commissionVisitId).toBe(job.id);
    store().startWeekSimulation();
    if (mode !== "summary") {
      const day = store().weekSimulation!.dayResults[visit.day];
      store().startObservationSession(activity.type, buildInteractivePlayerPool(day, booked), client,
        { activityInstanceId: key, returnScreen: "weekSimulation" });
      store().beginSession();
      const session = store().activeSession!;
      expect(session).toMatchObject({ mode: "fullObservation", watchSourceId: visit.sourceId, observationGround: visit.ground });
      if (mode === "bookmark") {
        const fact = resolveEyeTestFact(session, 0, 2, client)!;
        expect(store().markEyeTestObservation({ phaseIndex: 0, frameIndex: 2, playerId: client, factId: fact.id,
          reaction: "needs_more_data", interpretation: "noConclusion", confidence: "tentative", nextTest: "" })).toBe(true);
      }
      let recorded = false;
      for (let index = 0; index < session.phases.length; index++) {
        const live = store().activeSession!;
        if (isHalfTimePhase(live, live.currentPhaseIndex)) store().setSessionHalftimeApproach("challenge");
        else if (mode === "interpreted" && !recorded) {
          for (let frame = 0; frame <= 4; frame++) {
            const fact = resolveEyeTestFact(live, live.currentPhaseIndex, frame, client);
            const interpretation = fact?.classifications.find(read => read !== "noConclusion");
            if (!fact || !interpretation) continue;
            recorded = store().markEyeTestObservation({ phaseIndex: live.currentPhaseIndex, frameIndex: frame,
              playerId: client, factId: fact.id, interpretation, reaction: "interesting", confidence: "working", nextTest: "Look for it under pressure." });
            expect(recorded).toBe(true);
            break;
          }
        }
        store().advanceSessionPhase();
      }
      if (mode === "interpreted") expect(recorded).toBe(true);
      store().endObservationSession();
    }
    await store().fastForwardWeek();
    const finished = store().gameState!, result = current(finished);
    expect(result.visit?.status).toBe("attended");
    expect(result.staffNote).toBeUndefined();
    const reads = Object.values(finished.observations).filter(o => o.activityInstanceId === key);
    expect(reads.filter(o => isCommissionVisitSource(finished, result, o.id))).toHaveLength(mode === "unmarked" ? 0 : 1);
    const citations = clientAdviceEvidence(finished, result);
    if (mode === "interpreted" || mode === "summary") {
      expect(citations).toHaveLength(1);
      expect(citations[0]).toMatchObject({ playerId: client, sourceId: visit.sourceId });
      const selected = citations[0].id;
      const original = finished.observations[selected];
      for (const substituted of [{ watchSourceId: "another visit" }, { week: visit.week + 1 }, { playerId: own }, { activityInstanceId: "another slot" }]) {
        const changed = { ...finished, observations: { ...finished.observations, [selected]: { ...original, ...substituted } } };
        expect(clientAdviceEvidence(changed, result)).toHaveLength(0);
      }
      const filed = deliverClientAdvice(finished, result.id, { decision: "pass", playerId: client, observationIds: [selected] });
      expect(current(filed).advice).toMatchObject({ decision: "pass", feePaid: result.fee, sourceIds: [visit.sourceId] });
    } else {
      expect(citations).toEqual([]);
      expect(deliverClientAdvice(finished, result.id, { decision: "pass", playerId: client, observationIds: reads.map(o => o.id) })).toBe(finished);
    }
    expect(commissionVisitEvidence(finished, result)).toHaveLength(0);
  }, 60_000);
});
