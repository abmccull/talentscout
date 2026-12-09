import type { ClubFinancialObligation, GameState, LoanDeal, StoredLoanDeal } from "../core/types";
import { buildLoanWageContributionObligation } from "../finance/clubEconomics";
import { isValidStoredLoanHistory, readStoredLoanDeal } from "./archivedLoanHistory";

function initialWageObligation(deal: LoanDeal, weeklyAmount: number): ClubFinancialObligation {
  return buildLoanWageContributionObligation({
    playerId: deal.playerId,
    creditorClubId: deal.parentClubId,
    weeklyAmount,
    remainingWeeks: 1,
    currentWeek: deal.startWeek,
    currentSeason: deal.startSeason,
  });
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function validWeek(value: unknown): value is number {
  return positiveInteger(value) && value < 1000;
}

function before(season: number, week: number, otherSeason: number, otherWeek: number): boolean {
  return season < otherSeason || (season === otherSeason && week < otherWeek);
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

const closedOutcomes = new Set(["successful", "neutral", "unsuccessful", "buy-option-exercised"]);

/** Reconstruct the original ledger row. The containing loan owns the debtor club. */
export function readArchivedLoanWageContribution(storedDeal: StoredLoanDeal): ClubFinancialObligation | undefined {
  const deal = readStoredLoanDeal(storedDeal);
  const archive = deal.archivedWageContribution;
  if (!Array.isArray(archive) || archive.length !== 4 || archive[0] !== 1 || deal.status !== "completed"
    || !deal.outcome || !closedOutcomes.has(deal.outcome)
    || ![deal.id, deal.playerId, deal.parentClubId, deal.loanClubId].every(validId) || deal.parentClubId === deal.loanClubId
    || !validWeek(deal.startWeek) || !positiveInteger(deal.startSeason)
    || !validWeek(deal.endWeek) || !positiveInteger(deal.endSeason)) return;
  const [, weeklyAmount, settledWeek, settledSeason] = archive;
  if (!positiveInteger(weeklyAmount) || !validWeek(settledWeek) || !positiveInteger(settledSeason)
    || !before(deal.startSeason, deal.startWeek, settledSeason, settledWeek)
    || before(deal.endSeason, deal.endWeek, settledSeason, settledWeek)) return;
  return {
    ...initialWageObligation(deal, weeklyAmount),
    amount: 0,
    remainingWeeks: 0,
    status: "settled",
    lastProcessedWeek: settledWeek,
    lastProcessedSeason: settledSeason,
  };
}

function wageOrigin(clubId: string, obligationId: string): string {
  return JSON.stringify([clubId, obligationId]);
}

type LoanWageArchiveState = Pick<GameState, "clubs" | "loanHistory" | "activeLoans" | "currentSeason" | "currentWeek">;

/** Validate compact obligations without rewriting legacy loans or live accounts. */
export function isValidLoanWageArchiveState(state: LoanWageArchiveState): boolean {
  const { activeLoans, loanHistory } = state;
  if ((activeLoans !== undefined && !Array.isArray(activeLoans)) || !isValidStoredLoanHistory(loanHistory)) return false;
  const active = activeLoans ?? [];
  const invalidRow = (loan: LoanDeal) => loan === null || typeof loan !== "object" || Array.isArray(loan);
  if (active.some((loan) => invalidRow(loan) || loan.archivedWageContribution !== undefined)) return false;
  const history = (loanHistory ?? []).map((loan) => readStoredLoanDeal(loan));
  const archived = history.filter((loan) => loan.archivedWageContribution !== undefined);
  if (archived.length === 0) return true;

  // A settled wage belongs to one dated player/creditor obligation at the
  // borrower. Older careers can reuse a deal ID for a different obligation.
  const knownOrigins = new Map<string, number>();
  for (const loan of [...history, ...active]) {
    const origin = wageOrigin(loan.loanClubId, initialWageObligation(loan, 0).id);
    knownOrigins.set(origin, (knownOrigins.get(origin) ?? 0) + 1);
  }
  for (const loan of archived) {
    const obligation = readArchivedLoanWageContribution(loan);
    if (!obligation || before(state.currentSeason, state.currentWeek, loan.endSeason, loan.endWeek)) return false;

    const origin = wageOrigin(loan.loanClubId, obligation.id);
    const liveObligations = state.clubs[loan.loanClubId]?.financialObligations;
    if (knownOrigins.get(origin) !== 1
      || (liveObligations !== undefined && (!Array.isArray(liveObligations)
        || liveObligations.some((live) => live?.id === obligation.id)))) return false;
  }
  return true;
}

function sameObligation(left: ClubFinancialObligation, right: ClubFinancialObligation | undefined): boolean {
  return Boolean(right && Object.keys(left).length === Object.keys(right).length
    && Object.entries(right).every(([key, value]) => left[key as keyof ClubFinancialObligation] === value));
}

type LoanWageState = Pick<GameState, "clubs" | "loanHistory" | "activeLoans" | "loanRecommendations" | "currentSeason">;

/** Move old settled world-loan wages out of the live liabilities without losing ledger detail. */
export function compactSettledLoanWages(state: LoanWageState): Partial<Pick<LoanWageState, "clubs" | "loanHistory">> {
  const { loanHistory: history } = state;
  if (!history?.length || !state.clubs) return {};
  const cutoff = state.currentSeason - 1;
  const activePlayers = new Set((state.activeLoans ?? []).map((loan) => loan.playerId));
  const authoredLoans = new Set((state.loanRecommendations ?? []).map((recommendation) => recommendation.loanDealId));
  const closedLoanByObligation = new Map<string, number | null>();
  const loanIdCounts = new Map<string, number>();
  for (const [index, row] of history.entries()) {
    const loan = readStoredLoanDeal(row);
    const origin = wageOrigin(loan.loanClubId, initialWageObligation(loan, 0).id);
    closedLoanByObligation.set(origin, closedLoanByObligation.has(origin) ? null : index);
    loanIdCounts.set(loan.id, (loanIdCounts.get(loan.id) ?? 0) + 1);
  }

  let clubs: LoanWageState["clubs"] | undefined;
  let loanHistory: NonNullable<LoanWageState["loanHistory"]> | undefined;
  for (const [clubId, club] of Object.entries(state.clubs)) {
    const obligations = club.financialObligations;
    if (!obligations?.length || club.id !== clubId) continue;
    const obligationIds = new Set(obligations.map((obligation) => obligation.id));
    if (obligationIds.size !== obligations.length || obligations.some((obligation) => !obligation.id)) continue;
    const playersOnLoan = new Set(club.loanedInPlayerIds ?? []);
    const retained = obligations.filter((obligation) => {
      const { weeklyAmount, lastProcessedWeek, lastProcessedSeason } = obligation;
      if (obligation.type !== "loanWageContribution" || obligation.status !== "settled"
        || obligation.amount !== 0 || obligation.remainingWeeks !== 0 || activePlayers.has(obligation.playerId)
        || playersOnLoan.has(obligation.playerId)
        || !positiveInteger(weeklyAmount) || !positiveInteger(lastProcessedWeek)
        || !positiveInteger(lastProcessedSeason) || lastProcessedSeason >= cutoff) return true;

      const index = closedLoanByObligation.get(wageOrigin(clubId, obligation.id));
      if (index == null) return true;
      const loan = history[index];
      if (Array.isArray(loan) || loan.status !== "completed" || !loan.outcome || loan.scoutId || authoredLoans.has(loan.id)
        || loanIdCounts.get(loan.id) !== 1 || loan.archivedWageContribution !== undefined
        || !positiveInteger(loan.endSeason) || !positiveInteger(loan.endWeek) || loan.endSeason >= cutoff
        || loan.endSeason < loan.startSeason || (loan.endSeason === loan.startSeason && loan.endWeek < loan.startWeek)) return true;

      const archived: LoanDeal = { ...loan, archivedWageContribution: [1, weeklyAmount, lastProcessedWeek, lastProcessedSeason] };
      if (!sameObligation(obligation, readArchivedLoanWageContribution(archived))) return true;
      loanHistory ??= [...history];
      loanHistory[index] = archived;
      return false;
    });
    if (retained.length === obligations.length) continue;
    clubs ??= { ...state.clubs };
    clubs[clubId] = { ...club, financialObligations: retained };
  }
  return clubs && loanHistory ? { clubs, loanHistory } : {};
}
