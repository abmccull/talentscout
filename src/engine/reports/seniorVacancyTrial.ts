import type { GameState } from "../core/types";
import type { SeniorIntroduction } from "../core/types/seniorIntroduction";
import { gameDateOrdinal } from "../core/gameDate";
import { createRNG } from "../rng";
import { considersIntroducedFreeAgent } from "../freeAgents/pool";
import { seniorVacancyFilled, vacancyBrief } from "../finance/seniorVacancy";
import { wouldBreachCompetitiveOutflowGuard } from "../match/eligibleRoster";
import { proposeTransferAgreement } from "../transfers/transferAgreement";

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
  const brief = vacancyBrief[trial.position];
  let reason = reasonClosed;
  if (!reason && player.injured) reason = "The player was unavailable for the reserved session.";
  // The club judges the requested action against its own incumbent at this position.
  if (!reason) {
    const incumbents = trial.incumbentIds.map(id => state.players[id]?.attributes[brief.skill]).filter(Number.isFinite);
    const benchmark = incumbents.length ? incumbents.reduce((sum, skill) => sum + skill, 0) / incumbents.length : 10;
    const performance = player.attributes[brief.skill] + createRNG([state.seed, trial.callId, player.id, "club-session"].join("/")).nextInt(-3, 3);
    if (!Number.isFinite(performance) || performance < benchmark - 2) reason = "The coaching staff wanted more when they asked the player to " + brief.request + ".";
  }
  const footballPassed = !reason;
  if (!reason && intro.pathway === "transfer") {
    const seller = state.clubs[intro.ownerClubId ?? ""];
    if (!seller || wouldBreachCompetitiveOutflowGuard(seller, state.players, player.id)) {
      reason = "The coaches backed the trial. The player's club declined talks because it needs to keep enough players in that position.";
    } else {
      const terms = proposeTransferAgreement({ player, buyingClub: club, sellingClub: seller, state });
      if (!terms.affordability.result.affordable) reason = "The coaches backed the trial. The director could not fit the proposed fee and wages into the club's recruitment budget.";
      else if (!terms.registration.eligible) reason = "The coaches backed the trial. The club could not secure registration clearance for this move.";
      else if (!terms.willingness.willingToJoin) reason = "The coaches backed the trial. The player declined the proposed role and terms.";
    }
  }
  if (!reason && intro.pathway === "freeAgent") {
    const pool = state.freeAgentPool, agent = pool?.agents.find(a => a.playerId === intro.playerId && a.status === "available");
    if (!agent || !considersIntroducedFreeAgent(state, player, agent, club, createRNG(intro.id))) {
      reason = "The club decided against offering terms after the session.";
    } else if (!agent.npcInterest.some(i => i.clubId === club.id)) {
      state = { ...state, freeAgentPool: { ...pool, agents: pool.agents.map(a => a === agent
        ? { ...a, npcInterest: [...a.npcInterest, { clubId: club.id, offerWeek: today.week, accepted: false }] } : a) } };
    }
  }
  const message = reason ?? "The coaching staff saw enough when they asked the player to " + brief.request + ". Recruitment will consider terms.";
  const receipt: SeniorIntroduction = { ...intro, ...(reason && { status: "declined", resolved: today }),
    vacancyTrial: { ...trial, status: footballPassed ? "passed" : "declined", reason: message } };
  return { ...state, seniorIntroductions: { ...state.seniorIntroductions, [intro.id]: receipt }, inbox: [...state.inbox,
    { id: intro.id + "/trial/" + receipt.vacancyTrial!.status, week: today.week, season: today.season, type: "feedback",
      title: (club?.name ?? "Director") + " · " + (player ? player.firstName + " " + player.lastName : "trial decision"),
      body: message, read: false, actionRequired: false }] };
}
