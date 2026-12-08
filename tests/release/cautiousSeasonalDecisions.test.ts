import { describe, expect, it } from "vitest";
import type { GameState, ReportRecommendedAction, ScoutReport, ScoutingCase, YouthRecruitmentBrief } from "@/engine/core/types";
import { generateSeasonEvents } from "@/engine/core/seasonEvents";
import {
  applySeasonEventEffects,
  getSeasonEventChoiceOptions,
  offerSeasonEventDecisions,
  resolveSeasonEventChoice,
} from "@/engine/core/seasonEventEffects";
import { readSeasonalCaseProgress } from "@/engine/core/seasonalDecisionPressure";
import { createRNG } from "@/engine/rng";
import { createScoutingDecisionReceipt } from "@/engine/youth/decisionReviews";
import { chooseContextualSeasonEvent } from "./autonomousYouthCareerDriver";

const update = "Give an evidence-only update";
const recover = "Protect time for replacements";
const brief = "Prepare an availability brief";

function beforeInjuryWindow() {
  const event = generateSeasonEvents(1, 46).find(item => item.type === "injuryCrisisPeriod")!;
  const report = {
    id: "filed", caseId: "case", playerId: "known", scoutId: "owner",
    submittedSeason: 1, submittedWeek: event.startWeek - 1, conviction: "recommend",
    forecastWatchSourceIds: ["league", "cup"],
  } as ScoutReport;
  const scoutingCase: ScoutingCase = {
    id: "case", playerId: report.playerId, scoutId: report.scoutId, openedSeason: 1, openedWeek: 1,
    lastUpdatedSeason: 1, lastUpdatedWeek: report.submittedWeek, status: "reported", activeReportId: report.id,
    reportIds: [report.id], listingIds: [], deliveryIds: [], decisionIds: [], placementReportIds: [],
  };
  return {
    currentSeason: 1, currentWeek: event.startWeek, seasonEvents: [event], inbox: [], fixtures: {},
    scout: { id: "owner", reputation: 35, fatigue: 55, primarySpecialization: "youth", careerTier: 3 },
    finances: { balance: 300, transactions: [], retainerContracts: [] },
    reports: { filed: { ...report, decisionReceipt: createScoutingDecisionReceipt(report) } },
    scoutingCases: { case: scoutingCase }, reportDeliveries: {},
    contacts: {}, observations: {}, youthRecruitmentBriefs: {},
    players: { known: { firstName: "Riley", lastName: "Vale" } }, unsignedYouth: {},
    clubs: { academy: { id: "academy", name: "West Vale", playerIds: [], academyPlayerIds: [] } },
  } as unknown as GameState;
}

function pick(state: GameState) {
  return chooseContextualSeasonEvent(state, state.seasonEvents[0], "cautious")?.choice.label;
}

function offeredLabels(state: GameState) {
  return getSeasonEventChoiceOptions(state.seasonEvents[0]).map(({ choice }) => choice.label);
}

