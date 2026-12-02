import "fake-indexeddb/auto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { getScheduledActivityInstances, canScheduleActivity } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import { isFinancialPeriodClose } from "@/engine/core/annualization";
import { ATTRIBUTE_DOMAINS, type Activity, type ClientFieldwork, type GameState } from "@/engine/core/types";
import { calculateMonthlyExpenses, sumOperatingExpenses } from "@/engine/finance/expenses";
import { clientFieldworkOffers, fieldworkProspects, fieldworkReports } from "@/engine/finance/clientFieldwork";
import * as fieldwork from "@/engine/finance/clientFieldwork";
import { eligibleRetainerReports } from "@/engine/finance/authoredRetainerDelivery";
import { useGameStore } from "@/stores/gameStore";
import {
  authorAutonomousReportForPlayer, chooseAutonomousPlacementDestination,
  createAutonomousCareerTelemetry, driveAutonomousYouthCareerWeek,
} from "./autonomousYouthCareerDriver";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

const store = () => useGameStore.getState();
const state = () => store().gameState!;
const finance = () => state().finances!;
const active = () => finance().clientFieldwork?.find(job => job.status === "active");
const output = process.env.AGENCY_WEEK_OUTPUT;
const scenario = process.env.AGENCY_WEEK_CASE ?? "";
const control = process.env.AGENCY_WEEK_CONTROL === "true";
const seeds = [
  "quality-balance-smoke-discovery-v1-01", "agency-questions-england-02", "agency-questions-england-03",
  "agency-questions-england-04", "agency-questions-england-05",
];
type Approach = "client" | "placement" | "delegated";
type Transaction = NonNullable<GameState["finances"]>["transactions"][number];
type Outcome = "invite" | "watchAgain" | "pass" | "insufficient";
type DatedJob = ClientFieldwork;
type Choice = {job:string; client:string; player:string; ownOtherTarget:string; day:number; source:string; ground:string};
const telemetry = () => createAutonomousCareerTelemetry("commercial");

function book(activity?: Activity, fixedDay?: number) {
  if (!activity) return false;
  const g = state();
  const possible = (day: number) => canScheduleActivity(g.schedule, activity, day, g.scout);
  const day = fixedDay ?? g.schedule.activities.findIndex((_, index) => possible(index));
  if (day < 0 || !possible(day)) return false;
  store().scheduleActivity(activity, day);
  return state().schedule.activities[day]?.type === activity.type;
}

function targetOption(activities: Activity[], type: Activity["type"], except?: string, preferred?: string) {
  const option = activities.find(activity => activity.type === type && !activity.hiddenLeagueId);
  if (!option) return;
  const targets = option.targetPool?.filter(person => person.id !== except) ?? [];
  const target = targets.find(person => person.id === preferred) ?? targets[0];
  return target ? {...option, targetId:target.id, targetPool:undefined} : undefined;
}

function placementWork(activities:Activity[]) {
  const card = activities.find(activity => activity.type === "writePlacementReport" && !activity.hiddenLeagueId);
  for (const target of card?.targetPool ?? []) {
    const player = state().unsignedYouth[target.id]?.player.id ?? target.id;
    const destinationClubId = chooseAutonomousPlacementDestination(state(),player);
    if (card && destinationClubId) return {...card,targetId:target.id,targetPool:undefined,destinationClubId};
  }
}

function acceptWork() {
  if (active()) return;
  const g = state();
  const observed = new Set(Object.values(g.observations).filter(o=>o.scoutId===g.scout.id).map(o=>o.playerId));
  const comparedClients = new Set((g.finances?.clientFieldwork??[]).filter(j=>j.comparisonPlayerId).map(j=>j.clubId));
  const offers = clientFieldworkOffers(g);
  // Compare already watched alternatives once for a client with an open vacancy.
  const comparison = offers.find(offer=>offer.question?.scope==="comparison" && !comparedClients.has(offer.clubId)
    && fieldworkProspects(g,offer).filter(person=>observed.has(person.id)).length>=2);
  const ordered = comparison && offers[0]?.kind==="brief" ? [comparison,...offers.filter(o=>o!==comparison)] : offers;
  for (const offer of ordered) {
    const people = fieldworkProspects(g,offer).sort((a,b)=>Number(observed.has(b.id))-Number(observed.has(a.id)));
    const isComparison = "question" in offer && (offer.question as {scope:string})?.scope === "comparison";
    if (!people.length || (isComparison && people.length < 2)) continue;
    for (const person of people.slice(0,3)) {
      const comparator = isComparison ? people.find(p => p.id !== person.id)?.id : undefined;
      store().acceptClientFieldwork(offer.id,person.id,comparator);
      if (active()) return;
    }
  }
}

