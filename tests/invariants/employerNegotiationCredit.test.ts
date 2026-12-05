import "fake-indexeddb/auto";
import { expect,it } from "vitest";
import type { ClubResponse,GameState,Scout,ScoutReport } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance/expenses";
import { employerRecommendation } from "@/engine/reports/employerRecommendation";
import { createFinanceActions } from "@/stores/actions/financeActions";
import type { GameStoreState } from "@/stores/gameStoreTypes";
import { buildAbstractCompetitionHarness,minimalGameState } from "./abstractCompetitionHarness";
import { useGameStore } from "@/stores/gameStore";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { createRNG } from "@/engine/rng";
import { generateDirectives } from "@/engine/firstTeam/directives";

const buyer = "abstract-b", playerId = "abstract-a-8";
function career(withEvidence: boolean) {
  const world = buildAbstractCompetitionHarness();
  const player = world.players[playerId];
  world.players.cover = { ...player,id:"cover" };
  world.clubs[player.clubId!].playerIds.push("cover");
  Object.assign(world.clubs[buyer],{ reputation:90,budget:20_000_000,weeklyWageBudget:1_000_000 });
  const scout = { id:"owner",careerPath:"club",careerTier:2,primarySpecialization:"firstTeam",currentClubId:buyer,reputation:42 } as Scout;
  const report = { id:"case-report",caseId:"case",scoutId:scout.id,playerId,conviction:"recommend",submittedSeason:1,
    submittedWeek:2,intendedClubId:buyer,attributeAssessments:[],strengths:[],weaknesses:[],summary:"He runs off the outside shoulder.",
    qualityScore:78,estimatedValue:500_000 } satisfies ScoutReport;
  const response:ClubResponse = { reportId:report.id,clubId:buyer,response:"interested",feedback:"Bring him in.",reputationDelta:1,week:2,season:1 };
  const state = minimalGameState({ ...world,scout,seed:"employer",currentSeason:1,currentWeek:3,difficulty:"normal",fixtures:{},transferRecords:[],
    transferWindow:{type:"summer",isOpen:true,openWeek:1,closeWeek:6,urgentRequestCount:0},reports:{[report.id]:report},reportDeliveries:{},
    finances:initializeFinances(scout,"club","normal"),inbox:[],contacts:{},scoutingCases:{},playerMovementHistory:[],
    activeLoans:[],activeNegotiations:[],freeAgentPool:{agents:[],lastRefreshSeason:1,totalReleasedThisSeason:0,
      totalSignedThisSeason:0,totalRetiredThisSeason:0},clubDecisions:{},clubResponses:withEvidence ? [response] : [] });
  let store = { gameState:state } as GameStoreState;
  const actions = createFinanceActions(()=>store, partial=>{store = { ...store,...(typeof partial === "function" ? partial(store) : partial) };});
  actions.initiateTransferNegotiation(playerId);
  const neg = store.gameState!.activeNegotiations![0];
  const delivery = employerRecommendation(report,response,buyer)!;
  expect(neg.startingDeliveryIds).toEqual(withEvidence ? [delivery.id] : []);
  // The board has accepted a price. Add a same-week report after talks started to try to claim the signing.
  const current = store.gameState!;
  const later:ScoutReport = { ...report,id:"late-report",submittedWeek:3 };
  const lateDelivery = employerRecommendation(later,{...response,reportId:later.id,week:3},buyer)!;
  store = { ...store,gameState:{ ...current,reports:{ ...current.reports,[later.id]:later },
    reportDeliveries:{ ...current.reportDeliveries,[lateDelivery.id]:lateDelivery },activeNegotiations:[{...neg,phase:"completed",agentInvolved:true}] } };
  actions.acceptNegotiation(neg.id);
  const settled = store.gameState!;
  expect(settled.players[playerId].clubId).toBe(buyer);
  expect(settled.activeNegotiations![0].registrationMovementId).toBe(settled.playerMovementHistory[0].id);
  const balance = settled.finances!.balance;
  store = { ...store,gameState:JSON.parse(JSON.stringify(settled)) as GameState };
  actions.acceptNegotiation(neg.id);
  expect(store.gameState!.finances!.balance).toBe(balance);
  expect(store.gameState!.playerMovementHistory).toHaveLength(1);
  return { settled,delivery,state,lateDelivery };
}

it("settles an employed scout's real prior recommendation, bonus and registration standing once",()=>{
  const {settled,delivery,state,lateDelivery} = career(true);
  expect(settled.reportDeliveries[delivery.id].signingCredit).toMatchObject({sourceId:delivery.id,playerId,clubId:buyer,scoutId:"owner",delta:2});
  expect(settled.reportDeliveries[lateDelivery.id].signingCredit).toBeUndefined();
  expect(settled.scout.reputation).toBe(44);
  expect(settled.reports[delivery.reportId!].clubResponse).toBe("signed");
  expect(settled.transferRecords[0].reportId).toBe(delivery.reportId);
  expect(settled.finances!.balance).toBeGreaterThan(state.finances!.balance);
});

