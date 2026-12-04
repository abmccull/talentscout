import type { GameState } from "../core/types";
import { createRNG } from "../rng";
import { wouldBreachCompetitiveOutflowGuard } from "../match/eligibleRoster";
import { proposeTransferAgreement } from "../transfers/transferAgreement";
import { countPlacementPositionCompetition } from "../youth/placementOffers";
import { placementFamilyPriority } from "../youth/placementFamilyPriority";
import { assessClubAffordability } from "./clubEconomics";
import { seniorLoanRoleInterest } from "./vacancyLoanFit";
import type { EnquiryContext, EnquiryRoute } from "./trialEnquiryContext";
import type { TrialEnquiryReceipt } from "./trialEnquiryRecords";

type Answer = Pick<TrialEnquiryReceipt, "signal" | "reason" | "detail" | "loanInterest" | "loanOwnerClubId">;
const cash = new Intl.NumberFormat("en-GB", {style:"currency", currency:"GBP", maximumFractionDigits:0});
function moneyBand(value: number) {
  if (value <= 0) return "no room";
  const unit = Math.pow(10, Math.floor(Math.log10(value)));
  const lower = Math.floor(value / unit) * unit;
  return cash.format(lower) + "–" + cash.format(lower + unit);
}

function describeWageRoom(amount: number) {
  return amount > 0 ? "We have roughly " + moneyBand(amount) + " per week left on the wage bill." : "Our weekly wage budget is already committed.";
}

function academyAnswer(state: GameState, ctx: EnquiryContext, route: EnquiryRoute): Answer {
  const { player, club, youth } = ctx;
  const competition = countPlacementPositionCompetition(state, club, player.position);
  if (route.topic === "director") {
    const wageRoom = assessClubAffordability({club, players: state.players}).remainingWeeklyHeadroom;
    return {signal: wageRoom <= 0 ? "concern" : "unconfirmed", reason:"budget",
      detail: "We have one academy trial. " + describeWageRoom(wageRoom)
        + " There are " + competition + " registered at this position across our senior and academy squads. We have made no offer."};
  }
  if (route.topic === "availability") {
    return player.injured ? {signal:"concern", reason:"availability", detail:"He is injured at the moment. His availability for the trial needs another check."}
      : {signal:"encouraging", reason:"availability", detail:"He is still unsigned here. Nothing in the current registration prevents an academy trial. His family must agree to any move."};
  }
  const priority = placementFamilyPriority(state.seed, youth!.player.id);
  if (priority === "minutes") {
    const nearBench = player.age >= 16 && competition <= 2;
    return {signal: nearBench ? "encouraging" : "concern", reason:"family",
      detail: "We want to know where he will get games. " + (nearBench ? "We would hear the club out about a route to the senior bench." : "If the pathway is academy football only, we want a clear review date before deciding.")};
  }
  return {signal:"encouraging", reason:"family", detail: priority === "home"
    ? "We want him close to home. A domestic trial is worth discussing. We still need to hear the travel and schooling arrangements."
    : "The coaching is what matters to us. We want to meet the staff who would work with him before we choose a club."};
}

const roles = {key:"a leading first-team role", regular:"a regular first-team role", rotation:"a rotation role", prospect:"a development role"};
function seniorAnswer(state: GameState, ctx: EnquiryContext, route: EnquiryRoute): Answer {
  const { player, club } = ctx;
  const seller = state.clubs[player.contractClubId ?? player.clubId];
  if (!seller) {
    const agent = state.freeAgentPool?.agents.find(a => a.playerId === player.id && a.status === "available");
    if (!agent) return {signal:"unconfirmed",reason:"unknown",detail:"We could not verify the current registration or who can discuss terms."};
    if (route.topic === "availability") return {signal:"encouraging",reason:"availability",detail:"His registration is free. The player will still expect wages and a signing payment."};
    if (route.topic === "representative") return {signal:"unconfirmed",reason:"role",detail:"He will hear the role. Current wage expectations are around " + moneyBand(agent.wageExpectation) + " per week. He has yet to see an offer."};
    const affordable = assessClubAffordability({club,players:state.players,upfrontCost:agent.signingBonusExpectation,weeklyWageCommitment:agent.wageExpectation}).affordable;
    return {signal:affordable ? "encouraging":"concern",reason:"budget",detail:affordable
      ? "A free transfer on the indicated wages and signing payment fits our present budget. We have made no commitment."
      : "Even on a free transfer, the indicated wages and signing payment stretch our present budget."};
  }
  if (route.topic === "availability" && wouldBreachCompetitiveOutflowGuard(seller, state.players, player.id)) {
    return {signal:"concern",reason:"seller",detail:"We need him for squad cover. We cannot let him go while the squad is this thin."};
  }
  const terms = proposeTransferAgreement({player, buyingClub:club, sellingClub:seller, state});
  if (route.topic === "availability") {
    if (!terms.registration.eligible) return {signal:"concern",reason:"clearance",detail:"The proposed move would run into a registration clearance issue on the current route."};
    return {signal:"encouraging",reason:"availability",detail:"We can hear an approach. The fee under discussion would be around " + moneyBand(terms.fee) + ". Formal terms would still go to our board."};
  }
  if (route.topic === "representative") {
    const loanInterest = seniorLoanRoleInterest(state, player.id, club.id) ? "competeToStart" as const : undefined;
    const detail = terms.willingness.willingToJoin
      ? "He would listen to a permanent move for " + roles[terms.role] + ". We need to see the full terms."
      : "He has reservations about a permanent move for " + roles[terms.role] + " on the terms being discussed.";
    const move = terms.registration.crossBorder ? " We would also need to discuss the move abroad." : "";
    return {signal:terms.willingness.willingToJoin ? "encouraging":"concern", reason:"role", detail:detail + move + (loanInterest
      ? " He would consider a loan if he could compete to start." : ""), ...(loanInterest && {loanInterest, loanOwnerClubId:seller.id})};
  }
  const budget = terms.affordability.result;
  const headroom = (budget.club.weeklyWageBudget ?? 0) - budget.currentWeeklyCommitment;
  const weekly = " " + describeWageRoom(headroom);
  const problem = budget.remainingBudgetAfterReserve < 0 && budget.remainingWeeklyHeadroom < 0 ? "The fee and the weekly commitment are"
    : budget.remainingBudgetAfterReserve < 0 ? "The fee including reserved payments is" : "The weekly commitment is";
  return {signal:budget.affordable ? "encouraging":"concern",reason:"budget",detail:
    (budget.affordable ? "The likely fee and wages fit our budget at the moment." : problem + " beyond our present budget for a permanent deal.") + weekly};
}

export function answerTrialEnquiry(state: GameState, ctx: EnquiryContext, route: EnquiryRoute): Answer {
  if (route.topic !== "director") {
    const trust = route.contact?.trustLevel ?? route.contact?.relationship ?? 0;
    const reach = route.contact ? Math.min(1, 0.6 + trust / 100) : 0.72;
    const rng = createRNG([state.seed, ctx.vacancyId, ctx.player.id, route.topic, state.currentSeason, state.currentWeek].join("/"));
    if (!rng.chance(reach)) return {signal:"unconfirmed",reason:"unknown",detail:"No one in a position to confirm the details could speak this week. You can try again while the vacancy is open."};
  }
  return ctx.youth ? academyAnswer(state, ctx, route) : seniorAnswer(state, ctx, route);
}