// Grade visible readings collected by this agency. The policy has no access to hidden ability.
function suggestedAdvice(g:GameState, job: DatedJob) {
  const evidence = fieldwork.clientAdviceEvidence(g,job);
  const named = [job.playerId, ...(job.comparisonPlayerId ? [job.comparisonPlayerId] : [])];
  const rows = named.map(id => {
    const previouslyCited = new Set((g.finances!.clientFieldwork ?? []).flatMap(other =>
      (other.advice?.citations??[]).filter(c=>c.playerId===id).map(c=>c.sourceId)));
    const requested = new Set<string>((job.question as {roleAttributes?:string[]}|undefined)?.roleAttributes ?? []);
    const relevant = (source:{id:string})=>g.observations[source.id]?.attributeReadings.some(r=>requested.has(r.attribute))
      || g.observations[source.id]?.flaggedMoments.some(m=>requested.has(m.attribute));
    const rank = (source:{id:string;sourceId:string}) =>
      Number(!previouslyCited.has(source.sourceId))*4 + Number(Boolean(relevant(source)))*2 + Number(source.sourceId===job.visit?.sourceId);
    const sources = evidence.filter(e=>e.playerId===id).reverse().sort((a,b)=>rank(b)-rank(a))
      .filter((item,i,all)=>all.findIndex(e=>e.sourceId===item.sourceId)===i).slice(0,2);
    const values = sources.flatMap(s => {
      const readings = g.observations[s.id]?.attributeReadings.filter(r=>r.confidence>=0.25 && ATTRIBUTE_DOMAINS[r.attribute] !== "hidden") ?? [];
      const reading = readings.find(r=>requested.has(r.attribute)) ?? readings[0];
      const staffRead = s.id.startsWith("staff:") ? /(?:around |at )(\d+)\/20/.exec(job.staffNote?.readings[0] ?? "") : undefined;
      return reading ? [reading.perceivedValue] : staffRead ? [Number(staffRead[1])] : [];
    });
    return {id, sources, mean:values.length ? values.reduce((s,n)=>s+n,0)/values.length : undefined};
  });
  const preferred = [...rows].sort((a,b)=>(b.mean??0)-(a.mean??0))[0];
  const strong = preferred.mean !== undefined && preferred.mean >= 11;
  const limited = preferred.mean !== undefined && preferred.mean <= 8;
  return {playerId:limited ? job.playerId : preferred.id, observationIds:rows.flatMap(r=>r.sources.map(s=>s.id)),
    decision:(strong?"invite":limited?"pass":"watchAgain") as Outcome};
}

function advise(job: DatedJob, forbidInsufficient: boolean) {
  const input = suggestedAdvice(state(),job);
  if (!input.observationIds.length || fieldwork.clientAdviceRestriction(state(),job.id,input)) {
    if (forbidInsufficient) return;
    input.decision = "insufficient";
    input.observationIds = [];
  }
  const before = finance().balance;
  store().deliverClientAdvice(job.id,{...input,decision:"invite",observationIds:[]});
  expect(finance().balance).toBe(before);
  expect(active()?.id).toBe(job.id);
  const retainer = input.decision === "insufficient" ? undefined : fieldwork.qualifyingAdviceRetainers(state(),job.id,input)[0];
  store().deliverClientAdvice(job.id,{...input,retainerContractId:retainer?.id});
  const completed = finance().clientFieldwork?.find(j=>j.id===job.id) as DatedJob | undefined;
  if (!completed?.advice) return;
  expect(completed.advice.feePaid).toBe(input.decision === "insufficient" ? 0 : job.fee);
  const paid = finance().balance;
  store().deliverClientAdvice(job.id,input);
  expect(finance().balance).toBe(paid);
}

