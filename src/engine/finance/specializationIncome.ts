/**
 * Specialization-locked income system.
 *
 * Prevents meta convergence by giving each specialization a 50% bonus to
 * their "native" income source and a 25% penalty to non-native sources.
 *
 * At career tier 3+, each spec unlocks a unique income stream that further
 * differentiates playstyles.
 *
 * All functions are pure — no mutation, no I/O.
 */

import { getFreshReportObservationIds } from "../reports/reportAccountability";
import { normalizeCountryKey } from "@/lib/country";
import { isFinancialPeriodClose } from "../core/annualization";
import type { Scout, FinancialRecord, GameState, Specialization } from "../core/types";

// =============================================================================
// INCOME SOURCE TYPES
// =============================================================================

/**
 * The categories of income a scout can earn beyond base salary.
 * These map to the different ways scouts monetize their work.
 */
export type IncomeSource =
  | "placementFees"     // Youth: placing young players into academies/clubs
  | "reportSales"       // Regional: selling reports on the marketplace
  | "transferBonuses"   // FirstTeam: bonuses from completed transfers
  | "signingFees"       // FirstTeam: fees for recommending signings
  | "consultingFees"    // Data: consulting contracts and analyst reports
  | "salary";           // Base salary (unmodified by spec)

// =============================================================================
// SPEC BONUS/PENALTY CONFIGURATION
// =============================================================================

/**
 * Per-specialization multiplier table.
 * 1.5 = 50% bonus, 0.75 = 25% penalty, 1.0 = neutral.
 */
const SPEC_INCOME_MULTIPLIERS: Record<Specialization, Record<IncomeSource, number>> = {
  youth: {
    placementFees:   1.5,   // Native: 50% bonus
    reportSales:     0.75,  // Penalty: 25% less
    transferBonuses: 1.0,
    signingFees:     1.0,
    consultingFees:  1.0,
    salary:          1.0,
  },
  firstTeam: {
    placementFees:   0.75,  // Penalty: 25% less
    reportSales:     1.0,
    transferBonuses: 1.5,   // Native: 50% bonus
    signingFees:     1.5,   // Native: 50% bonus
    consultingFees:  1.0,
    salary:          1.0,
  },
  regional: {
    placementFees:   1.0,
    reportSales:     1.5,   // Native: 50% bonus (foreign market premium)
    transferBonuses: 0.75,  // Penalty: 25% less
    signingFees:     1.0,
    consultingFees:  1.0,
    salary:          1.0,
  },
  data: {
    placementFees:   0.75,  // Penalty: 25% less
    reportSales:     1.0,
    transferBonuses: 1.0,
    signingFees:     1.0,
    consultingFees:  1.5,   // Native: 50% bonus
    salary:          1.0,
  },
};

// =============================================================================
// TIER 3+ UNIQUE INCOME CONSTANTS
// =============================================================================

/** Youth Scout (Tier 3+): monthly income per academy partnership. Max 3 partnerships. */
const ACADEMY_ADVISORY_INCOME_PER_PARTNER = 500;
const MAX_ACADEMY_PARTNERSHIPS = 3;

/** First Team Scout (Tier 3+): percentage of transfer fee earned as bonus. */
export const TRANSFER_WINDOW_BONUS_RATE = 0.02;

/** Regional Scout (Tier 3+): monthly fee for regional intelligence. */
const REGIONAL_EXPERTISE_FEE = 300;

/** Data Scout (Tier 3+): multiplier on report sale price for predictive reports. */
export const PREDICTIVE_REPORT_MULTIPLIER = 2.0;

/** Data Scout (Tier 3+): base consulting contract income per month at tier 3+. */
const DATA_CONSULTING_BASE = 400;

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Get the income multiplier for a specific income source based on the
 * scout's primary specialization.
 */
export function getIncomeMultiplier(
  specialization: Specialization | undefined,
  source: IncomeSource,
): number {
  return specialization === undefined ? 1 : SPEC_INCOME_MULTIPLIERS[specialization][source];
}

/**
 * Apply the specialization income multiplier to a raw income amount.
 * Returns the adjusted amount.
 */
export function applySpecBonus(
  specialization: Specialization | undefined,
  source: IncomeSource,
  rawAmount: number,
): number {
  const multiplier = getIncomeMultiplier(specialization, source);
  return Math.round(rawAmount * multiplier);
}

