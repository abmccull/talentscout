import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

const [, , controlPath, backingPath, summaryPath] = process.argv;
assert(controlPath && backingPath && summaryPath, "Pass the original profile seasons, backing seasons, then an output path.");
const rawFiles = [controlPath,backingPath].map(p => {
  const bytes = readFileSync(p);
  return { rows:JSON.parse(bytes),path:relative(dirname(resolve(summaryPath)),resolve(p)).replaceAll("\\","/"),
    sha256:createHash("sha256").update(bytes).digest("hex") };
});
const [control, backed] = rawFiles.map(f=>f.rows);
assert.equal(control.length,14);assert.equal(backed.length,14);

const sum = (list, getter) => list.reduce((n,row)=>n+getter(row),0);
const booked = row => row.cases.filter(c=>c.watch);
const caseIncome = row => row.introductions.filter(m=>m.caseId && m.status==="registered" && m.movement && m.cash>0);
const ordinaryTargets = row => row.cases.flatMap(c=>c.attempts.filter(a=>a.action==="profile introduction"));
const backedTargets = row => row.cases.flatMap(c=>c.attempts.filter(a=>a.action==="backing referral"));
const extraAccess = referral => Array.isArray(referral.ordinary) && !referral.ordinary.includes(referral.chosenClub);
const scoutingBook = row => new Map(row.visits.flatMap(v=>v.watches.map(w=>[w.playerId,w.playerName])));
const key = (c) => [c.playerId,c.clubId,decodeURIComponent(c.id.split(":").at(-1))].join(";");
function paidByRoute(r,route) {
  const ids = new Set(r.cases.filter(c=>c.attempts.some(a=>a.action===route)).map(c=>c.receiptId));
  return caseIncome(r).filter(i=>ids.has(i.id));
}
function conclusions(r) {
  return r.cases.filter(c=>c.attempts.some(a=>a.action==="backing referral")).map(c=>{
    const note = r.recordedCases.find(k=>k.id===c.id);
    const intro = r.introductions.find(i=>i.id===c.receiptId);
    assert(intro && note && note.referralId===intro.id);
    const history = note.history.filter(h=>h.sourceId===intro.id && ["outcome","review"].includes(h.kind));
    const review = history.map(h=>h.text).join(" ");
    const reason = intro.cash>0 ? "paid registration" : review.includes("current budget") ? "fee or wages" :
      review.includes("needs cover") ? "seller needs cover" : review.includes("registration clearance") ? "registration clearance" :
      review.includes("declined the role") ? "role or terms" : review.includes("registration changed") ? "prior registration changed" :
      intro.status==="open" ? "still open at season end" : intro.status==="expired" ? "expired without a registration" :
      note.movementId ? "player moved elsewhere" : "other closed outcome";
    const checks = r.marketChecks.filter(ch=>ch.receipt===intro.id);
    const eligibleInWindow = checks.filter(ch=>ch.window && ["delivered","accepted","trial"].includes(ch.projection) &&
      ch.viable && !ch.injured && !ch.rosterFull && !ch.sellerNeedsCover);
    return {caseId:c.id,player:c.playerName,club:intro.clubName,clubId:intro.clubId,sent:intro.sent,receipt:intro.id,status:intro.status,reason,
      history,feedback:history.find(h=>h.kind==="outcome")?.text,marketWeeks:checks.filter(ch=>ch.window).map(ch=>ch.week),
      feasibleMarketWeeks:eligibleInWindow.map(ch=>ch.week),marketChecks:checks};
  });
}
function metrics(r) {
  const visits = booked(r), follow = caseIncome(r), backed = backedTargets(r), inc = sum(r.ledger.filter(t=>t.amount>0),t=>t.amount);
  const out = -sum(r.ledger.filter(t=>t.amount<0),t=>t.amount);
  assert.equal(inc-out,r.net);
  assert.equal(r.openingCash+r.net,r.endingCash);
  const caseExpenses = sum(r.ledger.filter(t=>t.referenceId?.startsWith("prospect-backing/")&&t.amount<0),t=>-t.amount);
  assert.equal(caseExpenses,sum(r.cases.flatMap(c=>c.attempts.filter(a=>a.action==="investigate destination")),a=>a.cost));
  return {careers:1,fullSeasons:Number(r.endingDate.season>r.season),bankruptcies:Number(r.bankrupt),weeks:r.completedWeeks,
    eligibleCases:r.cases.length,profileReferrals:ordinaryTargets(r).length,backingReferrals:backed.length,
    referralsOutsideProfile:backed.filter(extraAccess).length,caseVisits:visits.length,casePlayersSeen:visits.filter(c=>c.watch.seen).length,
    caseReviews:r.cases.filter(c=>c.attempts.some(a=>a.action==="book a review")).length,
    closedByOwner:r.cases.filter(c=>c.attempts.some(a=>a.action==="close backing case")).length,
    caseWeeksWaiting:sum(r.cases,c=>c.attempts.filter(a=>a.action.includes("wait")||a.action==="book a review").length),
    backedUncertain:backed.filter(a=>a.detail==="remaining question disclosed").length,paidCaseRegistrations:follow.length,
    caseRegistrationCash:sum(follow,m=>m.cash),
    newRoutePaidRegistrations:paidByRoute(r,"backing referral").length,
    newRouteRegistrationCash:sum(paidByRoute(r,"backing referral"),m=>m.cash),
    ordinaryProfilePaidRegistrations:paidByRoute(r,"profile introduction").length,
    ordinaryProfileRegistrationCash:sum(paidByRoute(r,"profile introduction"),m=>m.cash),
    allPaidSeniorRegistrations:r.introductions.filter(m=>m.cash>0&&m.movement).length,
    allSeniorRegistrationCash:sum(r.introductions,m=>m.cash),directApproachSpend:caseExpenses,
    totalReceipts:inc,totalExpenses:out,netCashChange:r.net,endingBalance:r.endingCash };
}
const datum = row => ({ playerId:row.playerId,player:row.playerName,club:row.clubName,clubId:row.clubId,
  movement:row.movement,date:row.registered,cash:row.cash,receipt:row.id,bankReferences:row.payments.map(p=>p.referenceId) });
