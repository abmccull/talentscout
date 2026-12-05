import { makeClubRoleDemand } from "@/engine/finance/clubRoleDemand";
import { assessTrialCandidateCases } from "@/engine/finance/trialCasePreference";
import { fileRoleReturn } from "./returnReceiptHarness";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { isPlacementFollowThroughBook } from "@/engine/finance/placementFollowThroughValidation";
import { describe, expect, it } from "vitest";
import type { Fixture, GameState, Observation, Scout, ScoutReport, StaffScoutingWorkProduct } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance";
import { closeSeniorScoutingCall, endorseVacancyFieldReport, seniorVacancyBook } from "@/engine/finance/seniorVacancy";
import { seniorIntroductionQuotes, seniorIntroductionRecipients, sendSeniorIntroduction } from "@/engine/reports/seniorIntroductions";
import { settleSeniorIntroductions } from "@/engine/reports/seniorRegistration";
import { registrationCreditsForClub } from "@/engine/reports/registrationCreditRecords";
import { commercialBlockForReason, trialBudgetReason } from "@/engine/reports/prospectBackingRecords";
import { getEmployeeTrackRecord } from "@/engine/finance/employeeTrackRecord";
import { getLatestReportInScope } from "@/engine/reports/reportAccountability";
import { selectOpportunityDrivenTransfers } from "@/engine/core/gameLoop";
import { createRNG } from "@/engine/rng";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld } from "@/engine/world/playerLifecycle";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";

const buyer = "abstract-b", seller = "abstract-a", alternative = seller + "-8", preferred = "abstract-c-8";
function world() {
  const w = buildAbstractCompetitionHarness();
  const scout = { id: "owner", careerPath: "independent", careerTier: 2, reputation: 45 } as Scout;
  const finances = initializeFinances(scout, "independent", "normal");
  const reserve = { ...w.players[alternative], id: "cover" };
  const players = { ...w.players, cover: reserve, [alternative]: { ...w.players[alternative], attributes: { ...w.players[alternative].attributes, strength: 14, dribbling: 20 } },
    [buyer + "-8"]: { ...w.players[buyer + "-8"], attributes: { ...w.players[buyer + "-8"].attributes, strength: 10, dribbling: 10 } } };
  const clubs = { ...w.clubs, [seller]: { ...w.clubs[seller], playerIds: [...w.clubs[seller].playerIds, reserve.id] },
    [buyer]: { ...w.clubs[buyer], budget: 20_000_000, scoutingBudget: 90_000, weeklyWageBudget: 1_000_000 } };
  const watch: Observation = { id: "old-match", context: "liveMatch", matchId: "earlier-fixture", scoutId: scout.id, playerId: alternative,
    week: 1, season: 3, notes: [], flaggedMoments: [{ phase:2,description:"Carried beyond the marker.",attribute:"dribbling",positive:true }], attributeReadings: [] };
  const report: ScoutReport = { id: "old-report", playerId: alternative, scoutId: scout.id, submittedWeek: 2, submittedSeason: 3,
    conviction: "recommend", summary: "He got his body across the defender.", attributeAssessments: [], strengths: [], weaknesses: [],
    evidenceObservationIds: [watch.id], qualityScore: 75, estimatedValue: 65_000 };
  finances.seniorScoutingCall = { id: "vacancy", kind: "openVacancy", playerId: preferred, clubId: buyer, sourceClubId: "abstract-c", position: "LW",
    playersAtPosition: [buyer + "-8"], reason: "Left wing cover", fixtureIds: ["preferred-fixture"], opened: { season: 3, week: 3 }, expires: { season: 3, week: 7 } };
  return minimalGameState({ ...w, clubs, players, scout, finances, currentWeek: 3, currentSeason: 3, observations: { [watch.id]: watch },
    reports: { [report.id]: report }, scoutingCases: {}, reportDeliveries: {}, inbox: [], contacts: {}, fixtures: {}, seed: "vacancy", playerMovementHistory: [],
    freeAgentPool: { agents: [], lastRefreshSeason: 3, totalReleasedThisSeason: 0, totalSignedThisSeason: 0, totalRetiredThisSeason: 0 } });
}
function nomination(state: GameState, reportId = "old-report") {
  const recipient = seniorIntroductionRecipients(state, alternative, reportId).find(row => row.club.id === buyer)!;
  expect(recipient).toBeDefined();
  const quote = seniorIntroductionQuotes(state, recipient)[0];
  return { id: recipient.introduction.id, quote, sent: sendSeniorIntroduction(state, alternative, buyer, quote.choice, quote.id, reportId) };
}

