import type { GameState, InboxMessage, LoanRecommendation } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { seniorVacancyFilled } from "../finance/seniorVacancy";
import { seniorTrialFootball } from "./seniorTrialFootball";

export function settleVacancyLoanTrials(state: GameState): GameState {
  const recs = state.loanRecommendations;
  if (!recs?.some(r => r.agencyTrial && r.status === "pending")) return state;
  const today = { season: state.currentSeason, week: state.currentWeek }, now = gameDateOrdinal(today);
  const messages: InboxMessage[] = [];
  const updated = recs.map((rec): LoanRecommendation => {
    const trial = rec.agencyTrial;
    if (!trial || rec.status !== "pending") return rec;
    const player = state.players[rec.playerId], borrower = state.clubs[rec.targetClubId];
    let reason: string | undefined;
    if (now > gameDateOrdinal(trial.expires)) reason = "The loan referral expired before a registration window produced an agreement.";
    else if (!player || player.onLoan || state.retiredPlayerIds?.includes(rec.playerId) || (player.contractClubId ?? player.clubId) !== trial.ownerClubId) {
      reason = "The player's registration changed before the loan could be agreed.";
    } else if (!borrower || seniorVacancyFilled(state, rec.targetClubId, trial.position, trial.incumbentIds)) {
      reason = "The club filled the position before the loan could be agreed.";
    }
    if (!reason && (trial.status !== "booked" || now < gameDateOrdinal(trial.date))) return rec;
    const football = !reason && seniorTrialFootball(state, trial, player);
    if (football && !football.passed) reason = football.detail;
    const priorFootball = !football && trial.status === "passed" ? trial.footballDetail : undefined;
    const summary = reason ? (priorFootball ? priorFootball + " " : "") + reason
      : (football ? football.detail + " " : "") + "The coaching staff backed the trial. Both clubs will consider a temporary move in the registration window.";
    messages.push({ id: rec.id + (reason ? "/decision" : "/passed"), week: today.week, season: today.season, type: "feedback",
      title: (borrower?.name ?? "Club") + " · loan trial", body: summary, read: false, actionRequired: false,
      relatedId: rec.playerId, relatedEntityType: "player" });
    return { ...rec, ...(reason && { status: "rejected", responseWeek: today.week, responseSeason: today.season, responseReason: reason }),
      agencyTrial: { ...trial, status: trial.status === "passed" || !reason ? "passed" : "declined", reason: summary,
        ...(football && { footballDetail: football.detail }) } };
  });
  return messages.length ? { ...state, loanRecommendations: updated, inbox: [...state.inbox, ...messages] } : state;
}
