import type { GameDate, GameState, ScoutReport, SeasonalDecisionDeadline } from "./types";
import { gameDateOrdinal, gameWeeksBetween } from "./gameDate";
import { calculateMonthlyExpenses, sumOperatingExpenses } from "@/engine/finance/expenses";
import { isLiveEmployerVacancy } from "@/engine/youth/employerVacancy";

const UPCOMING_WEEKS = 2;

function dateNow(state: GameState): GameDate {
  return { season: state.currentSeason, week: state.currentWeek };
}

function inWindow(state: GameState, due: GameDate, exclusive = false): boolean {
  if (!Number.isInteger(due.season) || !Number.isInteger(due.week)) return false;
  const remaining = gameWeeksBetween(state.fixtures, dateNow(state), due);
  return remaining >= (exclusive ? 1 : 0) && remaining <= UPCOMING_WEEKS;
}

export function readSeasonalCaseProgress(state: GameState, report: ScoutReport | undefined) {
  const now = gameDateOrdinal(dateNow(state));
  const filedAt = report && gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek });
  const afterFiling = (date: GameDate) => filedAt !== undefined && gameDateOrdinal(date) >= filedAt && gameDateOrdinal(date) <= now;
  const scoutingCase = report?.caseId ? state.scoutingCases?.[report.caseId] : undefined;
  const ownedCase = scoutingCase && scoutingCase.scoutId === state.scout.id && scoutingCase.playerId === report?.playerId
    ? scoutingCase : undefined;
  const settled = ownedCase?.status === "placed" || ownedCase?.status === "closed";
  const delivered = ownedCase?.deliveryIds?.some(id => {
    const delivery = state.reportDeliveries?.[id];
    if (delivery?.caseId !== ownedCase.id || !report || delivery.reportId !== report.id) return false;
    return afterFiling({ season: delivery.deliveredSeason, week: delivery.deliveredWeek });
  });
  const presented = Boolean(report && Object.values(state.seasonalDecisionMemory ?? {}).some(commitment =>
    (commitment.posture === "present" || commitment.sharedEvidence === true) && commitment.reportId === report.id
    && gameDateOrdinal(commitment) < now));
  return {
    briefId: report?.briefId ?? ownedCase?.briefId,
    disposition: settled ? "settled" as const
      : delivered || presented || (report?.retainerDelivery && afterFiling(report.retainerDelivery)) ? "shared" as const : undefined,
  };
}

export function readSeasonalDeadline(
  state: GameState, briefId: string | undefined, reportCanAct: boolean,
): SeasonalDecisionDeadline | undefined {
  const now = gameDateOrdinal(dateNow(state));
  const deadlines: SeasonalDecisionDeadline[] = [];
  for (const brief of Object.values(state.youthRecruitmentBriefs ?? {})) {
    if (brief.status !== "open") continue;
    const due = { season: brief.expiresSeason, week: brief.expiresWeek };
    const clubName = state.clubs?.[brief.clubId]?.name;
    if (!clubName || !inWindow(state, due, true)) continue;
    if (gameDateOrdinal({ season: brief.createdSeason, week: brief.createdWeek }) > now) continue;
    if (brief.id !== briefId && !isLiveEmployerVacancy(state, brief)) continue;
    deadlines.push({ kind: "vacancy", clubName, due, reportAddressesVacancy: reportCanAct && brief.id === briefId });
  }
  for (const contract of state.finances?.retainerContracts ?? []) {
    if (contract.status !== "active" || contract.nextSettlementWeek === undefined || contract.nextSettlementSeason === undefined) continue;
    const reportsOwed = contract.requiredReportsPerMonth - contract.reportsDeliveredThisMonth;
    const clubName = state.clubs?.[contract.clubId]?.name;
    const due = { season: contract.nextSettlementSeason, week: contract.nextSettlementWeek };
    if (!clubName || !(reportsOwed > 0 && contract.monthlyFee > 0) || !inWindow(state, due)) continue;
    if (contract.startWeek !== undefined && contract.startSeason !== undefined
      && gameDateOrdinal({ season: contract.startSeason, week: contract.startWeek }) > now) continue;
    deadlines.push({ kind: "retainer", clubName, due, reportsOwed, fee: contract.monthlyFee });
  }
  return deadlines.sort((a, b) => gameDateOrdinal(a.due) - gameDateOrdinal(b.due)
    || a.clubName.localeCompare(b.clubName))[0];
}

export function readSeasonalMonthlyCashCosts(state: GameState): number | undefined {
  if (!state.finances || !state.scout.careerTier) return undefined;
  const expenses = calculateMonthlyExpenses(state.scout, state.finances);
  const monthlyCosts = sumOperatingExpenses(expenses) + expenses.loanPayment;
  return Number.isFinite(monthlyCosts) && monthlyCosts > 0 ? Math.round(monthlyCosts) : undefined;
}