it("keeps the transfer public when the buyer had no attributable recommendation at the opening of talks",()=>{
  const {settled,state,lateDelivery} = career(false);
  expect(settled.reportDeliveries[lateDelivery.id].signingCredit).toBeUndefined();
  expect(settled.scout.reputation).toBe(42);
  expect(settled.finances!.balance).toBe(state.finances!.balance);
  expect(Object.values(settled.reports).some(r=>r.clubResponse === "signed")).toBe(false);
});

it.skipIf(IS_YOUTH_EARLY_ACCESS)("files the owner’s observed report to their actual employer and settles the negotiated price, bonus and standing",async()=>{
  const get = useGameStore.getState;
  await get().startNewGame({ scoutFirstName:"Jo",scoutLastName:"Lane",scoutAge:32,specialization:"firstTeam",difficulty:"normal",
    worldSeed:"employer-transfer-field-test",startingCountry:"england",selectedCountries:["england"],openingMode:"desk",
    skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2} });
  const base = get().gameState!;
  const club = Object.values(base.clubs).filter(c=>base.managerProfiles[c.id]).sort((a,b)=>b.reputation-a.reputation)[0];
  const scout = { ...base.scout,careerPath:"club" as const,currentClubId:club.id,reputation:60,careerTier:2 as const };
  const fixtures = Object.values(base.fixtures).filter(f=>f.week === 2 && f.homeClubId !== club.id && f.awayClubId !== club.id);
  const submitted: string[] = [];
  const employer = { ...club,budget:250_000_000,weeklyWageBudget:8_000_000 };
  const directives = generateDirectives(createRNG("employer-directives"),employer,base.managerProfiles[club.id],base.players,1);
  const state = { ...base,scout,managerDirectives:directives,finances:initializeFinances(scout,"club","normal"),currentWeek:2,
    transferWindow:{type:"summer" as const,isOpen:true,openWeek:1,closeWeek:6,urgentRequestCount:0},
    clubs:{...base.clubs,[club.id]:employer} };
  for (const f of fixtures.slice(0,24)) {
    useGameStore.setState({gameState:state,activeMatch:null});
    if (!get().scheduleMatch(f.id)) continue;
    get().startMatch(f.id);
    const match = get().activeMatch;
    if (!match) continue;
    const home = base.clubs[f.homeClubId];
    const prospect = (match.homeStarterIds ?? []).map(id=>base.players[id]).find(p=>p && p.age<25 && p.age>=18 && !p.onLoan &&
      directives.some(d=>p.position===d.position && p.marketValue<=d.budgetAllocation*1.5) &&
      home.playerIds.filter(id=>base.players[id]?.position===p.position).length>1 && !submitted.includes(p.id));
    if (!prospect) continue;
    submitted.push(prospect.id);
    get().setFocus(prospect.id,"general");
    for (let phase=1;phase<match.phases.length;phase++) get().advancePhase();
    get().endMatch();
    const observation = Object.values(get().gameState!.observations).find(o=>o.matchId===f.id && o.playerId===prospect.id);
    if (!observation || !observation.attributeReadings.length && !observation.flaggedMoments.length) continue;
    get().selectPlayer(prospect.id);
    get().submitReport("strongRecommend","He beat the first press and looked for the runner before receiving.",["Reading the pass"],[]);
    const filed = get().gameState!;
    const delivery = Object.values(filed.reportDeliveries).find(del=>del.channel === "employerRecommendation" &&
      filed.reports[del.reportId!]?.playerId === prospect.id);
    if (!delivery) continue;
    expect(filed.reports[delivery.reportId!].evidenceObservationIds).toContain(observation.id);
    expect(observation.attributeReadings.length+observation.flaggedMoments.length).toBeGreaterThan(0);
    expect(delivery.clubId).toBe(club.id);
    const priorRep = filed.scout.reputation, priorCash = filed.finances!.balance;
    get().initiateTransferNegotiation(prospect.id);
    const negotiation = get().gameState!.activeNegotiations!.find(n=>n.playerId===prospect.id)!;
    expect(negotiation.startingDeliveryIds).toContain(delivery.id);
    get().submitTransferOffer(negotiation.id,Math.ceil(negotiation.initialAskingPrice*1.1));
    get().acceptNegotiation(negotiation.id);
    const result = get().gameState!;
    if (result.players[prospect.id].clubId !== club.id) continue;
    expect(result.reportDeliveries[delivery.id].signingCredit).toMatchObject({playerId:prospect.id,clubId:club.id,
      evidenceId:observation.id,sourceId:delivery.id,reportId:delivery.reportId,delta:2});
    expect(result.scout.reputation).toBeCloseTo(priorRep+2);
    expect(result.finances!.balance).toBeGreaterThan(priorCash);
    return;
  }
  const diagnostic = get().gameState!;
  throw new Error(JSON.stringify({ candidates:submitted.length,filed:Object.keys(diagnostic.reports).length,
    responses:diagnostic.clubResponses.map(r=>r.response),deliveries:Object.values(diagnostic.reportDeliveries).map(d=>d.channel),
    negotiations:diagnostic.activeNegotiations?.map(n=>n.phase),lastMessage:diagnostic.inbox.at(-1)?.title,body:diagnostic.inbox.at(-1)?.body }));
},120_000);
