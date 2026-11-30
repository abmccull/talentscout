import "fake-indexeddb/auto";
import { applyCareerPathTransition } from "@/engine/career/transitions";
import { beforeAll, describe, expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import type { AgencyEmployee, GameState, Observation, ScoutReport } from "@/engine/core/types";
import { createScoutingDecisionReceipt } from "@/engine/youth/decisionReviews";
import { nextPlannerWork, suggestYouthWeek } from "@/components/game/calendar/suggestYouthWeek";
import { processWeeklyReportActivities } from "@/stores/actions/weeklyReportActivities";
import {
  clientFieldworkOffers,
  acceptClientFieldwork,
  advanceClientFieldwork,
  delegateClientFieldwork,
  deliverClientFieldwork,
  requestPersonalVerification,
} from "@/engine/finance/clientFieldwork";

let career: GameState;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Jay",
    scoutLastName: "Cole",
    scoutAge: 32,
    specialization: "youth",
    difficulty: "normal",
    worldSeed: "client-work",
    startingCountry: "england",
    selectedCountries: ["england"],
    openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  career = useGameStore.getState().gameState!;
});

function clientState() {
  const youth = Object.values(career.unsignedYouth)[0];
  const other = Object.values(career.unsignedYouth).find(
    (p) => p.id !== youth.id && p.player.position === youth.player.position,
  )!;
  const brief = Object.values(career.youthRecruitmentBriefs)[0];
  const seedObs = (id: string, playerId: string) =>
    ({
      id,
      playerId,
      scoutId: career.scout.id,
      week: 1,
      season: 1,
      context: "schoolMatch",
      notes: [],
      flaggedMoments: [],
      attributeReadings: [
        { attribute: "passing", perceivedValue: 10, confidence: 0.55, observationCount: 1 },
      ],
    }) as Observation;
  const first = seedObs("first", youth.player.id);
  const second = seedObs("second", other.player.id);
  const state: GameState = {
    ...career,
    currentWeek: 1,
    currentSeason: 1,
    scout: { ...career.scout, careerPath: "independent", independentTier: 3 },
    observations: { first, second },
    finances: {
      ...career.finances!,
      careerPath: "independent",
      employees: [
        {
          id: "helper",
          name: "Tess Park",
          role: "scout",
          quality: 12,
          morale: 80,
          fatigue: 0,
          weeklyLog: [],
          currentAssignment: { type: "idle", assignedSeason: 1, assignedWeek: 1 },
        } as unknown as AgencyEmployee,
      ],
    },
    youthRecruitmentBriefs: {
      [brief.id]: {
        ...brief,
        status: "open",
        maxAge: 21,
        requiredPositions: [youth.player.position],
        expiresWeek: 4,
        expiresSeason: 1,
      },
    },
  };
  return { state, playerId: youth.player.id, otherId: other.player.id };
}

function addReport(state: GameState, playerId: string) {
  const r = {
    id: "draft-1",
    playerId,
    scoutId: state.scout.id,
    qualityScore: 72,
    submittedSeason: 1,
    submittedWeek: state.currentWeek,
    summary: "Held position through the second half.",
    conviction: "recommend",
    recommendedAction: "inviteForTrial",
    evidenceObservationIds: ["first"],
    perceivedPARange: [2, 4],
  } as unknown as ScoutReport;
  r.decisionReceipt = createScoutingDecisionReceipt(r);
  return { ...state, reports: { ...state.reports, [r.id]: r } };
}

