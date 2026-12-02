import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const [controlPath,candidatePath,destination] = process.argv.slice(2);
if (!controlPath || !candidatePath || !destination) {
  throw new Error("Usage: node scripts/summarize-client-agency.mjs <control receipts> <candidate receipts> <summary directory>");
}
const load = async (dir,name) => JSON.parse(await readFile(join(dir,name+".json"),"utf8"));
const counts = values => values.reduce((totals,key) => ({...totals,[key]:(totals[key]??0)+1}),{});
const covered = result => result.registered===0 && result.pitches===0 && result.operating>0 && result.clientMargin>=0;
function describe(policy) {
  const last=policy.rows[policy.rows.length-1];
  const firstEightJobs=policy.rows[7].jobs.filter(j=>j.opened.week>=policy.rows[0].week && j.opened.season===last.season);
  const paidComparisons=firstEightJobs.filter(j=>j.scope==="comparison" && j.advice?.feePaid>0);
  const jobs=last.jobs.filter(j=>j.opened.week>=policy.rows[0].week && j.opened.season===last.season);
  const paid=jobs.filter(j=>j.advice?.feePaid>0);
  const pairedStaff=policy.rows.flatMap(row=>{
    const job=jobs.find(j=>j.id===row.choice?.job);
    if(!row.choice || !job?.visit?.employeeId || !job.staff) return [];
    const other=row.schedule.find(s=>s.day===row.choice.day && s.target===row.choice.ownOtherTarget);
    const observed=row.newEvidence.filter(e=>e.subject===row.choice.ownOtherTarget);
    return other && observed.length ? [{week:row.week,job:job.id,source:job.visit.sourceId,staff:job.staff,ownerPlayer:other.target,evidence:observed.map(e=>e.id)}] : [];
  });
  return {
    firstEight:policy.firstEight, twelve:policy.total, zeroSigningServiceCoversEightWeeks:covered(policy.firstEight),
    firstEightComparisonReceipts:paidComparisons.map(j=>({job:j.id,player:j.player,other:j.secondPlayer,quoted:j.fee,paid:j.advice.feePaid})),
    calendarWeeksWithAvailableWork:policy.rows.filter(r=>r.offers.some(o=>o.candidates>0)).length,
    feesOffered:[...new Set(policy.rows.flatMap(r=>r.offers.map(o=>o.fee)))].sort((a,b)=>a-b),
    instructions:jobs.length, distinctClients:new Set(jobs.map(j=>j.club)).size, paidDecisions:counts(paid.map(j=>j.advice.decision)),
    paidFees:[...new Set(paid.map(j=>j.advice.feePaid))].sort((a,b)=>a-b), durations:counts(jobs.map(j=>j.status)),
    clientResponses:counts(paid.map(j=>j.advice.nextStep)), explicitInsufficient:jobs.filter(j=>j.advice?.decision==="insufficient").length,
    comparisonAnswers:paid.filter(j=>j.scope==="comparison").length, coverage:counts(jobs.filter(j=>j.visit).map(j=>j.visit.status)),
    employeeAttendances:jobs.filter(j=>j.visit?.status==="attended" && j.staff).length, simultaneousStaffAndOwnerEvidence:pairedStaff,
    returnWork:jobs.filter(j=>j.parentId).map(j=>({id:j.id,parent:j.parentId,question:j.question,rule:j.rule,decision:j.advice?.decision,fee:j.advice?.feePaid})),
  };
}
function payrollSummary(fork) {
  if(!fork)return null;
  const arms = fork.arms.map(a=>{
    const last=a.rows[a.rows.length-1];
    const event=a.rows[0];
    return {runway:a.runway,choice:a.ownerDecision,opening:a.opening,closing:a.actualClosing,
      wages:last.ledger.filter(t=>t.referenceId?.includes(":employee:")).reduce((s,t)=>s-t.amount,0),
      bankAtWageClose:last.cashAfterWeeklySettlementBeforeSigning,fee:last.job?.advice?.feePaid??0,status:last.job?.visit?.status,
      alternatePlayerObserved:event.evidence.some(e=>e.player===fork.choice.ownOtherTarget),invoiceWeek:last.job?.advice?.date?.week};
  });
  const tight=arms.filter(a=>a.runway==="tight"), comfortable=arms.filter(a=>a.runway==="comfortable");
  return {week:fork.date.week,job:fork.choice.job,ground:fork.choice.ground,source:fork.choice.source,question:fork.question,rule:fork.rule,
    initialRestriction:fork.initialRestriction,invalidRestriction:fork.unpaid?.invalidReason,insufficientCash:fork.unpaid?.fee,
    quotedWages:fork.employeeWage,arms,changesWageCoverage:tight[0].bankAtWageClose>=0 && tight[1].bankAtWageClose<0
      && comfortable.every(a=>a.bankAtWageClose>=0)};
}

const matches=[];
for(let i=1;i<=5;i++) {
  const scenario="questions-0"+i;
  const [c,d,cp,dp]=await Promise.all([load(controlPath,scenario),load(candidatePath,scenario),load(controlPath,scenario+"-protocol"),load(candidatePath,scenario+"-protocol")]);
  if(cp.mode!=="control" || dp.mode!=="candidate" || !c.control || d.control || c.seed!==d.seed || c.policies.length!==3 || d.policies.length!==3
    || cp.suiteHash!==dp.suiteHash || cp.driverHash!==dp.driverHash || cp.testExitCode!==0 || dp.testExitCode!==0 || !cp.stableSource || !dp.stableSource
    || !cp.commit.startsWith("f9d7997") || cp.files.length || dp.files.length) throw Error("Unmatched or mutable source for "+scenario);
  const policies = run => Object.fromEntries(run.policies.map(p=>[p.policy,describe(p)]));
  matches.push({seed:c.seed,controlCommit:cp.commit,candidateCommit:dp.commit,suiteHash:dp.suiteHash,driverHash:dp.driverHash,
    setup:{control:c.setup,candidate:d.setup},control:policies(c),candidate:policies(d),payroll:payrollSummary(d.payroll)});
}
const sources=["controlCommit","candidateCommit","suiteHash","driverHash"];
if(sources.some(key=>new Set(matches.map(m=>m[key])).size!==1))throw Error("Sources or policies changed between seeds");
const serviceCovered = side=>matches.filter(m=>m[side].client.zeroSigningServiceCoversEightWeeks).length;
const envelope = {control:matches[0].controlCommit,candidate:matches[0].candidateCommit,
  checks:{completedPolicyWeeks:matches.length*3*12*2,controlViable:serviceCovered("control"),candidateViable:serviceCovered("candidate"),
    viableTarget:3,seeds:matches.length,matchedPayrollForks:matches.filter(m=>m.payroll).length,
    runwayCrossings:matches.filter(m=>m.payroll?.changesWageCoverage).length},
  seeds:matches};
await mkdir(resolve(destination),{recursive:true});
await writeFile(join(destination,"agency-business-comparison.json"),JSON.stringify(envelope,null,2)+"\n");
console.log(JSON.stringify(envelope.checks,null,2));
if(envelope.checks.candidateViable<3) process.exitCode=1;