function servicePortfolio(policy: Approach, driver: ReturnType<typeof telemetry>) {
  if (policy === "placement") return;
  const job = active() as DatedJob | undefined;
  if (job) {
    if (!control && job.question) {
      if (!job.visit || job.visit.status === "attended" || job.visit.status === "missed") {
        const atDeadline = state().currentSeason === job.due.season && state().currentWeek >= job.due.week;
        const missedPromise=job.question.evidenceRule==="commissionVisit" && job.visit?.status==="missed";
        advise(job,!atDeadline && !missedPromise);
      }
    } else {
      authorAutonomousReportForPlayer(job.playerId,driver);
      const report = fieldworkReports(state(),job)[0];
      if (report) store().deliverClientFieldwork(report.id);
    }
  }
  for (const contract of finance().retainerContracts.filter(c=>c.status==="active")) {
    const report = eligibleRetainerReports(state(),contract.id)[0];
    if (report) store().deliverRetainerReport(contract.id,report.id);
  }
}

async function advance() {
  const g = state();
  store().startWeekSimulation();
  let sim = store().weekSimulation;
  expect(sim).toBeTruthy();
  while (sim && sim.currentDay < sim.dayResults.length) {
    await store().advanceDay();
    sim = store().weekSimulation;
  }
  expect([state().currentWeek,state().currentSeason]).not.toEqual([g.currentWeek,g.currentSeason]);
}

function calendarCards() {
  return store().getAvailableCalendarActivities().filter(activity => !activity.hiddenLeagueId);
}

function recordSchedule() {
  return getScheduledActivityInstances(state().schedule).map(({dayIndex,activity}) => ({
    day:dayIndex,days:activity.slots,type:activity.type,target:activity.targetId,source:activity.instanceId,commissionVisit:activity.commissionVisitId,
    destination:activity.destinationClubId,
  }));
}

function difference(current:Transaction[],prior:Transaction[]) {
  const before = new Map<string,number>();
  for (const t of prior) {
    const key=JSON.stringify(t);
    before.set(key,(before.get(key)??0)+1);
  }
  return current.filter(t => {
    const key=JSON.stringify(t), count=before.get(key)??0;
    if (!count) return true;
    before.set(key,count-1);
    return false;
  });
}

function accounts(transactions:Transaction[]) {
  let fees=0, retainers=0, consulting=0, placements=0, payroll=0, operating=0, policyCosts=0, other=0;
  for(const tx of transactions) {
    const ref = tx.referenceId ?? "";
    if (ref.startsWith("fieldwork:")) fees+=tx.amount;
    else if(ref.startsWith("retainer-close:")) retainers+=tx.amount;
    else if(tx.category==="clientRevenue" && /consult/i.test(ref+" "+tx.description)) consulting+=tx.amount;
    else if(ref.startsWith("youth-placement:") || ref.startsWith("agency-payment:")) placements+=tx.amount;
    else if(ref.includes(":employee:")) payroll-=tx.amount;
    else if(ref.startsWith("agency-policy:")) { operating-=tx.amount; policyCosts-=tx.amount; }
    else if(ref.includes(":operating-expenses") || tx.category==="operatingCost") operating-=tx.amount;
    else other+=tx.amount;
  }
  const allOutgoings=transactions.reduce((n,t)=>n-Math.min(t.amount,0),0);
  const grossCredits=transactions.reduce((sum,tx)=>sum + Math.max(tx.amount,0),0);
  const agreementCredits=transactions.filter(tx=>tx.referenceId?.startsWith("agency-payment:")).reduce((sum,tx)=>sum+tx.amount,0);
  return {fees,retainers,consulting,placements,agreementCredits,grossCredits,payroll,operating,policyCosts,allOutgoings,other,
    clientMargin:fees+retainers+consulting-payroll-operating,clientMarginAfterAllOutgoings:fees+retainers+consulting-allOutgoings};
}