it("two different directors can accept or hold the same conditional recommendation without changing cash or granting a placement", () => {
  const baseline=world();
  const watch=baseline.observations["old-match"];
  const fixtureId = watch.matchId!, factId = fixtureId + "/0/2";
  const detail = "Drew the pressing forward and returned the ball to the free holder.";
  const fixture: Fixture = { id: fixtureId, leagueId: baseline.clubs[seller].leagueId, homeClubId: seller,
    awayClubId: buyer, played: true, season: watch.season, week: watch.week,
    fieldworkAccount: {version: 1, fixtureId, spells: [{index: 0, start: 1, end: 30, subjectId: alternative, accounts: [{
      id: factId, playerId: alternative, playerName: "Test midfielder", minute: 27, detail, vantage: "actor", eventIndex: 2,
      people: [{id: alternative, name: "Test midfielder", job: "Actor"}], problemId: "cdm-distributor-pivot-escape",
    }]}], marks: [factId]},
  };
  const state: GameState = {...baseline, fixtures: {...baseline.fixtures,[fixtureId]:fixture},
    players:{...baseline.players,[alternative]:{...baseline.players[alternative],position:"CDM"}},
    observations:{...baseline.observations,[watch.id]:{...watch,fieldworkMarkIds:[factId]}}};
  const source=state.finances!.seniorScoutingCall!;
  function fork(clubId:string,formation:string) {
    const club=state.clubs[clubId], position="CDM" as const;
    const call={...source,clubId,position,playersAtPosition:club.playerIds.filter(id=>state.players[id]?.position===position),
      roleDemand:makeClubRoleDemand(club,position,source.opened,source.expires,formation)};
    const branch={...state,finances:{...state.finances!,seniorScoutingCall:call}};
    const recipient=seniorIntroductionRecipients(branch,alternative,"old-report").find(r=>r.club.id===clubId)!;
    expect(recipient.introduction.vacancyTrial).toBeDefined();
    const quote=seniorIntroductionQuotes(branch,recipient)[0];
    const send=(s:GameState,id:string)=>sendSeniorIntroduction(s,alternative,clubId,quote.choice,quote.id,"old-report",undefined,undefined,id);
    return {branch,result:send(branch,factId),send};
  }
  const pair=fork(buyer,"4-2-3-1"), solo=fork("abstract-c","4-3-3");
  expect(pair.result.finances!.seniorScoutingCall?.nominationId).toBeTruthy();
  const receipt=Object.values(pair.result.seniorIntroductions!)[0];
  expect(JSON.parse(JSON.stringify(receipt.vacancyTrial)).roleCondition).toMatchObject({observationId:watch.id,sourceId:watch.matchId,evidenceId:factId,evidenceDetail:detail,reportId:"old-report",response:"consider",demand:{briefId:"cdm-distributor"}});
  expect(solo.result.finances!.seniorScoutingCall).toMatchObject({clubId:"abstract-c",roleReplies:[{response:"seekEvidence",demand:{briefId:"cdm-screen"},observationId:watch.id}]});
  expect(solo.result.finances!.seniorScoutingCall?.nominationId).toBeUndefined();
  expect(solo.send(solo.result,factId)).toBe(solo.result);
  const blank = {...solo.branch, fixtures: {[fixtureId]: {...fixture, fieldworkAccount: {...fixture.fieldworkAccount!, marks: []}}}};
  expect(solo.send(blank, factId)).toBe(blank);
  const account = fixture.fieldworkAccount!, spell = account.spells[0];
  const wide = {...solo.branch, fixtures: {[fixtureId]: {...fixture, fieldworkAccount: {...account,
    spells: [{...spell, accounts: [{...spell.accounts[0],vantage:"wide" as const}]}]}}}};
  expect(solo.send(wide, factId)).toBe(wide);
  const late = {...solo.branch, observations:{[watch.id]:{...state.observations[watch.id],week:3}}};
  expect(solo.send(late, factId)).toBe(late);
  expect(solo.send(solo.branch,"private-other-watch")).toBe(solo.branch);
  expect(fork("abstract-c","4-2-3-1").result.finances!.seniorScoutingCall?.nominationId).toBeTruthy();
  for(const branch of [pair,solo]) {
    expect(branch.result.finances!.balance).toBe(branch.branch.finances!.balance);
    expect(branch.result.finances!.transactions).toEqual(branch.branch.finances!.transactions);
    expect(branch.result.players).toBe(branch.branch.players);
    const stale={...branch.branch,currentWeek:source.expires.week+1};
    expect(branch.send(stale,factId)).toBe(stale);
  }
});

