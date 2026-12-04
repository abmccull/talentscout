import { fileRoleReturn } from "./returnReceiptHarness";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { expect, it } from "vitest";
import type { GameState, Scout, ScoutReport } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance";
import { createWeekSchedule } from "@/engine/core/calendar";
import { canSubmitVacancyLoan, submitVacancyLoan } from "@/engine/finance/vacancyLoanTrial";
import { seniorLoanRoleInterest } from "@/engine/finance/vacancyLoanFit";
import { settleVacancyLoanTrials } from "@/engine/reports/settleVacancyLoanTrials";
import { processAILoanDeals } from "@/engine/world/loans";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld } from "@/engine/world/playerLifecycle";
import { deriveRecruitmentOpportunities } from "@/engine/recruitment/recruitmentOpportunities";
import { seniorIntroductionRecipients } from "@/engine/reports/seniorIntroductions";
import { createRNG } from "@/engine/rng";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";
import { activeTrialLoanPositions } from "@/engine/finance/seniorScoutingCalls";

const owner = "abstract-a", target = "abstract-b", playerId = owner + "-8", callId = "left-wing-opening";
const reportId = "match-report";

function world(): GameState {
  const w = buildAbstractCompetitionHarness();
  const scout = { id: "owner", careerPath: "independent", careerTier: 2, reputation: 72 } as Scout;
  const finances = initializeFinances(scout, "independent", "normal");
  const cover = { ...w.players[playerId], id: "wing-cover" };
  w.players[cover.id] = cover;
  w.clubs[owner].playerIds.push(cover.id);
  Object.assign(w.players[playerId], { age: 23, morale: 1, contractExpiry: 8, currentAbility: 48, attributes: { strength: 16, dribbling: 18 } });
  Object.assign(w.players[target + "-8"], { attributes: { strength: 10, dribbling: 9 } });
  Object.assign(w.clubs[target], { reputation: 59, budget: 2_000_000, weeklyWageBudget: 200_000 });
  finances.seniorScoutingCall = { id: callId, kind: "openVacancy", clubId: target, playerId, position: "LW", sourceClubId: owner,
    opened: { season: 3, week: 1 }, expires: { season: 3, week: 8 }, reason: "The club needs a winger", fixtureIds: [], playersAtPosition: [target + "-8"] };
  const watch = { id: "touchline", season: 3, week: 1, playerId, scoutId: scout.id, context: "liveMatch" as const,
    matchId: "match", attributeReadings: [], notes: [], flaggedMoments: [] };
  const report: ScoutReport = { id: reportId, scoutId: scout.id, playerId, submittedSeason: 3, submittedWeek: 2,
    conviction: "recommend", qualityScore: 70, strengths: [], weaknesses: [], estimatedValue: 240_000,
    attributeAssessments: [], evidenceObservationIds: [watch.id], summary: "Beat the outside defender at pace." };
  return minimalGameState({ ...w, scout, finances, seed: "loan-vacancy", currentSeason: 3, currentWeek: 2, schedule: createWeekSchedule(2,3),
    trialEnquiries: { rep: { id: "rep", topic: "representative", source: "Toby Bell", season: 3, week: 2, vacancyId: callId,
      clubId: target, playerId, reason: "role", signal: "encouraging", detail: "He would consider competing to start.", cost: 0, loanInterest: "competeToStart", loanOwnerClubId: owner } },
    fixtures: {}, inbox: [], reports: { [reportId]: report }, observations: { [watch.id]: watch }, reportDeliveries: {}, playerMovementHistory: [],
    freeAgentPool: { agents: [], lastRefreshSeason: 3, totalReleasedThisSeason: 0, totalSignedThisSeason: 0, totalRetiredThisSeason: 0 } });
}

it("requires the representative's dated indication, a shareable watch, and the real club's vacant place", () => {
  const s = world();
  expect(seniorLoanRoleInterest(s, playerId, target)).toBe(true);
  expect(canSubmitVacancyLoan(s, callId, playerId, reportId)).toBe(true);
  const otherClub = { ...s.reports[reportId], intendedClubId: owner };
  for (const blocked of [{ ...s, trialEnquiries: {} }, { ...s, observations: {} }, { ...s, reports: { [reportId]: otherClub } },
    { ...s, trialEnquiries: { rep: { ...s.trialEnquiries!.rep, clubId: owner } } },
    { ...s, trialEnquiries: { rep: { ...s.trialEnquiries!.rep, loanOwnerClubId: "old-owner" } } },
    { ...s, currentWeek: 9 }, { ...s, players: { ...s.players, [playerId]: { ...s.players[playerId], contractExpiry: 4 } } }]) {
    expect(submitVacancyLoan(blocked, callId, playerId, reportId)).toBe(blocked);
  }
});

