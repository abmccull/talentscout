import { describe, expect, it } from "vitest";
import type {
  GameState,
  ReportDelivery,
  RetainerContract,
  ScoutReport,
  ScoutingCase,
  SeasonalDecisionType,
  YouthRecruitmentBrief,
} from "@/engine/core/types";
import { generateSeasonEvents } from "@/engine/core/seasonEvents";
import {
  getSeasonEventChoiceOptions,
  offerSeasonEventDecisions,
  resolveSeasonEventChoice,
  seasonEventChoiceBlockReason,
} from "@/engine/core/seasonEventEffects";
import { chooseContextualSeasonEvent } from "./autonomousYouthCareerDriver";

function atDecision(type: SeasonalDecisionType, fatigue = 20, balance = 300): GameState {
  const event = generateSeasonEvents(1, 46).find(item => item.type === type)!;
  const report = {
    id: "original", caseId: "case", playerId: "prospect", scoutId: "owner",
    submittedSeason: 1, submittedWeek: event.startWeek - 1, recommendedAction: "inviteForTrial",
    forecastWatchSourceIds: ["league", "cup", "trial"],
  } as ScoutReport;
  const scoutingCase: ScoutingCase = {
    id: "case", playerId: "prospect", scoutId: "owner", openedSeason: 1, openedWeek: 1,
    lastUpdatedSeason: 1, lastUpdatedWeek: event.startWeek - 1, status: "reported", activeReportId: report.id,
    reportIds: [report.id], listingIds: [], deliveryIds: [], decisionIds: [], placementReportIds: [],
  };
  return {
    currentSeason: 1, currentWeek: event.startWeek, seasonEvents: [event], inbox: [], fixtures: {},
    scout: { id: "owner", reputation: 35, fatigue, primarySpecialization: "youth", careerTier: 3 },
    finances: { balance, transactions: [], retainerContracts: [], satelliteOffices: [], equipmentLevel: 1 },
    reports: { original: report }, contacts: {}, observations: {},
    scoutingCases: { case: scoutingCase }, reportDeliveries: {},
    players: { prospect: { firstName: "Riley", lastName: "Vale" } }, unsignedYouth: {},
    clubs: { academy: { id: "academy", name: "West Vale", playerIds: [], academyPlayerIds: [] } },
  } as unknown as GameState;
}

function dueVacancy(state: GameState) {
  return {
    id: "vacancy", clubId: "academy", type: "academyPlacement", reason: "vacancy",
    createdWeek: state.currentWeek - 2, createdSeason: state.currentSeason,
    expiresWeek: state.currentWeek + 2, expiresSeason: state.currentSeason,
    requiredPositions: ["CM"], developmentPriority: "highCeiling", maxAge: 18,
    riskTolerance: "medium", weeklyWageBudget: 100, competitionPressure: 50, status: "open",
  } satisfies YouthRecruitmentBrief & { reason: "vacancy" };
}

function terms(state: GameState, label: string) {
  return getSeasonEventChoiceOptions(state.seasonEvents[0]).find(({ choice }) => choice.label === label)?.choice;
}

const profiles = ["commercial", "aggressive"] as const;

