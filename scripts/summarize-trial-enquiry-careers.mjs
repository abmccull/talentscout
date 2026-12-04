import assert from "node:assert/strict";

const money = moves => moves.reduce((total, m) => total + m.registrationPaid, 0);
const rejectedForBudget = move => move.trial === "passed" && move.clubDecision?.includes("recruitment budget");
const group = (rows, predicate) => rows.filter(predicate).length;

function pairedDecisions(runs) {
  const verified = [], displaced = [], swaps = [], withheld = [], changedWatches = [];
  let commonVacancies = 0;
  for (const enquiry of runs.filter(run => run.policy !== "own-solo")) {
    const control = runs.find(run => run.seed === enquiry.seed && run.policy === "own-solo");
    assert(control, "Missing matching opening for " + enquiry.seed);
    commonVacancies += enquiry.vacancyIds.filter(id => control.vacancyIds.includes(id)).length;
    // Only attribute a switch to the call when its actual subject was the control's selected player.
    const decisions = new Map();
    for (const intervention of enquiry.interventions) decisions.set(intervention.callId + "/" + intervention.original, intervention);
    for (const loan of enquiry.loans) {
      const key = loan.callId + "/" + loan.nominee;
      if (!decisions.has(key)) decisions.set(key, { callId: loan.callId, original: loan.nominee, reason: "loan" });
    }
    for (const change of decisions.values()) {
      const original = control.afterNextWindow.find(m => m.callId === change.callId && m.nominee === change.original);
      if (!original) continue;
      const purchase = enquiry.afterNextWindow.find(m => m.callId === change.callId);
      const loan = enquiry.loans.find(l => l.callId === change.callId);
      if (purchase?.nominee === original.nominee) continue;
      const row = { seed: enquiry.seed, policy: enquiry.policy, callId: change.callId, club: original.club,
        original: original.citedWatch.playerName, originalNominee: original.nominee, originalOutcome: original.clubDecision,
        outcomeForAgency: original.registrationPaid, substitute: purchase?.citedWatch.playerName,
        substituteNominee: purchase?.nominee ?? loan?.nominee, substituteOutcome: purchase?.clubDecision ?? loan?.status,
        substituteRegistered: purchase?.registered ?? null, substitutePaid: purchase?.registrationPaid ?? 0,
        enquiry: enquiry.enquiries.find(r => r.vacancyId === change.callId && r.playerId === original.nominee)?.id,
        action: purchase ? "different nominee" : loan ? "loan nomination" : "held the trial place" };
      if (change.reason === "budget" && rejectedForBudget(original)) verified.push(row);
      if (purchase && purchase.nominee !== original.nominee) swaps.push(row);
      if (!purchase && !loan) withheld.push(row);
      if (original.registrationPaid > 0) displaced.push(row);
    }
    for (const revisit of enquiry.revisits) {
      const soloWatch = control.watches.filter(w => w.week === revisit.week);
      if (!soloWatch.length || !control.vacancyIds.includes(revisit.callId)) continue;
      const names = revisit.personallySeen.filter(id => !soloWatch.some(w => w.playerId === id));
      if (names.length) changedWatches.push({ seed: enquiry.seed, policy: enquiry.policy, ...revisit, differentPlayers: names });
    }
  }
  return { commonVacancies, verifiedBudgetRefusalsAvoided: verified, changedNominees: swaps,
    withheldNominations: withheld, displacedPaidRegistrations: displaced, changedWatches };
}

export function summarizeTrialEnquiries(runs) {
  const totals = {};
  for (const policy of ["own-solo", "director-first", "player-first"]) {
    const careers = runs.filter(r => r.policy === policy);
    const moves = careers.flatMap(r => r.nominations.filter(n => r.vacancyIds.includes(n.callId)));
    const follow = careers.flatMap(r => r.afterNextWindow.filter(n => r.vacancyIds.includes(n.callId)));
    const calls = careers.flatMap(r => r.enquiries);
    for (const career of careers) assert.equal(career.enquiries.length, new Set(career.enquiries.map(r => r.season + "/" + r.week)).size,
      "More than one introduction charged in a week");
    totals[policy] = {
      careers: careers.length, openVacancies: careers.reduce((n,r) => n + r.vacancyIds.length, 0),
      calls: calls.length, charges: calls.reduce((n,r) => n + r.postedCost, 0),
      unconfirmedReplies: group(calls, c => c.signal === "unconfirmed"), concerns: group(calls, c => c.signal === "concern"),
      savedComparisons: careers.reduce((n,r) => n + r.comparisons.length, 0),
      weeksHoldingForAnAlternative: careers.reduce((n,r) => n + r.interventions.filter(i => i.waitedForReply).length, 0),
      permanentNominations: moves.length, trialsApproved: group(moves, m => m.trial === "passed"),
      twelveWeekRegistrations: group(moves, m => m.status === "registered" && m.movement && m.registrationPaid > 0),
      twelveWeekRegistrationCash: money(moves), throughWindowBudgetRefusals: group(follow, rejectedForBudget),
      throughWindowRegistrations: group(follow, m => m.status === "registered" && m.movement && m.registrationPaid > 0),
      throughWindowRegistrationCash: money(follow),
      loanNominations: careers.reduce((n,r) => n + r.loans.length, 0),
      actualLoanStarts: careers.reduce((n,r) => n + group(r.loans, l => l.movementId), 0),
    };
  }
  assert(totals["director-first"].calls && totals["player-first"].calls, "No public replies were obtained");
  assert.equal(totals["own-solo"].calls, 0);
  return { totals, ...pairedDecisions(runs) };
}
