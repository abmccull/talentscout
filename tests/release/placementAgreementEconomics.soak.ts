import "fake-indexeddb/auto";
import { gunzipSync, gzipSync } from "node:zlib";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { GameState } from "@/engine/core/types";
import { canScheduleActivity } from "@/engine/core/calendar";
import { useGameStore } from "@/stores/gameStore";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld } from "@/engine/world/playerLifecycle";
import { seniorIntroductionQuotes, seniorIntroductionRecipients, sendSeniorIntroduction } from "@/engine/reports/seniorIntroductions";
import * as placementMilestones from "@/engine/finance/agencyPlacementMilestones";
import { getAgencyRecruitmentCandidates } from "@/engine/finance/employeeRecruitment";
import { migrateSaveState } from "@/lib/db";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider:async()=>({save:async()=>undefined}),isSupabaseCloudSaveActive:async()=>false,
}));

const store=()=>useGameStore.getState();
const game=()=>store().gameState!;
const evidence=process.env.AGREEMENT_ECONOMICS;
const cache=process.env.AGREEMENT_CACHE;
const source=process.env.AGREEMENT_SOURCE;
const sourceChoice=process.env.AGREEMENT_CHOICE;
const staffing=process.env.AGREEMENT_OFFICE;
type FinancialRecord=NonNullable<GameState["finances"]>;
type Transaction=FinancialRecord["transactions"][number];

/** Exercise genuine free-agent decision conditions with a single prepared discoverable player and known client.
 * The world chooses the eventual signing club through the ordinary weekly process. */
describe.runIf(Boolean(cache && process.env.AGREEMENT_PREPARE_SENIOR))("senior introduction source",()=>{
  it("prepares a dated sporting lead without signing the player or paying the scout",async()=>{
    const bytes=await readFile(resolve(cache!,"youth-report-source.json.gz"));
    const original=JSON.parse(gunzipSync(bytes).toString("utf8")) as GameState;
    const clients=Object.values(original.clubs).filter(c=>c.playerIds.length>=13 && c.playerIds.length<=26 && c.budget>=2_000_000);
    const adults=Object.values(original.players).filter(p=>p.age>=20 && p.age<=27 && !p.onLoan && p.clubId && p.position!=="GK");
    for(const candidate of adults) {
      const owner=candidate.contractClubId??candidate.clubId;
      const movement=resolvePlayerMovements(getLifecycleWorld(original),[{type:"release",fromClubId:owner,playerId:candidate.id}],original.currentWeek,original.currentSeason);
      if(!movement.applied.length)continue;
      const released=withLifecycleWorld(original,movement.state);
      for(const client of clients) {
        if(client.id===owner || Math.abs(client.reputation-candidate.currentAbility/2)>20)continue;
        const s:GameState={...released,finances:{...released.finances!,
          clientRelationships:[{clubId:client.id,status:"active",satisfaction:75,totalReportsDelivered:1,totalRevenue:0,
            tenureWeeks:4,preferences:["firstTeam"],lastInteractionWeek:released.currentWeek,lastInteractionSeason:released.currentSeason}]},
          freeAgentPool:{...released.freeAgentPool!, agents:[...released.freeAgentPool!.agents.filter(a=>a.playerId!==candidate.id),{
            playerId:candidate.id,country:released.leagues[client.leagueId].country.toLowerCase(),releasedFrom:owner,releasedSeason:released.currentSeason,
            weeksInPool:1,maxWeeksInPool:30,wageExpectation:100,signingBonusExpectation:250,discoverySource:"contactTip",discoveredByScout:true,npcInterest:[],status:"available",
          }]}};
        const recipient=seniorIntroductionRecipients(s,candidate.id).find(r=>r.club.id===client.id);
        if(!recipient)continue;
        const quotes=seniorIntroductionQuotes(s,recipient);
        const quote=quotes.find(q=>q.choice==="upside");
        if(quotes.length!==2 || !quote)continue;
        const dry=sendSeniorIntroduction(s,candidate.id,client.id,quote.choice,quote.id);
        if(dry.seniorIntroductions?.[recipient.introduction.id]?.status!=="open")continue;
        await writeFile(resolve(cache!,"senior-lead.json.gz"),gzipSync(JSON.stringify(s)));
        await writeFile(resolve(cache!,"senior-lead.json"),JSON.stringify({playerId:candidate.id,name:candidate.firstName+" "+candidate.lastName,
          clubId:client.id,club:client.name,owner,quotes,source:"Controlled released player, known active client, already discovered contact tip, no terms sent and no engineered outcome."},null,2));
        return;
      }
    }
    throw new Error("No eligible client and discovered adult");
  });
});

