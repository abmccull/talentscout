import "fake-indexeddb/auto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { getScheduledActivityInstances } from "@/engine/core/calendar";
import type { Activity, GameState } from "@/engine/core/types";
import { clientFieldworkOffers, fieldworkProspects } from "@/engine/finance/clientFieldwork";
import { getCommissionDisclosureRisk } from "@/engine/youth/caseWork";
import { useGameStore } from "@/stores/gameStore";
import {
  chooseAutonomousPlacementDestination, createAutonomousCareerTelemetry, driveAutonomousYouthCareerWeek,
} from "./autonomousYouthCareerDriver";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }), isSupabaseCloudSaveActive: async () => false,
}));

const output = process.env.AGENCY_WEEK_OUTPUT;
const seeds = [
  "quality-balance-smoke-discovery-v1-01", "agency-questions-england-02", "agency-questions-england-03",
  "agency-questions-england-04", "agency-questions-england-05",
];
const game = () => useGameStore.getState().gameState!;
const store = () => useGameStore.getState();
const date = (s: GameState) => ({ season:s.currentSeason, week:s.currentWeek });
const unique = (values: string[]) => [...new Set(values)];

function finances(s: GameState) {
  const f = s.finances!;
  return { ...date(s), balance:f.balance, transactionCount:f.transactions.length,
    scoutCareer:s.scout.careerPath ?? "undecided", financeCareer:f.careerPath, independentTier:s.scout.independentTier ?? null,
    office:f.office.tier, payroll:f.employees.reduce((sum,e) => sum+e.salary,0), staff:f.employees.length,
    retainerContracts:f.retainerContracts.map(c=>({id:c.id,club:c.clubId,monthlyFee:c.monthlyFee,status:c.status,
      quota:c.requiredReportsPerMonth})), observations:Object.keys(s.observations).length,
    authoredReports:Object.keys(s.reports).length, registrations:s.alumniRecords.length };
}

function sampleWeek(state: GameState) {
  const available = store().getAvailableCalendarActivities();
  const pool = (type: Activity["type"]) => unique(available.filter(a=>a.type===type)
    .flatMap(a=>a.targetPool?.map(target=>target.id) ?? (a.targetId ? [a.targetId] : [])));
  const follows = new Set(pool("followUpSession"));
  const placements = pool("writePlacementReport").filter(id=>Boolean(chooseAutonomousPlacementDestination(state,id)));
  const offers = clientFieldworkOffers(state).map(offer => {
    const prospects=fieldworkProspects(state,offer).map(p=>p.id);
    const eligible=prospects.filter(id=>!getCommissionDisclosureRisk(state,id,offer.clubId));
    return {id:offer.id, club:offer.clubId, kind:offer.kind, fee:offer.fee, due:offer.due,
      rosterFit:prospects, eligible, bookableFollowUp:eligible.filter(id=>follows.has(id))};
  });
  const scheduled = getScheduledActivityInstances(state.schedule).map(({activity,slotIndexes})=>({
    type:activity.type, slots:slotIndexes, subject:activity.targetId, destination:activity.destinationClubId,
  }));
  const days = state.schedule.activities.filter(Boolean).length;
  return {...date(state), offers, placements, scheduled, occupiedDays:days, totalDays:state.schedule.activities.length,
    activeCommission:state.finances!.clientFieldwork?.find(j=>j.status==="active")?.id ?? null};
}

type MarketWeek = ReturnType<typeof sampleWeek>;

function summarize(rows: MarketWeek[]) {
  const offers = rows.flatMap(row=>row.offers);
  const dueNextWeek = (row: MarketWeek) => row.offers.filter(o => o.eligible.length
    && o.due.season===row.season && o.due.week===row.week+1);
  const coincidentDeadlines = rows.filter(row => {
    const due = row.offers.filter(o=>o.eligible.length).map(o=>[o.due.season,o.due.week].join("-"));
    return unique(due).length<due.length;
  });
  return {weeks:rows.length, distinctOffers:unique(offers.map(o=>o.id)).length, distinctClients:unique(offers.map(o=>o.club)).length,
    distinctEligibleOffers:unique(offers.filter(o=>o.eligible.length).map(o=>o.id)).length,
    distinctEligibleClients:unique(offers.filter(o=>o.eligible.length).map(o=>o.club)).length,
    weeksWithOpen:rows.filter(r=>r.offers.length).length,
    weeksWithEligible:rows.filter(r=>r.offers.some(o=>o.eligible.length)).length,
    weeksWithTwoEligible:rows.filter(r=>r.offers.filter(o=>o.eligible.length).length>1).length,
    weeksWithEligibleAndPlacement:rows.filter(r=>r.placements.length && r.offers.some(o=>o.eligible.length)).length,
    weeksWithEligibleFollowUpAndPlacement:rows.filter(r=>r.placements.length && r.offers.some(o=>o.bookableFollowUp.length)).length,
    occupiedOwnerDays:rows.reduce((sum,row)=>sum+row.occupiedDays,0),
    dueWithinSameWeek:rows.filter(r=>r.offers.some(o=>o.due.season===r.season && o.due.week===r.week)).length,
    weeksWithPlacementAndEligibleDueNextWeek:rows.filter(r=>r.placements.length && dueNextWeek(r).length).length,
    weeksWithSimultaneousEligibleOffersSharingDeadline:coincidentDeadlines.length };
}