function verifyPlacementPayments(before:GameState,after:GameState,transactions:Transaction[]) {
  const oldAgreements=before.finances?.agencyPlacementAgreements ?? [];
  const oldIds=new Set(oldAgreements.map(agreement=>agreement.id));
  const oldReceipts=new Set(oldAgreements.flatMap(agreement=>agreement.clauses.flatMap(clause=>
    (clause.payments ?? []).map(payment=>payment.referenceId))));
  const agreements=after.finances?.agencyPlacementAgreements ?? [];
  const movements=new Map(after.playerMovementHistory.map(movement=>[movement.id,movement]));
  const receipts=agreements.flatMap(agreement=>agreement.clauses.flatMap(clause=>
    (clause.payments ?? []).filter(payment=>!oldReceipts.has(payment.referenceId)).map(payment=>{
      expect(movements.get(agreement.movementId)).toMatchObject({playerId:agreement.playerId,toClubId:agreement.clubId});
      return {agreementId:agreement.id,player:agreement.playerId,payer:agreement.clubId,movement:agreement.movementId,
        clause:clause.kind,referenceId:payment.referenceId,amount:payment.amount,...payment.date};
    })));
  const entries=transactions.filter(tx=>tx.referenceId?.startsWith("agency-payment:"));
  expect(receipts).toHaveLength(entries.length);
  expect(new Set(receipts.map(receipt=>receipt.referenceId)).size).toBe(receipts.length);
  for(const receipt of receipts) {
    expect(entries.find(tx=>tx.referenceId===receipt.referenceId)).toMatchObject({
      amount:receipt.amount,counterpartyId:receipt.payer,season:receipt.season,week:receipt.week,
    });
  }
  const signed=agreements.filter(agreement=>!oldIds.has(agreement.id)).map(agreement=>({
    id:agreement.id,player:agreement.playerId,club:agreement.clubId,movement:agreement.movementId,choice:agreement.choice,
    source:agreement.sourceId,date:agreement.signed,clauses:agreement.clauses.map(clause=>({kind:clause.kind,amount:clause.amount,
      rate:clause.rate,cap:clause.cap,threshold:clause.threshold,windowSeasons:clause.windowSeasons})),
  }));
  return {signed,receipts};
}

function resetTo(g:GameState) {
  useGameStore.setState({gameState:structuredClone(g),activeSession:null,weekSimulation:null,currentScreen:"dashboard"});
}

async function established(seed:string) {
  await store().startNewGame({scoutFirstName:"Casey",scoutLastName:"Vale",scoutAge:24,specialization:"youth",difficulty:"normal",
    worldSeed:seed,selectedCountries:["england"],startingCountry:"england",nationality:"English",openingMode:"desk",originId:"academy-apprentice",
    flawId:"fragile-network",doctrineIds:["evidence-first"],skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2}});
  const driver=telemetry();
  for(let i=0;i<18;i++){
    if(i<12) await driveAutonomousYouthCareerWeek(driver);
    else await driveAutonomousYouthCareerWeek(driver,{planWeek:()=>{
      const options=calendarCards();
      book(options.find(a=>a.type==="schoolMatch"));
      book(targetOption(options,"followUpSession"));
      book(options.find(a=>a.type==="rest"));
    }});
  }
  const earned = state();
  const eligibility = {...earned,scout:{...earned.scout,careerPath:"independent" as const,independentTier:3 as const},
    finances:{...earned.finances!,careerPath:"independent" as const}};
  resetTo(eligibility);
  store().upgradeAgencyOffice("coworking");
  expect(finance().office.tier).toBe("coworking");
  return {earnedTier:earned.scout.independentTier??null,earnedCash:earned.finances!.balance,office:state()};
}