describe("the director's single trial place", () => {
  it("lets a known alternative earn the vacancy, reach real transfer selection and pay on one registration", () => {
    const state = world(), call = state.finances!.seniorScoutingCall!;
    expect(seniorVacancyBook(state, call).map(p => p.id)).toEqual([preferred, alternative]);
    const { id, quote, sent } = nomination(state);
    expect(sent.finances!.seniorScoutingCall?.nominationId).toBe(id);
    expect(sent.finances!.balance).toBe(state.finances!.balance);
    expect(sendSeniorIntroduction(sent, alternative, buyer, quote.choice, quote.id)).toBe(sent);
    expect(closeSeniorScoutingCall(sent, call.id)).toBe(sent);
    expect(selectOpportunityDrivenTransfers(sent, createRNG("before-trial"))).toEqual([]);
    const passed = settleSeniorIntroductions(sent, { ...JSON.parse(JSON.stringify(sent)), currentWeek: 4 });
    expect(passed.seniorIntroductions?.[id]).toMatchObject({ status: "open", vacancyTrial: { status: "passed" } });
    expect(passed.finances!.balance).toBe(sent.finances!.balance);
    expect(settleSeniorIntroductions(passed, passed)).toBe(passed);
    const offer = Array.from({ length: 60 }, (_, i) => selectOpportunityDrivenTransfers(passed, createRNG("terms-" + i))[0]).find(Boolean)!;
    expect(offer).toMatchObject({ playerId: alternative, toClubId: buyer });
    const registered = resolvePlayerMovements(getLifecycleWorld(passed), [{ ...offer, type: "permanentTransfer" }], 4, 3, 38);
    expect(registered.rejected).toEqual([]);
    const paid = settleSeniorIntroductions(passed, withLifecycleWorld(passed, registered.state));
    expect(paid.players[alternative].clubId).toBe(buyer);
    expect(paid.seniorIntroductions?.[id]?.status).toBe("registered");
    expect(paid.finances!.agencyPlacementAgreements).toHaveLength(1);
    expect(paid.scout.reputation).toBe(sent.scout.reputation+2);
    expect(registrationCreditsForClub(paid,buyer)).toMatchObject([{ sourceId:id,evidenceId:"old-match",reportId:"old-report",delta:2,
      playerId:alternative,clubId:buyer,scoutId:"owner",season:3,week:4 }]);
    expect(settleSeniorIntroductions(sent, JSON.parse(JSON.stringify(paid))).scout.reputation).toBe(paid.scout.reputation);
    expect(settleSeniorIntroductions(sent, paid).finances!.balance).toBe(paid.finances!.balance);
  });
  it("accepts cited advice to pass or an uncredited decline, and rejects stale or unsupported recommendations", () => {
    const state = world(), call = state.finances!.seniorScoutingCall!, r = state.reports["old-report"];
    const { quote } = nomination(state);
    for (const unavailable of [
      { ...state, currentWeek: 8 }, { ...state, observations: {} },
      { ...state, reports: { [r.id]: { ...r, intendedClubId: seller } } },
      { ...state, finances: { ...state.finances!, seniorScoutingCall: { ...call, kind: undefined } } },
      { ...state, clubs: { ...state.clubs, [buyer]: { ...state.clubs[buyer], playerIds: [...state.clubs[buyer].playerIds, preferred] } } },
    ]) expect(sendSeniorIntroduction(unavailable, alternative, buyer, quote.choice, quote.id)).toBe(unavailable);
    const pass = { ...state, reports: { [r.id]: { ...r, recommendedAction: "pass" as const, conviction: "note" as const } } };
    const done = closeSeniorScoutingCall(pass, call.id, r.id);
    expect(done.finances!.seniorScoutingCall?.passReportId).toBe(r.id);
    expect(done.finances!.seniorScoutingCall?.closed).toBeUndefined();
    expect(done.finances!.clientRelationships[0]?.totalReportsDelivered).toBe(1);
    expect(closeSeniorScoutingCall(done, call.id, r.id)).toBe(done);
    expect(closeSeniorScoutingCall(state, call.id).finances!.clientRelationships).toEqual(state.finances!.clientRelationships);
  });
  it("separates football, budget and vacancy closure with no payment for failed trials", () => {
    const state = world();
    const { sent, id } = nomination(state);
    const rejected = (next: GameState) => settleSeniorIntroductions(sent, { ...next, currentWeek: 4 }).seniorIntroductions![id];
    expect(rejected({ ...sent, players: { ...sent.players, [alternative]: { ...sent.players[alternative],
      attributes: { ...sent.players[alternative].attributes, dribbling: 1 } } } })).toMatchObject({ status: "declined", vacancyTrial: { status: "declined" } });
    expect(rejected({ ...sent, clubs: { ...sent.clubs, [buyer]: { ...sent.clubs[buyer], weeklyWageBudget: 1, budget: 1 } } })).toMatchObject({
      status: "declined", vacancyTrial: { status: "passed", commercialBlock: "budget", reason: expect.stringContaining("cash budget and the weekly wage") } });
    const wagesOnly = rejected({ ...sent, clubs: { ...sent.clubs, [buyer]: { ...sent.clubs[buyer], weeklyWageBudget: 1 } } });
    const cashOnly = rejected({ ...sent, clubs: { ...sent.clubs, [buyer]: { ...sent.clubs[buyer], budget: 1 } } });
    expect(wagesOnly.vacancyTrial?.reason).toMatch(/coaching exercise,.*weekly wage exceeds the club’s remaining payroll budget/);
    expect(cashOnly.vacancyTrial?.reason).toMatch(/coaching exercise,.*signing payment exceed the club’s cash budget/);
    expect(rejected({ ...sent, clubs: { ...sent.clubs, [buyer]: { ...sent.clubs[buyer], playerIds: [...sent.clubs[buyer].playerIds, preferred] } } }))
      .toMatchObject({ status: "declined", vacancyTrial: { reason: expect.stringContaining("filled") } });
  });
  it("explains a contingent reserve separately when the upfront payment itself fits", () => {
    for (const weekly of [0, -1]) {
      const reason = trialBudgetReason({ remainingBudget: 100, remainingBudgetAfterReserve: -1, remainingWeeklyHeadroom: weekly });
      expect(reason).toMatch(weekly === 0 ? /reserve enough cash/ : /add-on reserve and weekly wage/);
      expect(commercialBlockForReason(reason)).toBe("budget");
    }
    expect(commercialBlockForReason("The coaches backed the trial. The director could not fit the proposed fee and wages into the club's recruitment budget.")).toBe("budget");
  });
  it("never pays on a late-arriving transfer that actually occurred before the trial", () => {
    const { sent, id } = nomination(world());
    const passed = settleSeniorIntroductions(sent, { ...sent, currentWeek: 4 });
    expect(passed.seniorIntroductions![id].vacancyTrial).toMatchObject({ date: { season: 3, week: 4 }, status: "passed" });
    const late = { ...passed, currentWeek: 5, playerMovementHistory: [{ id: "prior-registration", type: "permanentTransfer" as const,
      fromClubId: seller, toClubId: buyer, playerId: alternative, season: 3, week: 3, fee: 900_000 }] };
    const reconciled = settleSeniorIntroductions(passed, late);
    expect(reconciled.seniorIntroductions![id].status).toBe("closed");
    expect(reconciled.finances!.agencyPlacementAgreements ?? []).toEqual([]);
    expect(reconciled.finances!.balance).toBe(sent.finances!.balance);
  });
  it("lets the owner stand behind a signed-off staff fixture without claiming a personal watch or disclosing client work", () => {
    const state = world();
    const product: StaffScoutingWorkProduct = { id: "fixture-read", playerId: alternative, employeeId: "associate", employeeName: "R. Day",
      createdSeason: 3, createdWeek: 1, status: "approved", reviewerId: "owner", qualityScore: 57, suggestedConviction: "investigate",
      signals: [{ id: "field", category: "performance", evidenceDate: { season: 3, week: 1 }, source: "liveCoverage", statement: "Received under the marker.", confidence: "working" }],
      limitation: "Only one half played.", fixtureVisit: { id: "match", day: 5, kind: "associate", fee: 150, attribute: "dribbling", low: 8, high: 13 } };
    state.finances!.staffWorkProducts = [product]; state.observations = {}; state.reports = {};
    expect(seniorVacancyBook(state, state.finances!.seniorScoutingCall!).map(p => p.id)).toContain(alternative);
    const backed = endorseVacancyFieldReport(state, "vacancy", product.id), report = Object.values(backed.reports)[0];
    expect(report.summary).toContain(product.employeeName);
    expect(backed.observations).toEqual({});
    expect(getLatestReportInScope(Object.values(backed.reports), state.scout.id, alternative)).toBeUndefined();
    const { id,sent } = nomination(backed, report.id);
    expect(sent.finances!.seniorScoutingCall?.nominationId).toBe(id);
    const passed = settleSeniorIntroductions(sent,{ ...sent,currentWeek:4 });
    const offer = Array.from({ length:60 },(_,i)=>selectOpportunityDrivenTransfers(passed,createRNG("terms-"+i))[0]).find(Boolean)!;
    const move = resolvePlayerMovements(getLifecycleWorld(passed),[{...offer,type:"permanentTransfer"}],4,3,38);
    const registered = settleSeniorIntroductions(passed,withLifecycleWorld(passed,move.state));
    const cash = registered.finances!.transactions.find(t=>t.category === "placement")!;
    expect(registered.observations).toEqual({});
    expect(registrationCreditsForClub(registered,buyer)).toMatchObject([{ staffId:"associate",staffName:"R. Day",evidenceId:product.id }]);
    expect(getEmployeeTrackRecord(registered.finances!,"associate")).toMatchObject({ placements:1,reputationGained:2,revenue:cash.amount });
    expect(endorseVacancyFieldReport(backed, "vacancy", product.id)).toBe(backed);
    const restricted = { ...state, finances: { ...state.finances!, staffWorkProducts: [{ ...product, clientClubId: seller }] } };
    expect(endorseVacancyFieldReport(restricted, "vacancy", product.id)).toBe(restricted);
  });
});