describe("client fieldwork from actual Youth briefs", () => {
  it("prepares a first unsigned report from the scout's own watch and opens the chosen brief without sending anything", () => {
    const { state, playerId, otherId } = clientState();
    const personal = { ...state, reports: {}, reportWorkItems: {}, observations: {
      first: state.observations.first, second: { ...state.observations.second, scoutId: "other-scout" },
    } };
    useGameStore.setState({ gameState: personal, currentScreen: "calendar", requestedClientWork: null });
    const options = useGameStore.getState().getAvailableCalendarActivities();
    const targets = options.find(activity => activity.type === "writeReport")!.targetPool!;
    expect(targets.map(p => p.id)).toContain(playerId);
    expect(targets.map(p => p.id)).not.toContain(otherId);
    const plan = suggestYouthWeek(personal, options);
    expect(plan.filter(slot => slot.activity.type === "writeReport").map(slot => slot.activity.targetId)).toEqual([playerId]);
    const brief = clientFieldworkOffers(personal)[0];
    expect(nextPlannerWork(personal)).toMatchObject({ kind: "client", playerId, offerId: brief.id });
    useGameStore.getState().openCareerClientWork(brief.id, playerId);
    expect(useGameStore.getState()).toMatchObject({ currentScreen: "career", requestedClientWork: { playerId, offerId: brief.id } });
    expect(useGameStore.getState().gameState!.finances).toBe(personal.finances);
    useGameStore.getState().setScreen("calendar");
    expect(useGameStore.getState().requestedClientWork).toBeNull();
    const prepared = processWeeklyReportActivities({ state: personal, playerIds: [playerId, playerId], qualityModifier: 2, equipmentQualityBonus: 0 });
    expect(Object.values(prepared.reportWorkItems)).toHaveLength(1);
    expect(nextPlannerWork(prepared)).toMatchObject({ kind: "report", playerId });
    expect(suggestYouthWeek(prepared, options).some(slot => slot.activity.type === "writeReport")).toBe(false);
    expect(prepared.reports).toEqual({});
    expect(prepared.finances).toBe(personal.finances);
    useGameStore.setState({ gameState: prepared });
    useGameStore.getState().startReport(playerId);
    expect(useGameStore.getState()).toMatchObject({ currentScreen: "reportWriter", selectedPlayerId: playerId });
  });

  it("uses a brief and named scout, waits a week, and pays exactly once after a defensible report", () => {
    const { state, playerId, otherId } = clientState();
    const offer = clientFieldworkOffers(state)[0];
    const accepted = acceptClientFieldwork(state, offer.id, playerId);
    const assigned = delegateClientFieldwork(accepted, "helper");
    expect(assigned.finances!.clientFieldwork?.at(-1)?.employeeId).toBe("helper");
    expect(advanceClientFieldwork(assigned)).toBe(assigned);
    const ready = advanceClientFieldwork({ ...assigned, currentWeek: 2 });
    const assignment = ready.finances!.clientFieldwork!.at(-1)!;
    expect(assignment.staffNote?.employeeName).toBe("Tess Park");
    expect(assignment.staffNote?.readings.length).toBeGreaterThan(0);
    const delivered = deliverClientFieldwork(addReport(ready, playerId), "draft-1");
    expect(delivered.finances!.balance).toBe(ready.finances!.balance + assignment.fee);
    expect(deliverClientFieldwork(structuredClone(delivered), "draft-1")).toEqual(delivered);
    const follow = clientFieldworkOffers(delivered).find((item) => item.kind === "repeat")!;
    expect(follow).toBeDefined();
    expect(acceptClientFieldwork(delivered, follow.id, playerId)).toBe(delivered);
    expect(acceptClientFieldwork(delivered, follow.id, otherId)).not.toBe(delivered);
  });

  it("expires without payment and offers local work during recovery", () => {
    const { state, playerId } = clientState();
    const accepted = acceptClientFieldwork(state, clientFieldworkOffers(state)[0].id, playerId);
    const expired = advanceClientFieldwork({ ...accepted, currentWeek: 5 });
    expect(expired.finances!.clientFieldwork!.at(-1)!.status).toBe("expired");
    expect(expired.finances!.balance).toBe(state.finances!.balance);
    const recovery = {
      ...state,
      finances: { ...state.finances!, distressLevel: "warning" as const, balance: 0 },
      youthRecruitmentBriefs: {},
    };
    const offer = clientFieldworkOffers(recovery).find((p) => p.kind === "grassroots")!;
    const started = acceptClientFieldwork(recovery, offer.id, playerId);
    expect(started.finances!.balance).toBe(0);
    expect(deliverClientFieldwork(addReport(started, playerId), "draft-1").finances!.balance).toBeGreaterThan(
      0,
    );
  });
});