function prepareWeek(policy:Approach, forceVisit?:boolean) {
  const g = state(), current = active() as DatedJob | undefined;
  const visit = current?.visit;
  const options = calendarCards();
  let choice: Choice | undefined;
  const appointment = visit?.week === g.currentWeek && visit.season === g.currentSeason && current ? current : undefined;
  if (current && policy === "delegated" && !current.employeeId) {
    const employee = finance().employees.find(e=>!e.onLeave && (!e.currentAssignment || e.currentAssignment.type==="idle"));
    if(employee) store().delegateClientFieldwork(employee.id);
  }
  if (appointment && visit) {
    const other = targetOption(options,"followUpSession",appointment.playerId);
    if(other && canScheduleActivity(state().schedule,other,visit.day,state().scout)){
      choice={job:appointment.id,client:appointment.clubId,player:appointment.playerId,
        ownOtherTarget:other.targetId!,day:visit.day,source:visit.sourceId,ground:visit.ground.groundName};
    }
    if(forceVisit ?? (policy==="client" || (policy==="delegated" && !active()?.employeeId))) store().bookPersonalClientVisit();
    else if(other) book(other,visit.day);
  }
  if(policy!=="client") book(placementWork(options));
  const actors=current?.comparisonPlayerId ? [current.playerId,current.comparisonPlayerId] : current ? [current.playerId] : [];
  const supplied=current?.question ? fieldwork.clientAdviceEvidence(g,current) : [];
  const needsSource=actors.find(id=>id!==appointment?.playerId && !supplied.some(entry=>entry.playerId===id));
  const follow = targetOption(options,"followUpSession",undefined,policy!=="placement" ? needsSource??current?.playerId : undefined);
  if(!appointment || (policy!=="placement" && needsSource && follow?.targetId===needsSource)) book(follow);
  book(options.find(a=>a.type==="schoolMatch"));
  const report = targetOption(options,"writeReport",undefined,current?.playerId);
  book(report);
  book(options.find(a=>a.type==="rest"));
  return choice;
}

function acceptedContracts() {
  const f = finance();
  for(const offer of [...f.pendingRetainerOffers]) store().acceptRetainerContract(offer);
}

function readJobs() {
  return (finance().clientFieldwork??[]).map(job=>{
    const j = job as DatedJob;
    return {id:j.id,parentId:j.parentId,club:j.clubId,player:j.playerId,secondPlayer:j.comparisonPlayerId,
      scope:j.question?.scope,question:j.question?.kind,rule:j.question?.evidenceRule,opened:j.opened,due:j.due,status:j.status,
      visit:j.visit,employee:j.employeeId,staff:j.staffNote?.employeeName,advice:j.advice,fee:j.fee,response:j.clientResponse};
  });
}

type WeekCosts = { transactions:Transaction[]; registered:string[]; pitches:unknown[]; ownerDays:number; openingCash:number; closingCash:number };
function accumulated(rows:WeekCosts[]) {
  return {...accounts(rows.flatMap(x=>x.transactions)),registered:rows.flatMap(x=>x.registered).length,
    pitches:rows.flatMap(x=>x.pitches).length,ownerDays:rows.reduce((n,x)=>n+x.ownerDays,0),
    openingCash:rows[0].openingCash,closingCash:rows[rows.length-1].closingCash};
}