/** Tier-three advisory fees require new specialist work during the pay period. */
export function calculateSpecMonthlyBonus(
  scout: Scout,
  finances: FinancialRecord,
  work: Pick<GameState, "reports" | "observations"> | undefined,
  week: number,
  season: number,
  seasonLength: number,
): number {
  if (scout.careerTier < 3 || scout.primarySpecialization === "firstTeam") return 0;
  let firstWeek = week;
  while (firstWeek > 1 && !isFinancialPeriodClose(firstWeek - 1, seasonLength)) firstWeek--;

  if (scout.primarySpecialization === "youth") {
    const partnerships = finances.academyPartnerships ?? 0;
    if (partnerships <= 0) return 0;
    const servedClubs = new Set<string>();
    const registrations = new Set((finances.agencyPlacementAgreements ?? [])
      .filter(agreement => agreement.movementType === "youthSigning")
      .flatMap(agreement => agreement.clauses.find(clause => clause.kind === "registration")?.payments?.map(receipt => receipt.referenceId) ?? []));
    // A placement can settle after payroll on its closing week. Read ledger
    // order back to the previous payroll, including those late settlements.
    const lastPayroll = finances.transactions.findLastIndex(tx => tx.referenceId?.endsWith(":scout-income") === true);
    for (let i = finances.transactions.length - 1; i > lastPayroll; i--) {
      const tx = finances.transactions[i];
      if (lastPayroll < 0 && (tx.season !== season || tx.week < firstWeek)) continue;
      if (tx.amount > 0 && tx.counterpartyId && tx.referenceId
        && (tx.referenceId.startsWith("youth-placement:") || registrations.has(tx.referenceId))) {
        servedClubs.add(tx.counterpartyId);
      }
    }
    return Math.min(partnerships, MAX_ACADEMY_PARTNERSHIPS, servedClubs.size)
      * ACADEMY_ADVISORY_INCOME_PER_PARTNER;
  }

  if (!work) return 0;
  const region = normalizeCountryKey(finances.regionalExpertiseRegion);
  const qualified = Object.values(work.reports).some(report => {
    if (report.scoutId !== scout.id || report.submittedSeason !== season
      || report.submittedWeek < firstWeek || report.submittedWeek > week) return false;

    const observations = (report.evidenceObservationIds ?? []).map(id => work.observations[id])
      .filter(observation => observation && observation.scoutId === scout.id
        && observation.playerId === report.playerId
        && (observation.season < season || (observation.season === season && observation.week <= report.submittedWeek)));
    const previous = report.supersedesReportId ? work.reports[report.supersedesReportId] : undefined;
    return getFreshReportObservationIds(observations, previous).some(id => {
      const observation = work.observations[id];
      if (scout.primarySpecialization === "regional") {
        return !!region && normalizeCountryKey(observation.regionalContext?.countryId) === region;
      }
      return observation.context === "databaseQuery" || observation.context === "statsBriefing"
        || observation.context === "deepVideoAnalysis";
    });
  });
  if (!qualified) return 0;
  return scout.primarySpecialization === "regional" ? REGIONAL_EXPERTISE_FEE : DATA_CONSULTING_BASE;
}

/**
 * Check whether a youth scout can add a new academy partnership.
 */
export function canAddAcademyPartnership(finances: FinancialRecord): boolean {
  return (finances.academyPartnerships ?? 0) < MAX_ACADEMY_PARTNERSHIPS;
}

/**
 * Get the maximum number of academy partnerships.
 */
export function getMaxAcademyPartnerships(): number {
  return MAX_ACADEMY_PARTNERSHIPS;
}

/**
 * Calculate the first-team scout's transfer window bonus for a given fee.
 */
export function calculateTransferBonus(transferFee: number): number {
  return Math.round(transferFee * TRANSFER_WINDOW_BONUS_RATE);
}

/**
 * Get a human-readable description of the specialization's income focus.
 */
export function getSpecIncomeDescription(spec: Specialization): string {
  switch (spec) {
    case "youth":
      return "Bonus on placement fees. Academy advisory income at Tier 3.";
    case "firstTeam":
      return "Earn higher discovery bonuses when a club signs your recommendation.";
    case "regional":
      return "Bonus on marketplace report sales. Regional expertise fees at Tier 3.";
    case "data":
      return "Earn higher consulting fees. Evidence-backed data reports earn advisory fees at Tier 3.";
  }
}

/**
 * Get a short label for the spec's income focus (for UI badges).
 */
export function getSpecIncomeLabel(spec: Specialization): string {
  switch (spec) {
    case "youth":
      return "Placement Fees +50%";
    case "firstTeam":
      return "Transfer Bonuses +50%";
    case "regional":
      return "Report Sales +50%";
    case "data":
      return "Consulting +50%";
  }
}

/**
 * Get the tier 3 unique income label for UI display.
 */
export function getSpecTier3Label(spec: Specialization): string {
  switch (spec) {
    case "youth":
      return "Academy advisory (£500 per partner served this period)";
    case "firstTeam":
      return "Higher discovery bonuses on club signings";
    case "regional":
      return "Regional intelligence (£300 for a qualifying report this period)";
    case "data":
      return "Data advisory (£400 for a qualifying report this period)";
  }
}