it("uses one trial, defers registration to the normal loan system and credits no permanent placement fee", () => {
  const s = world();
  const sent = submitVacancyLoan(s, callId, playerId, reportId);
  expect(sent.finances!.seniorScoutingCall?.nominationId).toBe(callId + "/loan-trial");
  expect(deriveRecruitmentOpportunities(sent)).toEqual([]);
  expect(seniorIntroductionRecipients(sent, playerId, reportId).some(r => r.club.id === target)).toBe(false);
  expect(submitVacancyLoan(sent, callId, playerId, reportId)).toBe(sent);
  const preTrial = processAILoanDeals(sent, 2, 3, createRNG("before"), 38, []);
  expect(preTrial.updatedRecommendations[0]).toMatchObject({ status: "pending" });
  expect(preTrial.deals).toEqual([]);
  const passed = settleVacancyLoanTrials({ ...JSON.parse(JSON.stringify(sent)), currentWeek: 3 });
  expect(passed.loanRecommendations![0].agencyTrial?.status).toBe("passed");
  expect(settleVacancyLoanTrials(passed)).toBe(passed);
  const offers = Array.from({ length: 24 }, (_, i) => processAILoanDeals(passed, 3, 3, createRNG("actual-terms-" + i), 38, []));
  expect(offers.some(row => row.updatedRecommendations[0].status === "rejected")).toBe(true);
  const result = offers.find(row => row.deals.length)!;
  expect(result.deals[0]).toMatchObject({ playerId, loanClubId: target, parentClubId: owner, agreedPlayingTime: "regular" });
  const deal = result.deals[0];
  const resolution = resolvePlayerMovements(getLifecycleWorld(passed), [{ type: "loanStart", playerId, deal }], 3, 3, 38);
  expect(resolution.rejected).toEqual([]);
  const applied = withLifecycleWorld({ ...passed, loanRecommendations: result.updatedRecommendations }, resolution.state);
  expect(applied.playerMovementHistory).toContainEqual(expect.objectContaining({ type: "loanStart", playerId, loanDealId: deal.id, toClubId: target }));
  expect(applied.players[playerId]).toMatchObject({ onLoan: true, clubId: target, contractClubId: owner });
  const versatile = { ...applied, players: { ...applied.players, [playerId]: {
    ...applied.players[playerId], position: "RW" as const, secondaryPositions: ["LW" as const],
  } } };
  expect(activeTrialLoanPositions(versatile).get(target)?.has("LW")).toBe(true);
  expect(activeTrialLoanPositions({ ...versatile, activeLoans: [] }).has(target)).toBe(false);
  expect(applied.finances!.balance).toBe(s.finances!.balance);
  expect(applied.finances!.agencyPlacementAgreements ?? []).toEqual([]);
});

it("lets a filled position, failed trial or unaffordable package defeat a loan referral", () => {
  const s = submitVacancyLoan(world(), callId, playerId, reportId);
  const filled = { ...s.clubs[target], playerIds: [...s.clubs[target].playerIds, owner + "-8"] };
  const closed = settleVacancyLoanTrials({ ...s, currentWeek: 3, clubs: { ...s.clubs, [target]: filled } });
  expect(closed.loanRecommendations![0]).toMatchObject({status:"rejected", responseReason:expect.stringMatching(/filled/)});
  const injured = { ...s, currentWeek: 3, players: { ...s.players, [playerId]: { ...s.players[playerId], injured: true } } };
  expect(settleVacancyLoanTrials(injured).loanRecommendations![0].agencyTrial?.status).toBe("declined");
  const penniless = settleVacancyLoanTrials({ ...s, currentWeek: 3, clubs: { ...s.clubs, [target]: { ...s.clubs[target], budget: 0 } } });
  const result = processAILoanDeals(penniless, 3, 3, createRNG("no-funds"), 38, []);
  expect(result.updatedRecommendations[0].status).toBe("rejected");
  expect(result.deals).toEqual([]);
});

it.skipIf(IS_YOUTH_EARLY_ACCESS)("freezes the candidate's second reading only on a successful loan trial submission", () => {
  const s = world(), rival = "abstract-c-8", rivalWatch = { ...s.observations.touchline, id: "rival-watch", playerId: rival, matchId: "rival-fixture" };
  const compared = { ...s, observations: { ...s.observations, [rivalWatch.id]: rivalWatch } };
  const state = fileRoleReturn(compared, playerId, "LW", "loan-return");
  const refused = { ...state, trialEnquiries: {} };
  expect(submitVacancyLoan(refused, callId, playerId, reportId)).toBe(refused);
  const sent = submitVacancyLoan(state, callId, playerId, reportId);
  const id = sent.finances!.seniorScoutingCall!.nominationId!;
  expect(sent.loanRecommendations?.find(r => r.id === id)).toMatchObject({ playerId, agencyTrial: { status: "booked" } });
  const proof = sent.placementFollowThrough?.recommendations?.[id]?.returnEvidence;
  expect(proof).toMatchObject({ nominee: { id: playerId }, after: { id: playerId },
    evidence: [{ playerId, sourceId: "loan-return" }] });
  expect(proof?.before).toBeUndefined();
  expect(submitVacancyLoan(sent, callId, playerId, reportId)).toBe(sent);
  expect(sent.playerMovementHistory).toEqual(s.playerMovementHistory);
  expect(sent.finances!.balance).toBe(s.finances!.balance);
});