async function policyWindow(office:GameState,policy:Approach,onConflict?:(g:GameState,c:Choice)=>void) {
  resetTo(office);
  if(policy==="delegated"){
    store().hireAgencyEmployee("scout");
    expect(finance().employees.some(e=>e.role==="scout")).toBe(true);
  }
  const driver=telemetry(), baseline=state(), rows=[];
  for(let w=0;w<12;w++){
    const g=state(), f=g.finances!;
    const offers=clientFieldworkOffers(g).map(o=>({id:o.id,club:o.clubId,fee:o.fee,due:o.due,candidates:fieldworkProspects(g,o).length}));
    if(policy!=="placement") acceptedContracts();
    // A placement-first owner can take an instruction and pass up its visit when football clashes.
    if(policy!=="placement" || !(finance().clientFieldwork??[]).some(j=>j.opened.week>=baseline.currentWeek)) acceptWork();
    const preSchedule = state();
    const choice=prepareWeek(policy);
    if(choice) onConflict?.(preSchedule,choice);
    const schedule=recordSchedule();
    await advance();
    const wanted=new Set(finance().retainerContracts.filter(c=>c.status==="active").flatMap(c=>c.brief?.targetPositions??[]));
    const known=new Map(Object.values(state().unsignedYouth).map(y=>[y.player.id,y.player]));
    const observed=Object.values(state().observations).filter(o=>o.scoutId===state().scout.id);
    const eligible=policy==="placement" ? observed : observed.filter(o=>wanted.has((state().players[o.playerId]??known.get(o.playerId))?.position!));
    for(const obs of eligible) if(authorAutonomousReportForPlayer(obs.playerId,driver))break;
    servicePortfolio(policy,driver);
    const t=difference(finance().transactions,f.transactions);
    const salary=accounts(t);
    expect(t.reduce((n,x)=>n+x.amount,0)).toBe(finance().balance-f.balance);
    const refs=finance().transactions.flatMap(x=>x.referenceId?[x.referenceId]:[]);
    expect(new Set(refs).size).toBe(refs.length);
    const newEvidence=Object.values(state().observations).filter(o=>!g.observations[o.id]).map(o=>({id:o.id,subject:o.playerId,scout:o.scoutId,source:o.watchSourceId}));
    rows.push({week:g.currentWeek,season:g.currentSeason,openingCash:f.balance,closingCash:finance().balance,offers,choice,schedule,
      ownerDays:schedule.filter(s=>s.type!=="rest").reduce((n,x)=>n+x.days,0),newEvidence,jobs:readJobs(),accounts:salary,transactions:t,
      agreements:verifyPlacementPayments(g,state(),t),
      registered:state().alumniRecords.filter(x=>!g.alumniRecords.some(a=>a.playerId===x.playerId)).map(p=>p.playerId),
      pitches:Object.values(state().placementReports).filter(x=>!g.placementReports[x.id]).map(p=>({id:p.id,player:p.unsignedYouthId,club:p.targetClubId}))});
  }
  return {policy,firstEight:accumulated(rows.slice(0,8)),total:accumulated(rows),rows};
}

