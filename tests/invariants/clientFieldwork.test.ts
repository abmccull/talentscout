import "fake-indexeddb/auto";
import { applyCareerPathTransition } from "@/engine/career/transitions";
import { beforeAll, describe, expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import type { AgencyEmployee, ClientAdviceDecision, GameState, Observation, RetainerContract, ScoutReport } from "@/engine/core/types";
import { closeRetainerPeriod } from "@/engine/finance/retainers";
import { getReportMarketAudience } from "@/engine/reports/reportAudience";
import { createScoutingDecisionReceipt } from "@/engine/youth/decisionReviews";
import { nextPlannerWork, suggestYouthWeek } from "@/components/game/calendar/suggestYouthWeek";
import { processWeeklyReportActivities } from "@/stores/actions/weeklyReportActivities";
import { settleCommissionCoverage } from "@/engine/finance/clientCoverage";
import {
  clientFieldworkOffers,
  findAvailableFieldwork,
  fieldworkProspects,
  clientAdviceEvidence,
  clientAdviceRestriction,
  deliverClientAdvice,
  qualifyingAdviceRetainers,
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

function ordinaryQuestion() {
  const { state, playerId, otherId } = clientState();
  const brief = Object.values(state.youthRecruitmentBriefs)[0];
  const open = { ...state, youthRecruitmentBriefs: { [brief.id]: { ...brief, riskTolerance: "medium" as const, developmentPriority: "earlyReadiness" as const } } };
  const offer = clientFieldworkOffers(open).find(item => item.question.scope === "single")!;
  const accepted = acceptClientFieldwork(open, offer.id, playerId);
  return { open, accepted, offer, playerId, otherId, job: accepted.finances!.clientFieldwork!.at(-1)! };
}

describe("named paid client decisions", () => {
  it("pays the same quoted fee for a supported invitation, second look or pass and gives each a distinct next job", () => {
    const { accepted, playerId, otherId, job } = ordinaryQuestion();
    for (const decision of ["invite", "watchAgain", "pass"] as const) {
      const input = { decision, playerId, observationIds: ["first"] };
      expect(clientAdviceRestriction(accepted, job.id, input)).toBeUndefined();
      const sent = deliverClientAdvice(accepted, job.id, input);
      const receipt = sent.finances!.clientFieldwork![0];
      expect(receipt.advice).toMatchObject({ decision, feePaid: job.fee, playerId, observationIds: ["first"] });
      expect(sent.finances!.balance - accepted.finances!.balance).toBe(job.fee);
      expect(sent.finances!.transactions.filter(tx => tx.referenceId === "fieldwork:" + job.id)).toHaveLength(1);
      expect(sent.reports).toBe(accepted.reports);
      const loaded = JSON.parse(JSON.stringify(sent)) as GameState;
      expect(deliverClientAdvice(loaded, job.id, input)).toBe(loaded);
      const follow = clientFieldworkOffers(loaded).find(item => item.parentId === job.id)!;
      expect(follow.question.kind).toBe(decision === "pass" ? "alternative" : decision === "invite" ? "trialReadiness" : "secondWatch");
      const again = acceptClientFieldwork(loaded, follow.id, decision === "pass" ? otherId : playerId);
      expect(again).not.toBe(loaded);
      if (decision !== "pass") expect(deliverClientAdvice(again, follow.id, input)).toBe(again);
      if (decision === "pass") expect(acceptClientFieldwork(loaded, follow.id, playerId)).toBe(loaded);
    }
  });

  it("lets the scout return an unsupported question and stores no disclosures, revenue or relationship credit", () => {
    const { accepted, playerId, job } = ordinaryQuestion();
    const input = { decision: "insufficient" as const, playerId, observationIds: [] };
    const result = deliverClientAdvice(accepted, job.id, input);
    expect(result.finances!.clientFieldwork![0]).toMatchObject({ status: "withdrawn", advice: { decision: "insufficient", feePaid: 0, citations: [] } });
    expect(result.finances!.balance).toBe(accepted.finances!.balance);
    expect(result.finances!.transactions).toBe(accepted.finances!.transactions);
    expect(result.finances!.clientRelationships).toBe(accepted.finances!.clientRelationships);
    expect(clientFieldworkOffers(result).some(offer => offer.parentId === job.id)).toBe(false);
  });

  it("ties named role questions to the published role criteria without deciding if the scout is right", () => {
    const { open, playerId } = ordinaryQuestion();
    const source = Object.values(open.unsignedYouth).find(y => y.player.id === playerId)!;
    const prior = Object.values(open.youthRecruitmentBriefs)[0];
    const state: GameState = { ...open, unsignedYouth: { ...open.unsignedYouth, [source.id]: { ...source, player: { ...source.player, position: "GK" } } },
      youthRecruitmentBriefs: { [prior.id]: { ...prior, requiredPositions: ["GK"], preferredRole: "shotStopper", developmentPriority: "highCeiling" } } };
    const offer = clientFieldworkOffers(state).find(item => item.question.kind === "roleFit")!;
    expect(offer.question.roleAttributes).toContain("positioning");
    expect(offer.question.decisionContext).toContain("positioning");
    const accepted = acceptClientFieldwork(state, offer.id, playerId);
    const input = { decision: "pass" as const, playerId, observationIds: ["first"] };
    expect(clientAdviceRestriction(accepted, offer.id, input)).toContain("positioning");
    expect(deliverClientAdvice(accepted, offer.id, input)).toBe(accepted);
    const note = state.observations.first;
    const relevant: GameState = { ...accepted, observations: { ...accepted.observations, first: { ...note, attributeReadings: [
      ...note.attributeReadings, { ...note.attributeReadings[0], attribute: "positioning", perceivedValue: 7, rangeLow: 5, rangeHigh: 9 }] } } };
    expect(clientAdviceEvidence(relevant, relevant.finances!.clientFieldwork![0])[0].label).toContain("positioning estimated at 5–9/20");
    for (const decision of ["pass", "invite"] as const) expect(deliverClientAdvice(relevant, offer.id, { ...input, decision }).finances!.balance)
      .toBe(relevant.finances!.balance + offer.fee);
  });

  it("skips an unavailable mandatory prospect, accepts another candidate, and pays only for the assigned visit", () => {
    const { open, playerId, otherId } = ordinaryQuestion();
    const source = Object.values(open.unsignedYouth).find(y => y.player.id === playerId)!;
    const prior = Object.values(open.youthRecruitmentBriefs)[0];
    const state: GameState = { ...open, unsignedYouth: { ...open.unsignedYouth, [source.id]: { ...source, player: { ...source.player, injured: true } } },
      youthRecruitmentBriefs: { [prior.id]: { ...prior, developmentPriority: "character", riskTolerance: "low" } } };
    const offer = clientFieldworkOffers(state)[0];
    expect(offer.question.evidenceRule).toBe("commissionVisit");
    expect(fieldworkProspects(state, offer).some(person => person.id === playerId)).toBe(false);
    expect(findAvailableFieldwork(state)?.playerId).toBe(otherId);
    expect(acceptClientFieldwork(state, offer.id, playerId)).toBe(state);
    const accepted = acceptClientFieldwork(state, offer.id, otherId);
    const input = { decision: "watchAgain" as const, playerId: otherId, observationIds: ["second"] };
    expect(deliverClientAdvice(accepted, offer.id, input)).toBe(accepted);
    const assigned = delegateClientFieldwork(accepted, "helper");
    const completed = settleCommissionCoverage({ ...assigned, currentWeek: assigned.currentWeek + 1 }, assigned);
    const rows = clientAdviceEvidence(completed, completed.finances!.clientFieldwork![0]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ playerId: otherId, label: expect.stringContaining("Tess Park") });
    const paid = deliverClientAdvice(completed, offer.id, { ...input, observationIds: [rows[0].id] });
    expect(paid.finances!.balance).toBe(completed.finances!.balance + offer.fee);
    const deadline = { ...state, currentWeek: prior.expiresWeek };
    expect(clientFieldworkOffers(deadline)[0]?.question.evidenceRule).not.toBe("commissionVisit");
  });

  it("requires the two accepted people and a source for each and can pass on both in one delivery", () => {
    const { open, playerId, otherId } = ordinaryQuestion();
    const compare = clientFieldworkOffers(open).find(offer => offer.question.scope === "comparison")!;
    expect(acceptClientFieldwork(open, compare.id, playerId)).toBe(open);
    expect(acceptClientFieldwork(open, compare.id, playerId, playerId)).toBe(open);
    const jobState = acceptClientFieldwork(open, compare.id, playerId, otherId);
    const input = { decision: "pass" as const, playerId, observationIds: ["first"] };
    expect(deliverClientAdvice(jobState, compare.id, input)).toBe(jobState);
    const result = deliverClientAdvice(jobState, compare.id, { ...input, observationIds: ["first", "second"] });
    expect(result.finances!.clientFieldwork![0].clientResponse).toContain("both");
    expect(clientFieldworkOffers(result).some(offer => offer.briefId === compare.briefId)).toBe(false);
    const alternate = clientFieldworkOffers(result).find(offer => offer.parentId === compare.id)!;
    for (const id of [playerId, otherId]) expect(acceptClientFieldwork(result, alternate.id, id)).toBe(result);
  });

  it("quotes the second-candidate fee on the same brief and honours the accepted price once after reload", () => {
    const { open, offer, playerId, otherId } = ordinaryQuestion();
    const comparisons = clientFieldworkOffers(open).filter(item => item.briefId === offer.briefId);
    expect(comparisons.map(item => [item.question.scope, item.fee])).toEqual([["single", 150], ["comparison", 225]]);
    const comparison = comparisons[1];
    expect(comparison.question.decisionContext).toContain("£75 for the second-candidate assessment");
    const accepted = acceptClientFieldwork(open, comparison.id, playerId, otherId);
    const loaded = JSON.parse(JSON.stringify(accepted)) as GameState;
    const input = { decision: "pass" as const, playerId, observationIds: ["first", "second"] };
    for (const quote of [comparison.fee, 150]) {
      // A comparison booked at the previous price is a binding saved agreement too.
      const job = { ...loaded.finances!.clientFieldwork![0], fee: quote };
      const before = { ...loaded, finances: { ...loaded.finances!, clientFieldwork: [job] } };
      const paid = deliverClientAdvice(before, job.id, input);
      expect(paid.finances!.balance - before.finances.balance).toBe(quote);
      expect(paid.finances!.clientFieldwork![0].advice!.feePaid).toBe(quote);
      expect(paid.finances!.transactions.filter(tx => tx.referenceId === "fieldwork:" + job.id)).toMatchObject([{ amount: quote }]);
      expect(paid.finances!.clientRelationships.find(client => client.clubId === job.clubId))
        .toMatchObject({ totalReportsDelivered: 1, totalRevenue: quote, satisfaction: 55 });
      expect(deliverClientAdvice(paid, job.id, input)).toBe(paid);
    }
  });

  it("applies the explicitly selected eligible quota without increasing the fee; the month settles only once", () => {
    const { accepted, playerId, job } = ordinaryQuestion();
    const position = job.question!.positions[0];
    const contract: RetainerContract = { id: "client-month", clubId: job.clubId, status: "active", tier: 1, monthlyFee: 750,
      requiredReportsPerMonth: 1, reportsDeliveredThisMonth: 0, nextSettlementWeek: 4, nextSettlementSeason: 1,
      brief: { focus: "academy", targetPositions: [position], ageRange: [15,20], minimumReportQuality: 54, description: "Assess the academy role" } };
    const prior = { ...accepted, finances: { ...accepted.finances!, retainerContracts: [contract, { ...contract, id: "higher-floor",
      brief: { ...contract.brief!, minimumReportQuality: 70 }, nextSettlementWeek: 8 }] } };
    const input = { decision: "pass" as const, playerId, observationIds: ["first"] };
    expect(qualifyingAdviceRetainers(prior, job.id, input).map(item => item.id)).toEqual([contract.id]);
    expect(deliverClientAdvice(prior, job.id, { ...input, retainerContractId: "higher-floor" })).toBe(prior);
    expect(deliverClientAdvice(prior, job.id, input).finances!.retainerContracts[0].reportsDeliveredThisMonth).toBe(0);
    const sent = deliverClientAdvice(prior, job.id, { ...input, retainerContractId: contract.id });
    expect(sent.finances!.retainerContracts.map(item => item.reportsDeliveredThisMonth)).toEqual([1, 0]);
    expect(sent.finances!.balance).toBe(prior.finances!.balance + job.fee);
    expect(sent.finances!.clientRelationships[0].totalReportsDelivered).toBe(1);
    const closed = closeRetainerPeriod(sent.finances!, 4, 1);
    expect(closed.finances.balance).toBe(sent.finances!.balance + contract.monthlyFee);
    expect(closeRetainerPeriod(closed.finances, 4, 1).finances).toBe(closed.finances);
    const later = addReport(sent, playerId);
    expect(getReportMarketAudience(later, later.reports["draft-1"], "another", true).restriction).toBeTruthy();
  });

  it("checks scope, provenance, ownership, exclusivity and clock before paying; old active saves remain report-only", () => {
    const { accepted, playerId, otherId, job } = ordinaryQuestion();
    const send = (s: GameState, input = { decision: "pass" as ClientAdviceDecision, playerId, observationIds: ["first"] }) =>
      expect(deliverClientAdvice(s, job.id, input)).toBe(s);
    send(accepted, { decision: "invite", playerId: otherId, observationIds: ["second"] });
    send(accepted, { decision: "watchAgain", playerId, observationIds: [] });
    send(accepted, { decision: "pass", playerId, observationIds: ["private-rating", "staff:invented"] });
    send({ ...accepted, currentWeek: job.due.week + 1 });
    send({ ...accepted, scout: { ...accepted.scout, careerPath: "club" } });
    send({ ...accepted, finances: { ...accepted.finances!, clientFieldwork: [{ ...job, question: undefined, visit: undefined }] } });
    const note = accepted.observations.first;
    for (const patch of [{ week: 20 }, { scoutId: "other" }, { playerId: otherId }, { context: "parentCoachMeeting" as const },
      { attributeReadings: [], eyeTestMarkIds: [], flaggedMoments: [] },
      { attributeReadings: [], eyeTestMarkIds: ["unsupported-mark"], firsthandSkills: [], flaggedMoments: [] }]) {
      send({ ...accepted, observations: { ...accepted.observations, first: { ...note, ...patch } } });
    }
    const guarded = addReport(accepted, playerId);
    guarded.reports["draft-1"] = { ...guarded.reports["draft-1"], intendedClubId: "different-client" };
    send(guarded);
    const personal = { ...accepted, observations: { ...accepted.observations, first: { ...note,
      attributeReadings: [{ ...note.attributeReadings[0], rangeLow: 6, rangeHigh: 13 }] } } };
    expect(clientAdviceEvidence(personal, job)[0].label).toContain("6–13/20");
  });
});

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
    expect(advanceClientFieldwork({ ...assigned, currentWeek: 2 }).finances!.clientFieldwork![0].staffNote).toBeUndefined();
    const ready = advanceClientFieldwork(settleCommissionCoverage({ ...assigned, currentWeek: 2 }, assigned));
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
  const assigned = delegateClientFieldwork(accepted, "helper");
  const ready = advanceClientFieldwork(settleCommissionCoverage({ ...assigned, currentWeek: 2 }, assigned));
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
        ...createScoutingDecisionReceipt(rechecked.reports["draft-1"]),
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
  expect(withdrawn.finances!.employees[0].currentAssignment).toEqual(state.finances!.employees[0].currentAssignment);
  expect(withdrawn.finances!.balance).toBe(state.finances!.balance);
  expect(withdrawn.finances!.clientFieldwork![0].status).toBe("withdrawn");
  expect(advanceClientFieldwork(withdrawn)).toBe(withdrawn);
});