it("requires a later cited personal observation on the verification branch and preserves the same deadline on reload", () => {
  const { state, playerId } = clientState();
  const accepted = acceptClientFieldwork(state, clientFieldworkOffers(state)[0].id, playerId);
  const ready = advanceClientFieldwork({ ...delegateClientFieldwork(accepted, "helper"), currentWeek: 2 });
  const sending = deliverClientFieldwork(addReport(ready, playerId), "draft-1");
  const checking = requestPersonalVerification(structuredClone(ready));
  const oldReport = addReport(checking, playerId);
  expect(deliverClientFieldwork(oldReport, "draft-1")).toBe(oldReport);
  const rechecked = addReport({ ...checking, currentWeek: 3 }, playerId);
  rechecked.observations = {
    ...rechecked.observations,
    follow: { ...rechecked.observations.first, id: "follow", week: 3 },
  };
  rechecked.reports = {
    "draft-1": {
      ...rechecked.reports["draft-1"],
      decisionReceipt: {
        ...rechecked.reports["draft-1"].decisionReceipt!,
        evidenceObservationIds: ["first", "follow"],
      },
    },
  };
  const verified = deliverClientFieldwork(rechecked, "draft-1");
  for (const context of ["parentCoachMeeting", "databaseQuery", "videoAnalysis", "statsBriefing"] as const) {
    const indirect = { ...rechecked, observations: { ...rechecked.observations, follow: { ...rechecked.observations.follow, context } } };
    expect(deliverClientFieldwork(indirect, "draft-1")).toBe(indirect);
  }
  const noRetainedRead = { ...rechecked, observations: { ...rechecked.observations, follow: { ...rechecked.observations.follow,
    context: "followUpSession" as const, notes: ["The coach likes him"], attributeReadings: [] } } };
  expect(deliverClientFieldwork(noRetainedRead, "draft-1")).toBe(noRetainedRead);
  expect(verified.finances!.clientFieldwork![0].verifiedObservationId).toBe("follow");
  expect(verified.finances!.clientFieldwork![0].due).toEqual(sending.finances!.clientFieldwork![0].due);
  expect(verified.finances!.clientRelationships[0].satisfaction).toBeGreaterThan(
    sending.finances!.clientRelationships[0].satisfaction,
  );
  useGameStore.setState({ gameState: structuredClone(verified) });
  useGameStore.getState().deliverClientFieldwork("draft-1");
  expect(useGameStore.getState().gameState!.finances!.balance).toBe(verified.finances!.balance);
});

it("releases staff and closes client work when the scout joins a club or withdraws", () => {
  const { state, playerId } = clientState();
  const accepted = delegateClientFieldwork(
    acceptClientFieldwork(state, clientFieldworkOffers(state)[0].id, playerId),
    "helper",
  );
  const hired = applyCareerPathTransition(accepted, "club");
  expect(hired.finances!.clientFieldwork![0]).toMatchObject({
    status: "withdrawn",
    closed: { season: 1, week: 1 },
  });
  expect(clientFieldworkOffers(hired)).toEqual([]);
  const filed = addReport(hired, playerId);
  expect(deliverClientFieldwork(filed, "draft-1")).toBe(filed);
  useGameStore.setState({ gameState: state });
  const offer = clientFieldworkOffers(state)[0];
  useGameStore.getState().declineClientOffer(offer.id);
  const declined = useGameStore.getState().gameState!;
  expect(clientFieldworkOffers(declined).some((item) => item.id === offer.id)).toBe(false);
  expect(declined.finances!.balance).toBe(state.finances!.balance);
  useGameStore.setState({ gameState: accepted });
  useGameStore.getState().withdrawClientFieldwork();
  const withdrawn = useGameStore.getState().gameState!;
  expect(withdrawn.finances!.employees[0].currentAssignment).toBeUndefined();
  expect(withdrawn.finances!.balance).toBe(state.finances!.balance);
  expect(withdrawn.finances!.clientFieldwork![0].status).toBe("withdrawn");
  expect(advanceClientFieldwork(withdrawn)).toBe(withdrawn);
});