async function payrollFork(beforeHire:GameState,choice:Choice){
  resetTo(beforeHire);
  store().hireAgencyEmployee("administrator");
  expect(finance().employees.some(e=>e.role==="administrator")).toBe(true);
  const snapshot=state();
  const f=snapshot.finances!, costs=sumOperatingExpenses(calculateMonthlyExpenses(snapshot.scout,f));
  const arms=[];
  const job=f.clientFieldwork!.find(j=>j.id===choice.job)!;
  const initialRestriction=fieldwork.clientAdviceRestriction(snapshot,job.id,suggestedAdvice(snapshot,job));
  const clientBefore=f.clientRelationships.find(r=>r.clubId===job.clubId);
  const unsupported = {playerId:job.playerId,decision:"invite" as const,observationIds:["absent-observation"]};
  const invalidReason=fieldwork.clientAdviceRestriction(state(),job.id,unsupported);
  expect(invalidReason).toBeTruthy();
  store().deliverClientAdvice(job.id,unsupported);
  expect(finance().balance).toBe(f.balance);
  expect(active()?.id).toBe(job.id);
  store().deliverClientAdvice(job.id,{playerId:job.playerId,decision:"insufficient",observationIds:[]});
  const returned=readJobs().find(j=>j.id===job.id)!;
  expect(returned.advice?.feePaid).toBe(0);
  expect(returned.advice?.nextStep).toBe("closedWithoutOpinion");
  expect(finance().clientRelationships.find(r=>r.clubId===job.clubId)).toEqual(clientBefore);
  expect(clientFieldworkOffers(state()).some(o=>o.parentId===job.id)).toBe(false);
  const unpaid={invalidReason,fee:finance().balance-f.balance,client:job.clubId,returned:returned.advice};
  // Experimental opening balance is the only financial change; an explicit ledger entry preserves reconciliation.
  for(const runway of ["tight","comfortable"] as const) for(const attend of [true,false]){
    const opening=runway==="tight"?Math.max(0,costs-100):costs*4;
    const differenceFromEarned=opening-f.balance;
    const initial={...snapshot,finances:{...f,balance:opening,transactions:[...f.transactions,
      {week:snapshot.currentWeek,season:snapshot.currentSeason,amount:differenceFromEarned,description:"QA matched opening cash reserve",
        referenceId:"qa:opening-runway"}]}};
    resetTo(initial);
    const driver=telemetry(),rows=[];
    const length=getSeasonLength(snapshot.fixtures,snapshot.currentSeason);
    for(let i=0;i<4;i++){
      const g=state(),prev=finance().transactions;
      if(i===0) {
        expect(prepareWeek("client",attend)).toEqual(choice);
      } else {
        // Hold the two follow-on calendars identical through the next wage close.
        book(calendarCards().find(a=>a.type==="rest"));
      }
      const schedule=recordSchedule();
      if(i===0) {
        const sameDay=schedule.find(slot=>slot.day===choice.day);
        if(attend)expect(sameDay?.commissionVisit).toBe(choice.job);
        else expect(sameDay?.target).toBe(choice.ownOtherTarget);
      }
      await advance();
      const cashBeforeSigning=finance().balance;
      servicePortfolio("client",driver);
      const ledger=difference(finance().transactions,prev);
      rows.push({week:g.currentWeek,schedule,cashAfterWeeklySettlementBeforeSigning:cashBeforeSigning,closing:finance().balance,
        ledger,job:readJobs().find(j=>j.id===choice.job),
        evidence:Object.values(state().observations).filter(o=>!g.observations[o.id]).map(o=>({player:o.playerId,source:o.watchSourceId}))});
      if(isFinancialPeriodClose(g.currentWeek,length))break;
    }
    expect(rows.some(r=>r.ledger.some(t=>t.referenceId?.includes(":employee:") && t.amount<0))).toBe(true);
    arms.push({runway,ownerDecision:attend?"client appointment":"other prospect",opening,actualClosing:finance().balance,rows});
  }
  return {choice,date:{week:snapshot.currentWeek,season:snapshot.currentSeason},question:job.question?.kind,rule:job.question?.evidenceRule,
    initialRestriction,unpaid,officeMonthlyCosts:costs,employeeWage:f.employees.find(e=>e.role==="administrator")?.salary,arms};
}

it.runIf(Boolean(output) && scenario.startsWith("questions-"))("prices actual client, player and staffed work over twelve career weeks",async()=>{
  const seed=seeds[Number(scenario.slice(-2))-1];
  const {office,earnedTier,earnedCash}=await established(seed);
  let fork:{state:GameState;choice:Choice;priority:number}|undefined;
  const capture=(g:GameState,choice:Choice)=>{
    const length=getSeasonLength(g.fixtures,g.currentSeason);
    const job=g.finances!.clientFieldwork!.find(j=>j.id===choice.job)!;
    const requiresFresh=Boolean(fieldwork.clientAdviceRestriction(g,job.id,suggestedAdvice(g,job)));
    const promised=job.question?.kind==="secondWatch";
    const priority=Number(promised)*16 + Number(requiresFresh)*8
      + (isFinancialPeriodClose(g.currentWeek+1,length)?4:isFinancialPeriodClose(g.currentWeek,length)?1:2);
    if(!fork || priority>fork.priority)fork={state:g,choice,priority};
  };
  const policies=[];
  for(const kind of ["client","placement","delegated"] as const)policies.push(await policyWindow(office,kind,kind==="client"?capture:undefined));
  const payroll=fork?await payrollFork(fork.state,fork.choice):null;
  await mkdir(output!,{recursive:true});
  await writeFile(join(output!,scenario+".json"),JSON.stringify({seed,control,setup:{earnedTier,fixtureTier:3,earnedCash,
    openingCash:office.finances!.balance,week:office.currentWeek,ordinaryWarmup:18,finalPlacementFreeWarmupWeeks:6},
    policies,payroll},null,2)+"\n");
  expect(policies.map(p=>p.rows.length)).toEqual([12,12,12]);
  expect(policies[0].firstEight.pitches).toBe(0);
  expect(policies[2].total.payroll).toBeGreaterThan(0);
});