it.skipIf(IS_YOUTH_EARLY_ACCESS)("remembers the rival's second reading when the owner sends a different permanent nominee", () => {
  const s = world(), original = s.observations["old-match"];
  const opponent: Observation = { ...original, id: "incumbent-first-look", playerId: preferred, matchId: "incumbent-first-game" };
  const tied = { ...s, observations: { ...s.observations, [opponent.id]: opponent } };
  const outsider = seller + "-1";
  const separateCase = fileRoleReturn(tied, outsider, s.players[outsider].position, "different-ground");
  const state = fileRoleReturn(separateCase, preferred, "LW", "second-saturday");
  const { sent, quote, id } = nomination(state);
  const saved = sent.placementFollowThrough?.recommendations?.[id]?.returnEvidence;
  expect(saved).toMatchObject({ nominee: { id: alternative }, after: { id: preferred },
    evidence: [{ playerId: preferred, sourceId: "second-saturday", week: s.currentWeek, observer: "You" }] });
  expect(saved?.before).toBeUndefined();
  expect(sent.seniorIntroductions?.[id].playerId).toBe(alternative);
  expect(sent.finances!.balance).toBe(state.finances!.balance);
  expect(sent.fixtures).toEqual(state.fixtures);
  const late = fileRoleReturn({ ...sent, currentWeek: 4 }, alternative, "LW", "third-saturday");
  expect(sendSeniorIntroduction(late, alternative, buyer, quote.choice, quote.id, "old-report")).toBe(late);
  expect(late.placementFollowThrough?.recommendations?.[id]?.returnEvidence).toEqual(saved);
  expect(isPlacementFollowThroughBook(JSON.parse(JSON.stringify(sent.placementFollowThrough)))).toBe(true);
});

it.skipIf(IS_YOUTH_EARLY_ACCESS)("never attributes another player's existing observation to the submitted case", () => {
  const s = world();
  const withReturn = fileRoleReturn(s, preferred, "LW", "shared-ground");
  const evidenceId = "shared-ground/" + preferred;
  const misplaced = { ...withReturn, observations: { ...withReturn.observations,
    [evidenceId]: { ...withReturn.observations[evidenceId], playerId: seller + "-1" } } };
  const cases = assessTrialCandidateCases(misplaced, "LW", [
    { id: preferred, name: "Club candidate" }, { id: alternative, name: "Agency alternative" },
  ]);
  expect(cases.candidates.find(row => row.id === preferred)?.returns).toEqual([]);
  const { sent, id } = nomination(misplaced);
  expect(sent.seniorIntroductions?.[id].playerId).toBe(alternative);
  expect(sent.placementFollowThrough?.recommendations?.[id]?.returnEvidence).toBeUndefined();
});