async function runSeed(seed: string) {
  await store().startNewGame({scoutFirstName:"Casey",scoutLastName:"Vale",scoutAge:24,
    specialization:"youth",difficulty:"normal",worldSeed:seed,selectedCountries:["england"],
    startingCountry:"england",nationality:"English",openingMode:"desk",originId:"academy-apprentice",
    flawId:"fragile-network",doctrineIds:["evidence-first"],
    skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2}});
  const telemetry=createAutonomousCareerTelemetry("commercial");
  const opening=finances(game());
  const rows: MarketWeek[]=[];
  async function weeks(count: number) {
    for(let i=0;i<count;i++){
      await driveAutonomousYouthCareerWeek(telemetry,{afterSchedule:()=>{rows.push(sampleWeek(game()));}});
      const f=game().finances!;
      expect(f.balance).toBe(f.transactions.reduce((sum,t)=>sum+t.amount,0));
    }
  }
  await weeks(18);
  const warm=finances(game());
  const warmTransactions=structuredClone(game().finances!.transactions);
  const earned=game();
  useGameStore.setState({gameState:{...earned,scout:{...earned.scout,careerPath:"independent",independentTier:3}},
    activeSession:null,weekSimulation:null,currentScreen:"dashboard"});
  store().upgradeAgencyOffice("coworking");
  const setup=finances(game());
  await weeks(12);
  const end=finances(game());
  const movements=game().finances!.transactions;
  const retained = new Map<string,number>();
  const key=(t:typeof movements[number])=>JSON.stringify(t);
  for(const t of warmTransactions)retained.set(key(t),(retained.get(key(t))??0)+1);
  const officeMovements=movements.filter(t=>{
    const n=retained.get(key(t))??0;
    if (n===0) return true;
    retained.set(key(t),n-1);return false;
  });
  expect(officeMovements.reduce((sum,t)=>sum+t.amount,0)).toBe(end.balance-warm.balance);
  return {seed,opening,warm,setup,end,warmDemand:summarize(rows.slice(0,18)),officeDemand:summarize(rows.slice(18)),
    rows,warmTransactions,officeMovements};
}

describe.runIf(Boolean(output) && process.env.AGENCY_WEEK_CASE==="demand")("organic supply of dated client work",()=>{
  it("measures ordinary English demand before and after office eligibility on five fixed seeds",async()=>{
    const runs=[];
    for (const seed of seeds) {
      const run=await runSeed(seed);
      runs.push(run);
      if(output){
        await mkdir(output,{recursive:true});
        await writeFile(resolve(output,"demand-"+seed+".json"),JSON.stringify(run,null,2)+"\n");
      }
      expect(run.rows).toHaveLength(30);
      expect(run.officeDemand.weeks).toBe(12);
    }
    if(output) await writeFile(resolve(output,"demand.json"),JSON.stringify({
      seeds, protocol:"Commercial calendar choices only. The scout inspects eligible commission offers and leaves them open. After eighteen naturally earned weeks, independent tier-three office eligibility is supplied and the ordinary coworking action spends earned cash. Scheduled days include rest. Payroll and overhead use actual labeled ledger movements, including legacy category-absent entries. Overlapping due dates require simultaneous eligible offers in the same weekly planner snapshot.",
      summary:runs.map(({seed,opening,warm,setup,end,warmDemand,officeDemand,officeMovements})=>({
        seed,opening,warm,setup,end,warmDemand,officeDemand,
        officeIncome:officeMovements.filter(t=>t.amount>0).reduce((sum,t)=>sum+t.amount,0),
        officeSpend:officeMovements.filter(t=>t.amount<0).reduce((sum,t)=>sum+t.amount,0),
        monthlyOverhead:officeMovements.filter(t=>t.referenceId?.endsWith(":operating-expenses")).reduce((sum,t)=>sum+t.amount,0),
        payroll:officeMovements.filter(t=>t.referenceId?.includes(":employee:")).reduce((sum,t)=>sum+t.amount,0),
        directOperatingPolicyCost:officeMovements.filter(t=>t.referenceId?.startsWith("agency-policy:") && t.amount<0).reduce((sum,t)=>sum+t.amount,0),
        commissionFees:officeMovements.filter(t=>t.referenceId?.startsWith("fieldwork:")).reduce((sum,t)=>sum+t.amount,0),
        retainerCash:officeMovements.filter(t=>t.referenceId?.startsWith("retainer-close:")).reduce((sum,t)=>sum+t.amount,0),
      })),
    },null,2)+"\n");
  },900_000);
});

