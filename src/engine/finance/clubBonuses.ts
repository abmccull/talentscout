/**
 * Club path enhancements — performance bonuses, signing bonuses, discovery
 * bonuses, and contract negotiation mechanics for scouts on the club path.
 */

import type {
  CareerTier,
  Specialization,
  ConvictionLevel,
  PerformanceReview,
  GameState,
  TransferRecord,
  JobOffer,
  ScoutEmploymentContract,
} from "../core/types";
import { applySpecBonus } from "./specializationIncome";
import {
  deriveRecruitmentOpportunities,
  findCausalRecruitmentOpportunityIn,
} from "../recruitment/recruitmentOpportunities";

// ---------------------------------------------------------------------------
// Performance bonuses
// ---------------------------------------------------------------------------

/**
 * Calculate the performance bonus amount based on review outcome and tier.
 * Only club-path scouts receive performance bonuses.
 */
export function calculatePerformanceBonusAmount(
  review: PerformanceReview,
  careerTier: CareerTier,
  contract?: Pick<
    ScoutEmploymentContract,
    "weeklySalary" | "performanceBonusRate"
  >,
): number {
  if (contract && contract.performanceBonusRate > 0) {
    const outcomeMultiplier: Record<PerformanceReview["outcome"], number> = {
      promoted: 1,
      retained: 0.6,
      warning: 0,
      fired: 0,
    };
    const objectives = review.contractSummary;
    const objectiveCompletion = objectives && objectives.objectivesTotal > 0
      ? objectives.objectivesMet / objectives.objectivesTotal
      : 1;
    return Math.round(
      Math.max(0, contract.weeklySalary)
      * 52
      * Math.max(0, contract.performanceBonusRate)
      * outcomeMultiplier[review.outcome]
      * objectiveCompletion,
    );
  }

  if (careerTier < 2) return 0;

  const baseBonuses: Record<CareerTier, number> = {
    1: 0,
    2: 500,
    3: 2000,
    4: 5000,
    5: 10000,
  };

  const outcomeMultipliers: Record<PerformanceReview["outcome"], number> = {
    promoted: 2.5,
    retained: 1.0,
    warning: 0,
    fired: 0,
  };

  const base = baseBonuses[careerTier];
  const multiplier = outcomeMultipliers[review.outcome];

  return Math.round(base * multiplier);
}

// ---------------------------------------------------------------------------
// Signing bonuses
// ---------------------------------------------------------------------------

/**
 * Calculate the signing bonus for accepting a new job offer.
 * Only available at tier 3+.
 */
export function calculateSigningBonus(offer: Pick<JobOffer, "tier" | "signingBonus">): number {
  if (offer.tier < 3) return 0;
  if (offer.signingBonus !== undefined) return Math.max(0, offer.signingBonus);

  const signingBonuses: Record<CareerTier, number> = {
    1: 0,
    2: 0,
    3: 2000,
    4: 5000,
    5: 10000,
  };

  return signingBonuses[offer.tier];
}

// ---------------------------------------------------------------------------
// Discovery bonuses
// ---------------------------------------------------------------------------

/**
 * Calculate the discovery bonus when a scout's report matches a transferred
 * player. The scout's tier, conviction and specialization determine the bonus.
 */
export function calculateDiscoveryBonus(
  careerTier: CareerTier,
  conviction: ConvictionLevel,
  specialization: Specialization,
): number {
  if (careerTier < 2) return 0;

  // Base bonus by tier
  const baseBonuses: Record<CareerTier, number> = {
    1: 0,
    2: 500,
    3: 1000,
    4: 1500,
    5: 2000,
  };

  // Conviction multiplier
  const convictionMultipliers: Record<ConvictionLevel, number> = {
    note: 0.5,
    recommend: 1.0,
    strongRecommend: 1.5,
    tablePound: 2.0,
  };

  const base = baseBonuses[careerTier];
  const mult = convictionMultipliers[conviction];

  return applySpecBonus(specialization, "transferBonuses", base * mult);
}

// ---------------------------------------------------------------------------
// Department bonus pool (tier 4+)
// ---------------------------------------------------------------------------

/** Credit each player once for a placement or a department signing first validated this season. */
export function countDepartmentSignings(
  state: GameState,
  beforeClassification: readonly TransferRecord[],
  completedSeason: number,
  clubId: string,
): number {
  const creditedPlayers = new Set(
    state.alumniRecords
      .filter(record => record.placedClubId === clubId && record.placedSeason === completedSeason)
      .map(record => record.playerId),
  );
  const previouslyClassified = new Set(
    beforeClassification.filter(record => record.outcome).map(record => record.id),
  );
  const newSuccesses = state.transferRecords.filter(record =>
    record.scoutId === state.scout.id && record.toClubId === clubId &&
    (record.outcome === "hit" || record.outcome === "decent") && !previouslyClassified.has(record.id),
  );
  if (newSuccesses.length) {
    const opportunities = newSuccesses.some(record => !record.recruitmentOpportunityId)
      ? deriveRecruitmentOpportunities(state)
      : [];
    for (const record of newSuccesses) {
      // The same academy placement may later have a mature transfer record.
      const alreadyCreditedPlacement = state.alumniRecords.some(alumnus =>
        alumnus.playerId === record.playerId && alumnus.placedClubId === clubId &&
        alumnus.placedSeason === record.transferSeason && alumnus.placedWeek === record.transferWeek,
      );
      if (alreadyCreditedPlacement) continue;
      const signing = record.recruitmentOpportunityId || findCausalRecruitmentOpportunityIn(opportunities, {
        ...record, week: record.transferWeek, season: record.transferSeason,
      }, record.scoutId);
      if (signing) creditedPlayers.add(record.playerId);
    }
  }
  return creditedPlayers.size;
}

/**
 * Calculate the department bonus pool for head scouts / directors.
 * Based on the number of successful signings from the department.
 */
export function calculateDepartmentBonusPool(
  successfulSignings: number,
  careerTier: CareerTier,
): number {
  if (careerTier < 4) return 0;

  const perSigning: Record<4 | 5, number> = {
    4: 5000,
    5: 10000,
  };

  const tier = careerTier as 4 | 5;
  const maxPool = careerTier === 5 ? 25000 : 15000;

  return Math.min(maxPool, successfulSignings * perSigning[tier]);
}

// ---------------------------------------------------------------------------
// Golden parachute (tier 5)
// ---------------------------------------------------------------------------

/**
 * Calculate the golden parachute payout when a tier 5 scout is fired.
 * Uses the negotiated severance window, capped by time remaining.
 */
export function calculateGoldenParachute(
  salary: number,
  contractRemainingSeasons: number,
  contractedSeveranceWeeks?: number,
): number {
  if (contractRemainingSeasons <= 0) return 0;
  const remainingContractWeeks = contractRemainingSeasons * 52;
  const severanceWeeks = Math.min(
    remainingContractWeeks,
    Math.max(0, contractedSeveranceWeeks ?? Math.min(26, contractRemainingSeasons * 8)),
  );
  return Math.round(severanceWeeks * Math.max(0, salary));
}
