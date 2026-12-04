import type { GameState, LoanRecommendation } from "../core/types";
import { qualifyRoleRecommendation, disclosedRoleSources, recordSeniorRoleReply, rememberVacancyRole } from "./vacancyRoleCondition";
import { gameDateOrdinal } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { seniorIntroductionRecipients } from "../reports/seniorIntroductions";
import { ensureScoutingCaseForReport } from "../reports/scoutingCases";
import { trialEnquiryReceipts } from "./trialEnquiries";
import { independentTrialReceipt } from "./independentTrialReceipt";
import { rememberLoanRecommendation } from "./placementRecommendationMemory";

function prepareVacancyLoan(state: GameState, callId: string, playerId: string, reportId: string) {
  const call = state.finances?.seniorScoutingCall, report = state.reports[reportId], player = state.players[playerId];
  if (isWeekPlanningLocked(state) || call?.id !== callId || call.kind !== "openVacancy" || report?.playerId !== playerId ||
      !player || player.onLoan || player.contractExpiry <= state.currentSeason + 1 ||
      state.loanRecommendations?.some(r => r.playerId === playerId && (r.status ?? "pending") === "pending")) return;
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const enquiry = trialEnquiryReceipts(state, callId, playerId).find(r => r.topic === "representative" &&
    r.clubId === call.clubId && r.signal !== "unconfirmed" && r.loanInterest === "competeToStart" &&
    r.loanOwnerClubId === (player.contractClubId ?? player.clubId) &&
    gameDateOrdinal(r) >= gameDateOrdinal(call.opened) && gameDateOrdinal(r) <= today);
  if (!enquiry) return;
  const recipient = seniorIntroductionRecipients(state, playerId, reportId).find(r => r.introduction.vacancyTrial?.callId === callId);
  if (!recipient?.introduction.vacancyTrial || !recipient.introduction.ownerClubId) return;
  return { call, report, enquiry, ownerClubId: recipient.introduction.ownerClubId,
    trial: recipient.introduction.vacancyTrial, expires: recipient.introduction.expires };
}

export function canSubmitVacancyLoan(state: GameState, callId: string, playerId: string, reportId: string): boolean {
  return Boolean(prepareVacancyLoan(state, callId, playerId, reportId));
}

/** The scout sends a temporary proposal. Both clubs and the player retain their decision at the window. */
export function submitVacancyLoan(state: GameState, callId: string, playerId: string, reportId: string, conditionId?: string): GameState {
  const offer = prepareVacancyLoan(state, callId, playerId, reportId);
  if (!offer) return state;
  const { call, report, trial, ownerClubId, enquiry, expires } = offer;
  const reply = conditionId ? qualifyRoleRecommendation(state,playerId,call.roleDemand,conditionId,disclosedRoleSources(report),{season:report.submittedSeason,week:report.submittedWeek}, report.id) : undefined;
  if (conditionId && !reply) return state;
  if (reply?.response === "seekEvidence") return recordSeniorRoleReply(state,call,reply);
  if (reply) state=rememberVacancyRole(state,callId,reply);
  const id = callId + "/loan-trial";
  const recommendation: LoanRecommendation = {
    id, playerId, targetClubId: call.clubId, scoutId: state.scout.id, week: state.currentWeek, season: state.currentSeason,
    rationale: "playing-time", suggestedDuration: 16, suggestedWageContribution: 50, reputationApplied: false, status: "pending",
    agencyTrial: { ...trial, ...(reply && {roleCondition:reply}), ownerClubId, enquiryId: enquiry.id, reportId, expires },
  };
  const linked = ensureScoutingCaseForReport(state.scoutingCases ?? {}, report, { activateReport: false });
  const delivery = { id, caseId: linked.scoutingCase.id, reportId, clubId: call.clubId, channel: "seniorLoanTrial" as const,
    status: "delivered" as const, agencyFeeTerms: "separateAgreement" as const, deliveredWeek: state.currentWeek, deliveredSeason: state.currentSeason };
  return rememberLoanRecommendation({ ...state, loanRecommendations: [...(state.loanRecommendations ?? []), recommendation],
    finances: { ...state.finances!, seniorScoutingCall: { ...call, nominationId: id } },
    reports: { ...state.reports, [reportId]: linked.report },
    reportDeliveries: { ...state.reportDeliveries, [id]: delivery },
    scoutingCases: { ...linked.scoutingCases, [delivery.caseId]: { ...linked.scoutingCase, deliveryIds: [...new Set([...linked.scoutingCase.deliveryIds, id])] } },
  }, id, independentTrialReceipt(state, call.id, playerId));
}