function history(finances:FinancialRecord, id:string) {
  const agreement=finances.agencyPlacementAgreements!.find(a=>a.id===id)!;
  return {
    id:agreement.id, choice:agreement.choice, signed:agreement.signed, pathway:agreement.pathway, clubId:agreement.clubId, playerId:agreement.playerId,
    earned:agreement.clauses.reduce((sum,c)=>sum+(c.earnedAmount??0),0),
    received:agreement.clauses.reduce((sum,c)=>sum+(c.paidAmount??0),0),
    clauses:agreement.clauses.map(c=>({kind:c.kind,status:c.status,threshold:c.threshold,progress:c.progress,
      collected:c.paidAmount??0,earned:c.earnedAmount??0,expiresAfterSeasons:c.windowSeasons,evidence:c.evidenceIds,latest:c.lastEvidence})),
  };
}

function addedTransactions(before:Transaction[],after:Transaction[]) {
  // The game's transaction history is bounded. Compare multisets every week before old records rotate out.
  const known=new Map<string,number>();
  for(const entry of before){const key=JSON.stringify(entry); known.set(key,(known.get(key)??0)+1);}
  return after.filter(entry=>{const key=JSON.stringify(entry),count=known.get(key)??0;
    if(!count)return true; known.set(key,count-1); return false;});
}

function financeSummary(entries:Transaction[]) {
  const total=(test:(entry:Transaction)=>boolean)=>entries.reduce((v,t)=>v+(test(t)?t.amount:0),0);
  return {
    allNet:total(()=>true), payroll:-total(t=>t.amount<0 && (t.referenceId?.includes(":employee:") || /staff wages|employee salary/i.test(t.description))===true),
    staffExit:-total(t=>t.amount<0 && /severance/i.test(t.description)),
    reinvestment:-total(t=>t.amount<0 && /deposit for|office equipment changed|hiring fee/i.test(t.description)),
    chargedOperating:-total(t=>t.amount<0 && (t.referenceId?.includes(":operating-expenses")||t.category==="operatingCost")===true),
    consulting:total(t=>t.amount>0 && /consult/i.test((t.referenceId??"")+" "+t.description)),
    allCashOut:-total(t=>t.amount<0),allCashIn:total(t=>t.amount>0),
  };
}

async function authoredCareer(){
  const bytes=await readFile(resolve(cache!,source+"-signed-"+sourceChoice+".json.gz"));
  return migrateSaveState(JSON.parse(gunzipSync(bytes).toString("utf8")) as GameState);
}

function planOrdinaryWork(week:number) {
  // No further recommendations for this cohort: collect a real baseline of periods with no placement money.
  // Both agency sizes alternate the same desk-controlled paid and non-paying work.
  const available=store().getAvailableCalendarActivities();
  const wanted=week%4===0?["rest"]:["schoolMatch","consulting","networkMeeting","rest"];
  for(const type of wanted){
    const item=available.find(slot=>slot.type===type && !slot.hiddenLeagueId && (!slot.targetPool?.length || slot.targetId));
    if(!item)continue;
    const day=game().schedule.activities.findIndex((_,i)=>canScheduleActivity(game().schedule,item,i,game().scout));
    if(day>=0)store().scheduleActivity(item,day);
  }
}

