import type {
  LoanDeal, LoanPerformanceRecord, LoanRecommendation, PackedLoanDeal, PackedLoanPerformance, StoredLoanDeal,
} from "../core/types/transfers";

const requiredFields = [
  "id", "playerId", "parentClubId", "loanClubId", "startWeek", "startSeason", "endWeek", "endSeason",
  "loanFee", "wageContribution", "recallClause", "status", "outcome", "archivedWageContribution",
] as const;
const optionalFields = [
  "buyOptionFee", "agreedPlayingTime", "startCurrentAbility", "monitoringWeeks", "performanceRecord",
] as const;
const loanFields = new Set<PropertyKey>([...requiredFields, ...optionalFields]);
const performanceFields = [
  "appearances", "goals", "assists", "avgRating", "developmentDelta", "parentClubSatisfaction", "loanClubSatisfaction",
] as const;
const settledOutcomes = new Set(["successful", "neutral", "unsuccessful", "buy-option-exercised"]);
const playingTimes = new Set(["key", "regular", "rotation", "prospect"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const positiveInteger = (value: unknown): boolean =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const validWeek = (value: unknown): boolean => positiveInteger(value) && Number(value) < 1000;
const nonnegativeNumber = (value: unknown): boolean =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

function before(season: number, week: number, otherSeason: number, otherWeek: number): boolean {
  return season < otherSeason || (season === otherSeason && week < otherWeek);
}

function validPackedLoanDeal(value: unknown): value is PackedLoanDeal {
  if (!Array.isArray(value) || value.length !== 19 || value[0] !== 1) return false;
  const [,
    id, playerId, parentClubId, loanClubId, startWeek, startSeason, endWeek, endSeason,
    loanFee, wageContribution, recallClause, outcome, wage, buyOptionFee, agreedPlayingTime,
    startCurrentAbility, monitoringWeeks, performance,
  ] = value;
  return [id, playerId, parentClubId, loanClubId].every(isId) && parentClubId !== loanClubId
    && validWeek(startWeek) && positiveInteger(startSeason) && validWeek(endWeek) && positiveInteger(endSeason)
    && nonnegativeNumber(loanFee) && nonnegativeNumber(wageContribution) && wageContribution <= 100
    && typeof recallClause === "boolean" && settledOutcomes.has(outcome)
    && Array.isArray(wage) && wage.length === 4 && wage[0] === 1
    && positiveInteger(wage[1]) && validWeek(wage[2]) && positiveInteger(wage[3])
    && before(startSeason, startWeek, wage[3], wage[2]) && !before(endSeason, endWeek, wage[3], wage[2])
    && (buyOptionFee === null || nonnegativeNumber(buyOptionFee))
    && (agreedPlayingTime === null || playingTimes.has(agreedPlayingTime))
    && (startCurrentAbility === null || Number.isFinite(startCurrentAbility))
    && (monitoringWeeks === null || (Array.isArray(monitoringWeeks) && Array.from(monitoringWeeks).every(isId)))
    && (performance === null || (Array.isArray(performance) && performance.length === performanceFields.length
      && Array.from(performance).every(Number.isFinite)));
}

/** Any tuple requires the newer save envelope, including a malformed tuple. */
export function usesPackedLoanHistory(history: unknown): boolean {
  return Array.isArray(history) && history.some(Array.isArray);
}

/** Inline legacy objects get the same validation as before through their own readers. */
export function isValidStoredLoanHistory(history: unknown): boolean {
  if (history === undefined) return true;
  if (!Array.isArray(history)) return false;
  for (const loan of history) {
    if (!(Array.isArray(loan) ? validPackedLoanDeal(loan) : isRecord(loan))) return false;
  }
  return true;
}

export function storedLoanId(loan: StoredLoanDeal): string {
  return Array.isArray(loan) ? loan[1] : loan.id;
}

function readPackedPerformance(packed: PackedLoanPerformance): LoanPerformanceRecord {
  const [appearances, goals, assists, avgRating, developmentDelta, parentClubSatisfaction, loanClubSatisfaction] = packed;
  return { appearances, goals, assists, avgRating, developmentDelta, parentClubSatisfaction, loanClubSatisfaction };
}

export function readStoredLoanDeal(loan: StoredLoanDeal): LoanDeal;
export function readStoredLoanDeal(loan: StoredLoanDeal | undefined): LoanDeal | undefined;
export function readStoredLoanDeal(loan: StoredLoanDeal | undefined): LoanDeal | undefined {
  if (!Array.isArray(loan)) return loan;
  const [,
    id, playerId, parentClubId, loanClubId, startWeek, startSeason, endWeek, endSeason, loanFee,
    wageContribution, recallClause, outcome, archivedWageContribution, buyOptionFee, agreedPlayingTime,
    startCurrentAbility, monitoringWeeks, performanceRecord,
  ] = loan;
  return {
    id, playerId, parentClubId, loanClubId, startWeek, startSeason, endWeek, endSeason, loanFee, wageContribution,
    recallClause, status: "completed", outcome, archivedWageContribution,
    ...(buyOptionFee !== null && { buyOptionFee }),
    ...(agreedPlayingTime !== null && { agreedPlayingTime }),
    ...(startCurrentAbility !== null && { startCurrentAbility }),
    ...(monitoringWeeks !== null && { monitoringWeeks }),
    ...(performanceRecord !== null && { performanceRecord: readPackedPerformance(performanceRecord) }),
  };
}

function packClosedLoan(loan: LoanDeal): StoredLoanDeal {
  // Live loan terms can own an undefined option. JSON already omits it; explicit null is legacy data.
  if (loan.status !== "completed" || !loan.outcome || !loan.archivedWageContribution
    || !requiredFields.every((field) => Object.hasOwn(loan, field))
    || Reflect.ownKeys(loan).some((field) => !loanFields.has(field))
    || optionalFields.some((field) => Object.hasOwn(loan, field) && loan[field] === null)) return loan;

  const performance = loan.performanceRecord;
  if (performance !== undefined && (!isRecord(performance) || Reflect.ownKeys(performance).length !== performanceFields.length
    || !performanceFields.every((field) => Object.hasOwn(performance, field)))) return loan;
  const packed: PackedLoanDeal = [
    1, loan.id, loan.playerId, loan.parentClubId, loan.loanClubId,
    loan.startWeek, loan.startSeason, loan.endWeek, loan.endSeason, loan.loanFee, loan.wageContribution,
    loan.recallClause, loan.outcome, loan.archivedWageContribution, loan.buyOptionFee ?? null,
    loan.agreedPlayingTime ?? null, loan.startCurrentAbility ?? null, loan.monitoringWeeks ?? null,
    performance ? [
      performance.appearances, performance.goals, performance.assists, performance.avgRating,
      performance.developmentDelta, performance.parentClubSatisfaction, performance.loanClubSatisfaction,
    ] : null,
  ];
  return validPackedLoanDeal(packed) ? packed : loan;
}

/** Preserve every inline and packed row in its original position. */
export function compactArchivedLoanHistory(state: {
  loanHistory?: StoredLoanDeal[];
  loanRecommendations?: LoanRecommendation[];
  currentSeason: number;
}): StoredLoanDeal[] | undefined {
  const { loanHistory, currentSeason } = state;
  if (!loanHistory?.length) return loanHistory;
  const authorship = new Set((state.loanRecommendations ?? []).map((entry) => entry.loanDealId));
  let result: StoredLoanDeal[] | undefined;
  for (let i = 0; i < loanHistory.length; i++) {
    const loan = loanHistory[i];
    if (Array.isArray(loan) || loan.endSeason >= currentSeason - 2 || authorship.has(loan.id)) continue;
    const packed = packClosedLoan(loan);
    if (packed !== loan) {
      result ??= [...loanHistory];
      result[i] = packed;
    }
  }
  return result ?? loanHistory;
}
