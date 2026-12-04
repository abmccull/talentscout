import type { Fixture, GameState } from "@/engine/core/types";
import { isTransferWindowOpen } from "@/engine/core/transferWindow";
import { deriveRecruitmentOpportunities } from "@/engine/recruitment";
import { proposeTransferAgreement } from "@/engine/transfers/transferAgreement";
import { wouldBreachCompetitiveOutflowGuard } from "@/engine/match/eligibleRoster";
import { backingWatchEvidence } from "@/engine/finance/backingWatch";
import { backingWatchFixtures } from "@/engine/finance/backingWatchFixtures";
import { prospectBackingCases, prospectBackingOptions } from "@/engine/reports/prospectBacking";
import { seniorIntroductionRecipients } from "@/engine/reports/seniorIntroductions";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { alternativeRecipients, controlDecision, game, store, type CaseTrace, type CaseVisit } from "./backingSeasonControl";

// Post-decision diagnostics only. The scouting policy receives none of these commercial assessments.
export function openReferralChecks(state: GameState, cases: CaseTrace[]) {
  const active = cases.filter(c => c.closed === "backing referral sent" && c.receiptId && state.seniorIntroductions?.[c.receiptId]?.status === "open");
  if (!active.length) return [];
  const opportunities = deriveRecruitmentOpportunities(state);
  return active.map(c => {
    const intro = state.seniorIntroductions![c.receiptId!];
    const player = state.players[c.playerId], owner = state.clubs[intro.ownerClubId ?? ""], buyer = state.clubs[intro.clubId];
    const terms = player && owner && buyer && proposeTransferAgreement({state,player,sellingClub:owner,buyingClub:buyer});
    const opportunity = opportunities.find(o => o.deliveryId === intro.id && o.targetClubId === intro.clubId && o.playerId === c.playerId);
    return {receipt:intro.id,week:state.currentWeek,window:!!state.transferWindow && isTransferWindowOpen([state.transferWindow],state.currentWeek),
      projection:opportunity?.outcome,affordable:terms?.affordability.result.affordable,financialReasons:terms?.affordability.reasons,
      cleared:terms?.registration.eligible,willing:terms?.willingness.willingToJoin,viable:terms?.viable,
      injured:player?.injured,rosterFull:buyer?.playerIds.length >= 30,
      sellerNeedsCover:!!owner && wouldBreachCompetitiveOutflowGuard(owner,state.players,c.playerId)};
  });
}

export async function backingDecision(c: CaseTrace, fixtures: Fixture[]): Promise<CaseVisit | undefined> {
  const state = game(), week = state.currentWeek, age = week - c.opened;
  store().selectPlayer(c.playerId); store().setScreen("playerProfile");
  const record = prospectBackingCases(state,c.playerId).find(row => row.id === c.id);
  const known = alternativeRecipients(state,c).map(r => r.club.id);
  c.firstExposed ??= known;
  if (!record) return controlDecision(c,fixtures);
  if (!["open","revisit","investigating"].includes(record.status)) {
    c.closed = record.status;
    c.receiptId = record.referralId;
    return;
  }
  if (age >= 6) {
    await store().applyProspectBackingDecision(c.id,{kind:"close"});
    c.closed = game().prospectBacking?.[c.id]?.status ?? "six-week case horizon";
    c.attempts.push({week,action:"close backing case",detail:c.closed});
    return;
  }
  const options = prospectBackingOptions(state,c.id);
  if (!record.destination) {
    // The owner compares at most two legitimate options, using the vacancy and public contact cost.
    const considered = options.slice(0,2);
    const option = [...considered].sort((a,b) =>
      Number(b.need.startsWith("No registered")) - Number(a.need.startsWith("No registered")) || a.fee - b.fee)[0];
    if (option && state.finances!.balance >= option.fee) {
      await store().applyProspectBackingDecision(c.id,{kind:"chooseClub",clubId:option.clubId,reportId:option.reportId});
      if (game().prospectBacking?.[c.id]?.destination?.clubId === option.clubId) {
        c.attempts.push({week,action:"investigate destination",destinations:considered.map(o=>o.clubId),ordinary:known,chosenClub:option.clubId,
          detail: option.contact + " · " + option.need, cost:state.finances!.balance-game().finances!.balance});
        return;
      }
      c.attempts.push({week,action:"approach unavailable",chosenClub:option.clubId,detail:option.restriction ?? "Approach not available this week"});
    }
    if (age < 2 && record.status === "open" && !c.attempts.some(a=>a.action==="book a review")) {
      await store().applyProspectBackingDecision(c.id,{kind:"revisit",weeks:1});
      if (game().prospectBacking?.[c.id]?.status === "revisit") {
        c.attempts.push({week,action:"book a review",destinations:considered.map(o=>o.clubId)});
        return;
      }
    }
    return controlDecision(c,fixtures);
  }
  const destination = record.destination;
  const evidence = backingWatchEvidence(state,c.playerId,destination.clubId,destination.question,record.opened);
  if (!evidence && !c.watch) {
    const available = backingWatchFixtures(state,c.playerId,bookDelegateTeamSheet).find(f => f.canBookOwner && fixtures.some(knownFixture=>knownFixture.id===f.fixtureId));
    if (available) {
      await store().bookBackingVisit(c.id,available.fixtureId,"owner");
      const booked = game().schedule.activities.some(a=>a?.targetId===available.fixtureId && a.watchQuestionPlayerId===c.playerId);
      if (booked) {
        c.attempts.push({week,action:"book a return watch",chosenClub:destination.clubId,detail:destination.label});
        return { fixture:state.fixtures[available.fixtureId],playerId:c.playerId,booked:true };
      }
    }
  }
  const offer = options.find(o=>o.clubId===destination.clubId), quote=offer?.quotes.find(q=>q.choice==="guaranteed");
  // Allow an explicitly tentative referral only if the owner actually attended the second watch.
  const acceptUncertainty = !evidence && !!c.watch?.seen && age >= 3;
  if (offer?.reportId && quote && (evidence || acceptUncertainty)) {
    await store().applyProspectBackingDecision(c.id,{kind:"refer",clubId:destination.clubId,reportId:offer.reportId,
      choice:quote.choice,quoteId:quote.id,acceptUncertainty});
    const receipt = game().prospectBacking?.[c.id]?.referralId;
    if (receipt) {
      c.receiptId = receipt; c.closed = "backing referral sent";
      // During an investigation the dossier sends its chosen buyer back to the case. Restore ordinary
      // profile routing in a read-only projection before testing whether the case really added this buyer.
      const profileState = {...state,prospectBacking:undefined};
      const ordinary = [...new Set([...seniorIntroductionRecipients(profileState,c.playerId),...seniorIntroductionRecipients(profileState,c.playerId,offer.reportId)].map(r=>r.club.id))];
      c.attempts.push({week,action:"backing referral",ordinary,chosenClub:destination.clubId,source:evidence?.sourceId ?? c.watch?.source,
        detail:acceptUncertainty ? "remaining question disclosed" : evidence!.detail});
      return;
    }
    c.attempts.push({week,action:"referral not accepted",chosenClub:destination.clubId,detail:offer.evidenceRequest});
  }
  if (age >= 4 && known.length) return controlDecision(c,fixtures);
  c.attempts.push({week,action:"wait for a usable watch or recipient",chosenClub:destination.clubId,detail:destination.label});
}