describe.runIf(Boolean(evidence&&cache&&source&&sourceChoice&&staffing))("seasonal placement agreement economics",()=>{
  it("follows the signed player and reconciles owner cash without opening the portfolio",async()=>{
    const start=await authoredCareer();
    const agreement=start.finances!.agencyPlacementAgreements!.find(a=>a.choice===sourceChoice&&a.pathway===(source==="senior"?"firstTeam":"academy"))!;
    expect(agreement).toBeDefined();
    useGameStore.setState({gameState:start,activeSession:null,weekSimulation:null,currentScreen:"calendar"});
    const initialBalance=start.finances!.balance, treasury=start.clubs[agreement.clubId].budget;
    const startHistory=history(start.finances!,agreement.id);
    const trace:Transaction[]=[];
    let lastTx=start.finances!.transactions;
    if(staffing==="staffed"){
      const role = (start.finances!.independentTier ?? 1) >= 3 ? "scout" : "mentee";
      if (role === "scout" && start.finances!.office.tier === "home") store().upgradeAgencyOffice("coworking");
      const candidate = getAgencyRecruitmentCandidates(game(), role)[0];
      expect(candidate, "an eligible field applicant in the current career").toBeDefined();
      store().hireAgencyEmployee(role, candidate.id);
      const employee=game().finances!.employees.find(e=>e.recruitment?.candidateId === candidate.id);
      expect(employee,"staff policy must actually hire the selected fieldworker").toBeDefined();
      store().assignAgencyEmployee(employee!.id,{type:"scoutRegion",targetRegion:"england",assignedWeek:start.currentWeek,assignedSeason:start.currentSeason});
    }
    // Exercise a real optional investment only from the agency's available cash.
    if(staffing==="staffed")store().upgradeOfficeEquipmentAction("upgraded");
    const initialInvestment=addedTransactions(lastTx,game().finances!.transactions);
    trace.push(...initialInvestment);lastTx=game().finances!.transactions;
    const seasons=Number(process.env.AGREEMENT_SEASONS??3);
    const settlementSamples:Array<{season:number,ms:number,seasonClose:boolean}>=[];
    const settle=placementMilestones.settleAgencyPlacementWeek;
    const settlementSpy=vi.spyOn(placementMilestones,"settleAgencyPlacementWeek").mockImplementation((before,after,tick)=>{
      const start=performance.now();
      const result=settle(before,after,tick);
      settlementSamples.push({season:before.currentSeason,ms:performance.now()-start,seasonClose:tick.endOfSeasonTriggered});
      return result;
    });
    const endingSeason=start.currentSeason+seasons;
    const weeks:Array<Record<string,unknown>>=[];
    let priorReceived=startHistory.received, withoutPlacementCash=0, longestFallow=0;
    while(game().currentSeason < endingSeason && game().finances?.agencySolvency?.status!=="bankrupt"){
      expect(weeks.length).toBeLessThan(seasons*55);
      const before=game(), openingBalance=before.finances!.balance;
      planOrdinaryWork(weeks.length+1);
      store().requestWeekAdvance();expect(store().weekSimulation).toBeTruthy();
      await store().fastForwardWeek();
      const next=game(),f=next.finances!;
      expect([next.currentSeason,next.currentWeek]).not.toEqual([before.currentSeason,before.currentWeek]);
      const newTx=addedTransactions(lastTx,f.transactions), account=financeSummary(newTx);
      lastTx=f.transactions;trace.push(...newTx);
      const result=history(f,agreement.id),receivedThisWeek=result.received-priorReceived;
      expect(receivedThisWeek).toBeGreaterThanOrEqual(0);priorReceived=result.received;
      withoutPlacementCash=receivedThisWeek?0:withoutPlacementCash+1;longestFallow=Math.max(longestFallow,withoutPlacementCash);
      weeks.push({season:before.currentSeason,week:before.currentWeek,openingBalance,endingBalance:f.balance,clubCash:next.clubs[agreement.clubId].budget,
        agreementLedgerBytes:Buffer.byteLength(JSON.stringify(f.agencyPlacementAgreements)),retainedMovements:next.playerMovementHistory.length,
        newAgreementCash:receivedThisWeek,earned:result.earned,paid:result.received,employees:f.employees.length,
        budgetReconciliationDifference:f.balance-openingBalance-account.allNet,...account});
    }
    settlementSpy.mockRestore();
    const end=game(),f=end.finances!,final=history(f,agreement.id);
    const financial=financeSummary(trace);
    const yearly=Array.from({length:seasons},(_,i)=>start.currentSeason+i).map(season=>{
      const group=weeks.filter(w=>w.season===season);
      if(!group.length)return {season,weeks:0};
      const sum=(key:string)=>group.reduce((total,p)=>total+Number(p[key]),0);
      const measured=settlementSamples.filter(sample=>sample.season===season);
      const ordinary=measured.filter(sample=>!sample.seasonClose).map(sample=>sample.ms).sort((a,b)=>a-b);
      return {season,weeks:group.length,firstCash:group[0].openingBalance,endCash:group.at(-1)!.endingBalance,payroll:sum("payroll"),
        settlementCalls:measured.length,ordinarySettlementP95Ms:ordinary[Math.max(0,Math.ceil(ordinary.length*.95)-1)]??null,
        closingSettlementMs:measured.find(sample=>sample.seasonClose)?.ms??null,agreementLedgerBytes:group.at(-1)!.agreementLedgerBytes,
        clientInvestment:sum("reinvestment"),totalOperatingCost:sum("chargedOperating"),agreementReceipts:sum("newAgreementCash"),noPlacementCash:group.filter(w=>!w.newAgreementCash).length};
    });
    const result={sourceChoice,staffing,source,initialBalance,initialTreasury:treasury,startHistory,
      method:"Real signed browser career, fixed signing cohort, same weekly instructions. No client or Portfolio screen opened during the simulated seasons.",seasons,initialInvestment,
      endBalance:f.balance,solvency:f.agencySolvency,office:f.office.tier,employees:f.employees.length,longestFallow,final,financial,yearly,weeks,
      lifetimeReconciliationDifference:f.balance-initialBalance-financial.allNet};
    await mkdir(evidence!,{recursive:true});
    await writeFile(resolve(evidence!,[source,sourceChoice,staffing].join("-")+".json"),JSON.stringify(result,null,2));
    expect(final.received).toBeLessThanOrEqual(final.earned);
    expect(result.lifetimeReconciliationDifference).toBe(0);
    expect(weeks.every(week => week.budgetReconciliationDifference === 0)).toBe(true);
    if(f.agencySolvency?.status!=="bankrupt")expect(weeks.length).toBeGreaterThan((seasons-1)*20);
    expect(weeks.some(w=>w.newAgreementCash===0)).toBe(true);
    if(staffing==="staffed")expect(financial.payroll).toBeGreaterThan(0);
  });
});