describe("seasonal decisions under career pressure", () => {
  it("changes both strategies when a corroborated report has already reached its audience", () => {
    const initial = atDecision("injuryCrisisPeriod", 84);
    const delivery: ReportDelivery = {
      id: "delivery", caseId: "case", reportId: "original", clubId: "academy",
      status: "delivered", channel: "directPlacement", deliveredWeek: initial.currentWeek - 1, deliveredSeason: 1,
    };
    const deliveredCase = { ...initial.scoutingCases.case, status: "delivered" as const, deliveryIds: [delivery.id] };
    const alreadyDelivered = {
      ...initial, scoutingCases: { case: deliveredCase }, reportDeliveries: { [delivery.id]: delivery },
    };
    const original = offerSeasonEventDecisions(alreadyDelivered);
    const revision = {
      ...initial.reports.original, id: "revision", submittedWeek: initial.currentWeek,
      supersedesReportId: "original", revision: 2,
    };
    const revised = offerSeasonEventDecisions({
      ...alreadyDelivered, reports: { ...initial.reports, revision },
      scoutingCases: { case: { ...deliveredCase, activeReportId: revision.id, reportIds: ["original", revision.id] } },
    });

    expect(original.seasonEvents[0].decisionContext).toMatchObject({
      caseDisposition: "shared", evidence: { reportId: "original", independentWatches: 3 },
    });
    expect(revised.seasonEvents[0].decisionContext?.caseDisposition).toBeUndefined();
    expect(revised.seasonEvents[0].decisionContext?.evidence).toMatchObject({ reportId: "revision", independentWatches: 3 });
    expect(terms(original, "Prepare an availability brief")?.effects).toContainEqual({ type: "reputationBonus", value: 1 });
    expect(terms(revised, "Prepare an availability brief")?.effects).toContainEqual({ type: "reputationBonus", value: 3 });
    for (const profile of profiles) {
      expect(chooseContextualSeasonEvent(original, original.seasonEvents[0], profile)?.choice.label).toBe("Protect time for replacements");
      expect(chooseContextualSeasonEvent(revised, revised.seasonEvents[0], profile)?.choice.label).toBe("Prepare an availability brief");
    }
  });

  it("remembers the exact report presented and keeps earlier opening terms frozen", () => {
    const initial = atDecision("earlySeasonAssessment");
    const opened = offerSeasonEventDecisions(initial);
    const committed = resolveSeasonEventChoice(opened, opened.seasonEvents[0].id, 0);
    expect(committed.seasonalDecisionMemory?.earlySeasonAssessment).toMatchObject({ reportId: "original" });

    const next = atDecision("injuryCrisisPeriod");
    const before = offerSeasonEventDecisions(next);
    const later = { ...before, seasonalDecisionMemory: committed.seasonalDecisionMemory };
    expect(offerSeasonEventDecisions(later)).toBe(later);
    expect(later.seasonEvents[0].decisionContext?.caseDisposition).toBeUndefined();
    const openedWithMemory = offerSeasonEventDecisions({ ...next, seasonalDecisionMemory: committed.seasonalDecisionMemory });
    expect(openedWithMemory.seasonEvents[0].decisionContext?.caseDisposition).toBe("shared");
  });

  it("quotes a live owned vacancy against a matching case and ignores closed or unrelated briefs", () => {
    const initial = atDecision("injuryCrisisPeriod");
    const vacancy = dueVacancy(initial);
    const clubState = {
      ...initial,
      scout: { ...initial.scout, currentClubId: vacancy.clubId, careerPath: "club" as const },
      youthRecruitmentBriefs: { [vacancy.id]: vacancy },
    };
    const aligned = {
      ...clubState, reports: { original: { ...initial.reports.original, briefId: vacancy.id } },
    };
    const alignedOffer = offerSeasonEventDecisions(aligned);
    const unrelatedOffer = offerSeasonEventDecisions(clubState);
    expect(alignedOffer.seasonEvents[0].decisionContext?.deadline).toEqual({
      kind: "vacancy", clubName: "West Vale", reportAddressesVacancy: true,
      due: { season: 1, week: initial.currentWeek + 2 },
    });
    expect(unrelatedOffer.seasonEvents[0].decisionContext?.deadline).toMatchObject({ reportAddressesVacancy: false });
    expect(terms(alignedOffer, "Prepare an availability brief")?.effects).toContainEqual({ type: "reputationBonus", value: 4 });
    expect(terms(unrelatedOffer, "Protect time for replacements")?.effects).toContainEqual({ type: "fatigueModifier", value: -0.6 });
    for (const action of [undefined, "monitor"] as const) {
      const filed = offerSeasonEventDecisions({
        ...aligned, reports: { original: { ...aligned.reports.original, recommendedAction: action } },
      });
      expect(filed.seasonEvents[0].decisionContext?.deadline).toMatchObject({ reportAddressesVacancy: false });
    }
    expect(offerSeasonEventDecisions({
      ...aligned, youthRecruitmentBriefs: { [vacancy.id]: { ...vacancy, expiresWeek: initial.currentWeek } },
    }).seasonEvents[0].decisionContext?.deadline).toBeUndefined();
    expect(offerSeasonEventDecisions({
      ...initial, youthRecruitmentBriefs: { [vacancy.id]: vacancy },
    }).seasonEvents[0].decisionContext?.deadline).toBeUndefined();
  });

  it("keeps a meaningful choice for a settled case when an unrelated vacancy is due", () => {
    const initial = atDecision("earlySeasonAssessment");
    const vacancy = dueVacancy(initial);
    const offered = offerSeasonEventDecisions({
      ...initial,
      scout: { ...initial.scout, currentClubId: vacancy.clubId, careerPath: "club" },
      scoutingCases: { case: { ...initial.scoutingCases.case, status: "placed" } },
      youthRecruitmentBriefs: { [vacancy.id]: vacancy },
    });
    const event = offered.seasonEvents[0];
    expect(event.decisionContext).toMatchObject({ caseDisposition: "settled", deadline: { reportAddressesVacancy: false } });
    expect(getSeasonEventChoiceOptions(event).map(({ choice }) => choice.posture)).toEqual(["present", "reserve"]);
  });

  it("protects an outstanding retainer settlement and ignores the same retainer once its quota is met", () => {
    const initial = atDecision("springRevival");
    const retainer: RetainerContract = {
      id: "retainer", clubId: "academy", tier: 1, monthlyFee: 600, requiredReportsPerMonth: 2,
      reportsDeliveredThisMonth: 1, status: "active", nextSettlementWeek: initial.currentWeek, nextSettlementSeason: 1,
    };
    const withRetainer = (contract: RetainerContract) => offerSeasonEventDecisions({
      ...initial, finances: { ...initial.finances!, retainerContracts: [contract] },
    });
    const pending = withRetainer(retainer);
    const complete = withRetainer({ ...retainer, reportsDeliveredThisMonth: 2 });
    const suspended = withRetainer({ ...retainer, status: "suspended" });
    expect(pending.seasonEvents[0].decisionContext?.deadline).toEqual({
      kind: "retainer", clubName: "West Vale", reportsOwed: 1, fee: 600, due: { season: 1, week: initial.currentWeek },
    });
    expect(complete.seasonEvents[0].decisionContext?.deadline).toBeUndefined();
    expect(suspended.seasonEvents[0].decisionContext?.deadline).toBeUndefined();
    for (const profile of profiles) {
      expect(chooseContextualSeasonEvent(pending, pending.seasonEvents[0], profile)?.choice.label).toBe("Set aside time for the run-in");
      expect(chooseContextualSeasonEvent(complete, complete.seasonEvents[0], profile)?.choice.label).toBe("Brief contacts on the late movers");
    }
    expect(chooseContextualSeasonEvent(pending, pending.seasonEvents[0], "commercial", "previous")?.choice.label).toBe("Brief contacts on the late movers");
  });

  it("keeps an affordable second reader available while the aggressive strategy protects monthly costs", () => {
    const initial = atDecision("midSeasonReview", 0, 1_150);
    const disputed = {
      ...initial.reports.original, evidenceAssessment: { frameComparison: { challenge: { id: "challenge" }, verdict: "open" } },
    } as unknown as ScoutReport;
    const offered = offerSeasonEventDecisions({ ...initial, reports: { original: disputed } });
    const event = offered.seasonEvents[0];
    const reader = terms(offered, "Hire a second reader")!;
    expect(event.decisionContext?.monthlyCashCosts).toBe(1_020);
    expect(reader.commitCost).toBe(180);
    expect(seasonEventChoiceBlockReason(offered, reader)).toBeUndefined();
    expect(chooseContextualSeasonEvent(offered, event, "aggressive", "previous")?.choice.label).toBe(reader.label);
    expect(chooseContextualSeasonEvent(offered, event, "aggressive")?.choice.label).toBe("Lead the review in person");
    const roomToSpend = { ...offered, finances: { ...offered.finances!, balance: 1_250 } };
    expect(chooseContextualSeasonEvent(roomToSpend, event, "aggressive")?.choice.label).toBe(reader.label);
  });
});
