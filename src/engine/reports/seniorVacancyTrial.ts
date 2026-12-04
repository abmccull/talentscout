import type { GameState } from "../core/types";
import type { SeniorIntroduction } from "../core/types/seniorIntroduction";
import type { CommercialBlock } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";
import { createRNG } from "../rng";
import { considersIntroducedFreeAgent } from "../freeAgents/pool";
import { seniorVacancyFilled } from "../finance/seniorVacancy";
import { wouldBreachCompetitiveOutflowGuard } from "../match/eligibleRoster";
import { proposeTransferAgreement } from "../transfers/transferAgreement";
import { seniorTrialFootball } from "./seniorTrialFootball";
import { originalBackingCase, trialBudgetReason } from "./prospectBackingRecords";

/** A single dated club session before the normal transfer, wage and registration decisions. */
export function settleSeniorVacancyTrial(state: GameState, intro: SeniorIntroduction): GameState {
  const trial = intro.vacancyTrial;
  const today = { season: state.currentSeason, week: state.currentWeek };
  if (!trial || intro.status !== "open") return state;
  const player = state.players[intro.playerId], club = state.clubs[intro.clubId];
  const reasonClosed = !club || seniorVacancyFilled(state, intro.clubId, trial.position, trial.incumbentIds)
    ? "The club filled the position before agreeing a deal."
    : !player || state.retiredPlayerIds?.includes(intro.playerId) || (player.contractClubId ?? player.clubId) !== (intro.ownerClubId ?? "")
      ? "The player's registration changed." : undefined;
  if (!reasonClosed && (trial.status !== "booked" || gameDateOrdinal(today) < gameDateOrdinal(trial.date))) return state;
  const football = !reasonClosed && seniorTrialFootball(state, trial, player);
  let reason = reasonClosed || (football && !football.passed ? football.detail : undefined);
  const footballPassed = trial.status === "passed" || !!football && football.passed;
  let commercialBlock: CommercialBlock | undefined;
  if (!reason && intro.pathway === "transfer") {
    const seller = state.clubs[intro.ownerClubId ?? ""];
    if (!seller || wouldBreachCompetitiveOutflowGuard(seller, state.players, player.id)) {
      commercialBlock = "ownerDepth";
      reason = "The coaches backed the trial. The player's club declined talks because it needs to keep enough players in that position.";
    } else {
      const terms = proposeTransferAgreement({ player, buyingClub: club, sellingClub: seller, state });
      if (!terms.affordability.result.affordable) {
        commercialBlock = "budget";
        reason = trialBudgetReason(terms.affordability.result);
      } else if (!terms.registration.eligible) {
        commercialBlock = "registration";
        reason = "The coaches backed the trial. The club could not secure registration clearance for this move.";
      } else if (!terms.willingness.willingToJoin) {
        commercialBlock = "role";
        reason = "The coaches backed the trial. The player declined the proposed role and terms.";
      }
    }
  }
  if (!reason && intro.pathway === "freeAgent") {
    const pool = state.freeAgentPool, agent = pool?.agents.find(a => a.playerId === intro.playerId && a.status === "available");
    if (!agent || !considersIntroducedFreeAgent(state, player, agent, club, createRNG(intro.id))) {
      commercialBlock = "freeTerms";
      reason = "The club decided against offering terms after the session.";
    } else if (!agent.npcInterest.some(i => i.clubId === club.id)) {
      state = { ...state, freeAgentPool: { ...pool, agents: pool.agents.map(a => a === agent
        ? { ...a, npcInterest: [...a.npcInterest, { clubId: club.id, offerWeek: today.week, accepted: false }] } : a) } };
    }
  }
  const footballDetail = football ? football.detail : trial.footballDetail;
  const message = footballDetail && footballPassed
    ? footballDetail + " " + (reason ?? "The coaches backed the trial. Recruitment will consider terms.")
    : reason ?? "Recruitment will consider terms.";
  const receipt: SeniorIntroduction = { ...intro, ...(reason && { status: "declined", resolved: today }),
    vacancyTrial: { ...trial, status: footballPassed ? "passed" : "declined", reason: message,
      ...(footballDetail && { footballDetail }), ...(commercialBlock && { commercialBlock }) } };
  const backingCase = commercialBlock && originalBackingCase(state,receipt);
  return { ...state, seniorIntroductions: { ...state.seniorIntroductions, [intro.id]: receipt },
    ...(backingCase && !state.prospectBacking?.[intro.id] && { prospectBacking: {...state.prospectBacking,[intro.id]:backingCase} }), inbox: [...state.inbox,
    { id: intro.id + "/trial/" + receipt.vacancyTrial!.status, week: today.week, season: today.season, type: "feedback",
      title: (club?.name ?? "Director") + " · " + (player ? player.firstName + " " + player.lastName : "trial decision"),
      body: message, read: false, actionRequired: false,
      ...((commercialBlock || intro.backingCaseId) && { relatedId: intro.backingCaseId ?? intro.id, relatedEntityType: "prospectBacking" as const }) }] };
}