function compare(a,b) {
  assert(a.seed===b.seed && a.country===b.country && a.scheduledWeeks===b.scheduledWeeks);
  const oldByKey=new Map(a.cases.map(c=>[key(c),c])), oldBook=scoutingBook(a), newBook=scoutingBook(b);
  const comparison={ seed:a.seed,country:a.country,group:a.group,control:metrics(a),backing:metrics(b), matchedOrigins:0,
    paidAfterBacking:[], paidFromProfileInControl:caseIncome(a).map(datum), newTargets:[], costsByWeek:[],
    missedEntireSeason:[], discoveriesOnlyInBacking:[], displacementVisits:[], formalOutcomes:conclusions(b) };
  for(const [id,name] of oldBook) if(!newBook.has(id)) comparison.missedEntireSeason.push({id,name});
  for(const [id,name] of newBook) if(!oldBook.has(id)) comparison.discoveriesOnlyInBacking.push({id,name});
  for(const visit of b.visits.filter(v=>v.caseId&&v.actual)) {
    const other=a.visits.find(v=>v.week===visit.week);
    if(!other?.actual || visit.actual===other.actual)continue;
    comparison.displacementVisits.push({week:visit.week,case:visit.caseId,backingFixture:visit.actual,controlFixture:other.actual,
      missedInSeason:other.watches.filter(w=>!newBook.has(w.playerId)).map(w=>({player:w.playerName,id:w.playerId,source:w.sourceId}))});
  }
  for(const c of b.cases) {
    const old=oldByKey.get(key(c));
    if(old)comparison.matchedOrigins++;
    for(const a of c.attempts.filter(a=>a.action==="backing referral"&&extraAccess(a)))comparison.newTargets.push({
      case:c.id,player:c.playerName,clubId:a.chosenClub,week:a.week,visibleInProfile:a.ordinary,
      originalMatched:!!old,controlPreviouslyListed:old?.attempts.some(o=>o.destinations?.includes(a.chosenClub))??null,
      receipt:c.receiptId });
    const paid=caseIncome(b).find(i=>i.caseId===c.id);if(!paid)continue;
    const oldAgency=a.introductions.find(i=>i.playerId===paid.playerId&&i.clubId===paid.clubId&&i.cash>0&&i.movement);
    const oldPlayerTracked=a.cases.some(k=>k.playerId===c.playerId);
    const movement=oldPlayerTracked ? a.publicMoves?.find(m=>m.playerId===paid.playerId&&m.toClubId===paid.clubId&&
      ["permanentTransfer","freeAgentSigning","loanBuyOption","youthSigning"].includes(m.type)) : undefined;
    const ref=c.attempts.find(s=>s.action==="backing referral");
    comparison.paidAfterBacking.push({...datum(paid),via:ref?"backing":"existing profile",
      outsideProfile:ref?extraAccess(ref):false,consistentOrigin:!!old,matchedControlPayment:oldAgency?.cash??0,
      controlWorldStatus:oldAgency?"paid agency registration":movement?"player moved there without the same agency receipt":
        oldPlayerTracked?"no recorded permanent move to this destination":"player outside baseline case-movement trace"});
  }
  for(const t of b.ledger.filter(t=>t.referenceId?.startsWith("prospect-backing/")&&t.amount<0))
    comparison.costsByWeek.push({week:t.week,cost:-t.amount,reference:t.referenceId});
  return comparison;
}
const careers=control.map(c=>compare(c,backed.find(b=>b.seed===c.seed)));
const groups={};
for(const group of ["original","held-out"]) {
  const rows=careers.filter(c=>c.group===group);
  assert.equal(rows.length,group==="original"?8:6);
  groups[group]={};
  for(const arm of ["control","backing"])groups[group][arm]=Object.fromEntries(
    Object.keys(rows[0][arm]).map(key=>[key,sum(rows,r=>r[arm][key])]));
  groups[group].missedEntireSeason=sum(rows,r=>r.missedEntireSeason.length);
  groups[group].discoveriesOnlyInBacking=sum(rows,r=>r.discoveriesOnlyInBacking.length);
  groups[group].displacedVisits=sum(rows,r=>r.displacementVisits.length);
  groups[group].matchedOrigins=sum(rows,r=>r.matchedOrigins);
  groups[group].higherCashMarkets=rows.filter(r=>r.backing.netCashChange>r.control.netCashChange).length;
  groups[group].lowerCashMarkets=rows.filter(r=>r.backing.netCashChange<r.control.netCashChange).length;
}
const result={sourceCommit:backed[0].sourceCommit,baselineCommit:control[0].sourceCommit,
  sources:rawFiles.map(({path,sha256})=>({path,sha256})),groups,careers};
assert(control.every(r=>r.sourceCommit===result.baselineCommit)&&backed.every(r=>r.sourceCommit===result.sourceCommit));
writeFileSync(summaryPath,JSON.stringify(result,null,2));
console.log("Reconciled",careers.length,"full-season pairs.",summaryPath);