describe("limited availability updates for a monitored case", () => {
  it("lets the cautious strategy share a fresh case or protect a heavier week's recovery", () => {
    const start = beforeInjuryWindow();
    const offered = offerSeasonEventDecisions(start);
    expect(offeredLabels(offered)).toEqual([brief, recover, update]);
    expect(pick(offered)).toBe(update);

    const runningTired = { ...offered, scout: { ...offered.scout, fatigue: 74 } };
    expect(offeredLabels(runningTired)).toEqual(offeredLabels(offered));
    expect(pick(runningTired)).toBe(recover);
  });

  it("records the limited call and applies it at the weekly close without changing the original report or cash", () => {
    const offered = offerSeasonEventDecisions(beforeInjuryWindow());
    const event = offered.seasonEvents[0];
    const option = getSeasonEventChoiceOptions(event).find(({ choice }) => choice.label === update)!;
    expect(event.decisionContext?.notes).toContain("Your filed call is to keep watching. You can share the confirmed observations without endorsing a replacement.");
    expect(option.choice).toMatchObject({
      posture: "share",
      effects: [{ type: "reputationBonus", value: 1 }, { type: "fatigueModifier", value: -0.2 }],
    });
    expect(option.choice.commitCost).toBeUndefined();
    expect(option.choice.contactTrust).toBeUndefined();

    const committed = resolveSeasonEventChoice(offered, event.id, option.index);
    expect(committed.seasonalDecisionMemory?.injuryCrisisPeriod).toMatchObject({
      label: update, posture: "share", reportId: "filed", sharedEvidence: true,
    });
    expect(committed.finances).toBe(offered.finances);
    expect(committed.reports).toBe(offered.reports);
    expect(committed.scout).toBe(offered.scout);
    expect(resolveSeasonEventChoice(committed, event.id, option.index)).toBe(committed);
    const closed = applySeasonEventEffects(committed, committed.seasonEvents, createRNG("availability-note")).state;
    expect(closed.scout).toMatchObject({ reputation: 36, fatigue: 53 });
    expect(readSeasonalCaseProgress({ ...closed, currentWeek: closed.currentWeek + 1 }, closed.reports.filed).disposition)
      .toBe("shared");
  });

  it("uses the filed decision receipt rather than a conflicting presentation field", () => {
    const start = beforeInjuryWindow();
    const report = { ...start.reports.filed, recommendedAction: "offerAcademyPlace" as const };
    const offered = offerSeasonEventDecisions({ ...start, reports: { filed: report } });
    expect(offeredLabels(offered)).toContain(update);
  });

  it.each(["pass", "inviteForTrial", "offerAcademyPlace"] as ReportRecommendedAction[])(
    "leaves the availability note out when the filed action is %s",
    action => {
      const start = beforeInjuryWindow();
      const report = { ...start.reports.filed, recommendedAction: action, decisionReceipt: undefined };
      const filed = { ...report, decisionReceipt: createScoutingDecisionReceipt(report) };
      const offered = offerSeasonEventDecisions({ ...start, reports: { filed } });
      expect(offeredLabels(offered)).not.toContain(update);
    },
  );

  it("requires current, owned and uncontested evidence that has not already been shared", () => {
    const start = beforeInjuryWindow();
    const report = start.reports.filed;
    const ineligible = [
      { ...report, scoutId: "other" },
      { ...report, submittedWeek: start.currentWeek - 10 },
      { ...report, forecastWatchSourceIds: ["same", "same"] },
      { ...report, evidenceAssessment: { frameComparison: { challenge: { id: "challenge" }, verdict: "open" } } },
    ] as ScoutReport[];
    for (const filed of ineligible) {
      expect(offeredLabels(offerSeasonEventDecisions({ ...start, reports: { filed } }))).not.toContain(update);
    }
    const alreadyShared = {
      ...start,
      seasonalDecisionMemory: {
        earlySeasonAssessment: {
          season: 1, week: start.currentWeek - 1, label: "Defend your scouting calls",
          posture: "present" as const, reportId: report.id, playerId: report.playerId,
        },
      },
    };
    expect(offeredLabels(offerSeasonEventDecisions(alreadyShared))).not.toContain(update);
  });

  it("keeps recovery available for an employer vacancy that is due soon", () => {
    const start = beforeInjuryWindow();
    const vacancy = {
      id: "vacancy", clubId: "academy", type: "academyPlacement", reason: "vacancy",
      createdWeek: start.currentWeek - 2, createdSeason: 1, expiresWeek: start.currentWeek + 1, expiresSeason: 1,
      requiredPositions: ["CM"], developmentPriority: "highCeiling", maxAge: 18, riskTolerance: "medium",
      weeklyWageBudget: 100, competitionPressure: 50, status: "open",
    } satisfies YouthRecruitmentBrief & { reason: "vacancy" };
    const offered = offerSeasonEventDecisions({
      ...start,
      scout: { ...start.scout, currentClubId: vacancy.clubId, careerPath: "club" },
      youthRecruitmentBriefs: { [vacancy.id]: vacancy },
    });
    expect(offered.seasonEvents[0].decisionContext?.deadline).toMatchObject({
      kind: "vacancy", reportAddressesVacancy: false,
    });
    expect(offeredLabels(offered)).not.toContain(update);
    expect(pick(offered)).toBe(recover);
  });
});
