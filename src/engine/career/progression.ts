/**
 * Career progression — performance reviews, job offer generation, reputation
 * management, and accepting offers.
 *
 * All functions are pure: they accept current state and return new state or
 * derived data without mutating their inputs.
 */

import type {
  Scout,
  ScoutReport,
  Club,
  League,
  GameState,
  JobOffer,
  ScoutEmploymentContract,
  PerformanceReview,
  CareerTier,
  ConvictionLevel,
  WonderkidTier,
  NPCScout,
  ManagerRelationship,
  BoardDirective,
} from "@/engine/core/types";
import { RNG } from "@/engine/rng";
import { filterReachableClubs } from "@/engine/world/clubEligibility";
import { getContractTravelAllowance } from "@/engine/world/travel";
import { calculateSigningBonus } from "@/engine/finance/clubBonuses";
import {
  getSeasonEndWindow,
  LEGACY_SEASON_LENGTH_WEEKS,
} from "@/engine/core/gameDate";
import {
  calculateReportAccountabilityMetrics,
  selectLatestReportsByCaseOpenedInRange,
} from "@/engine/reports/reportAccountability";
import { getPhilosophySpecializationAffinity } from "@/engine/world/recruitmentIdentity";
import {
  calculateClubRolePressurePenalty,
  deriveCareerOperatingModel,
  deriveCareerRoleProfile,
  deriveContractObjectivesForRole,
  getCareerRoleTitle,
} from "./roleProfile";

// ---------------------------------------------------------------------------
// Reputation event union
// ---------------------------------------------------------------------------

export type ReputationEvent =
  | { type: "reportSubmitted"; quality: number }
  | { type: "reportValidated"; accuracy: number }
  | {
      type: "successfulSigning";
      convictionLevel: ConvictionLevel;
      playerPerformance: number;
    }
  | { type: "failedSigning"; convictionLevel: ConvictionLevel }
  | { type: "discoveryCredit"; wonderkidTier: WonderkidTier }
  | { type: "tablePoundSuccess" }
  | { type: "tablePoundFailure" }
  | { type: "seasonEnd"; reviewOutcome: PerformanceReview["outcome"] }
  /**
   * A scout places an unsigned youth at a club.
   * Reputation gain scales with conviction level used on the placement report.
   */
  | { type: "youthPlacement"; convictionLevel: ConvictionLevel }
  /** A scout's placed youth makes their first-team debut. */
  | { type: "alumniDebut" }
  /** A scout's placed youth receives a senior international call-up. */
  | { type: "alumniInternational" }
  /** A scout's placed youth is classified as a wonderkid (PA >= 150, CA >= 100). */
  | { type: "alumniWonderkid" };

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Minimum reputation to be eligible for each career tier */
const TIER_REPUTATION_REQUIREMENTS: Record<CareerTier, number> = {
  1: 0,
  2: 25,
  3: 50,
  4: 70,
  5: 85,
};

/** Weekly salary bands (£) per career tier. */
const SALARY_BANDS: Record<CareerTier, { min: number; max: number }> = {
  1: { min: 0,    max: 0 },      // Freelance — no salary
  2: { min: 300,  max: 580 },    // Part-time / regional club scout
  3: { min: 600,  max: 1150 },   // Full-time club scout
  4: { min: 1650, max: 3600 },   // Head of scouting / chief scout
  5: { min: 4200, max: 9500 },   // Director of football / sporting director
};

// ---------------------------------------------------------------------------
// Reputation change deltas
// ---------------------------------------------------------------------------

const SIGNING_SUCCESS_DELTA: Record<ConvictionLevel, number> = {
  note:            1,
  recommend:       3,
  strongRecommend: 5,
  tablePound:      10,
};

const SIGNING_FAILURE_DELTA: Record<ConvictionLevel, number> = {
  note:            -0.5,
  recommend:       -2,
  strongRecommend: -5,
  tablePound:      -15,
};

// WonderkidTier values from the canonical types.ts:
// "generational" | "worldClass" | "qualityPro" | "journeyman"
const DISCOVERY_DELTA: Record<WonderkidTier, number> = {
  journeyman:   2,
  qualityPro:   5,
  worldClass:   15,
  generational: 30,
};

// ---------------------------------------------------------------------------
// Reputation update
// ---------------------------------------------------------------------------

/**
 * Apply a single reputation event and return an updated Scout.
 * Reputation is clamped to [0, 100].
 */
export function updateReputation(scout: Scout, event: ReputationEvent): Scout {
  const delta = event.type === "reportSubmitted"
    ? calculateReportSubmissionDelta(event.quality, scout.reportsSubmitted)
    : calculateReputationDelta(event);
  const newReputation = Math.max(0, Math.min(100, scout.reputation + delta));
  return { ...scout, reputation: newReputation };
}

function calculateReportSubmissionDelta(
  quality: number,
  reportsSubmitted: number,
): number {
  const normalised = Math.max(0, Math.min(100, quality)) / 100;
  // The first five distinct, evidence-backed cases establish baseline
  // professional credibility and make the authored path choice attainable.
  // Once established, report craft remains useful but bounded; delayed
  // accuracy, placements, and discovery outcomes still carry the larger risk.
  return reportsSubmitted < 5 ? 2 : 0.1 + normalised * 0.4;
}

export function getPerformanceReviewReputationChange(
  outcome: PerformanceReview["outcome"],
): number {
  switch (outcome) {
    case "promoted": return 5;
    case "retained": return 2;
    case "warning": return 0;
    case "fired": return -5;
  }
}

function calculateReputationDelta(event: ReputationEvent): number {
  switch (event.type) {
    case "reportSubmitted": {
      return calculateReportSubmissionDelta(event.quality, Number.MAX_SAFE_INTEGER);
    }

    case "reportValidated": {
      // Delayed truth dominates established craft rewards. A 60/100 review is
      // neutral; excellent calls build standing while poor calls carry an
      // equally meaningful downside.
      const accuracy = Math.max(0, Math.min(100, event.accuracy));
      return accuracy >= 60
        ? ((accuracy - 60) / 40) * 3
        : ((accuracy - 60) / 60) * 3;
    }

    case "successfulSigning": {
      const base = SIGNING_SUCCESS_DELTA[event.convictionLevel];
      // playerPerformance 0–100 scales the base by ±25 %
      const perfFactor = (event.playerPerformance - 50) / 200; // -0.25 to +0.25
      return base * (1 + perfFactor);
    }

    case "failedSigning":
      return SIGNING_FAILURE_DELTA[event.convictionLevel];

    case "discoveryCredit":
      return DISCOVERY_DELTA[event.wonderkidTier];

    case "tablePoundSuccess":
      return 5;

    case "tablePoundFailure":
      return -10;

    case "seasonEnd":
      return getPerformanceReviewReputationChange(event.reviewOutcome);

    case "youthPlacement": {
      // Reputation scales with conviction level used on the placement report
      const youthPlacementDelta: Record<ConvictionLevel, number> = {
        note:            2,
        recommend:       3,
        strongRecommend: 5,
        tablePound:      5, // capped at strongRecommend level for placements
      };
      return youthPlacementDelta[event.convictionLevel];
    }

    case "alumniDebut":
      return 8;

    case "alumniInternational":
      return 12;

    case "alumniWonderkid":
      return 20;
  }
}

// ---------------------------------------------------------------------------
// Performance review
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Tier-specific review context
// ---------------------------------------------------------------------------

/**
 * Extra context passed into the performance review for tier 3–5 scouts.
 * All fields are optional; the scorer only uses what is relevant for the tier.
 */
export interface TierReviewContext {
  // Tier 3 — international coverage
  /** Countries from which the scout submitted reports this season. */
  countriesScoutedThisSeason?: string[];
  /** Youth/scouting sub-regions covered this season. */
  regionsScoutedThisSeason?: string[];
  /** Home country of the scout (reports from other countries count as international). */
  homeCountry?: string;

  // Tier 4 — NPC scout management
  /** NPC scouts under the player's management this season. */
  npcScouts?: NPCScout[];
  /** Active manager relationship at end of season. */
  managerRelationship?: ManagerRelationship;
  /** Number of manager directives fulfilled this season. */
  directivesFulfilled?: number;
  /** Total manager directives issued this season. */
  directivesIssued?: number;

  // Tier 5 — board directives
  /** Board directives that were active this season. */
  boardDirectives?: BoardDirective[];
  /** NPC scout reports generated across the whole department. */
  departmentReportCount?: number;
  /** Average NPC report quality across the department, 0–100. */
  departmentAverageQuality?: number;

  // Youth specialist metrics (applies when scout.primarySpecialization === "youth")
  /** Number of unsigned youth discovered this season. */
  unsignedYouthDiscovered?: number;
  /** Number of successful youth placements this season. */
  successfulPlacements?: number;
  /** Number of career-impact alumni milestones achieved this season. */
  alumniMilestonesThisSeason?: number;

  // Shared professional-development / agency pressure loop
  /** Bounded review-point cost derived from unresolved canonical pressures. */
  developmentPressurePenalty?: number;
  /** Player-facing reasons behind the bounded penalty. */
  developmentPressureReasons?: string[];
  /** Youth outcomes that reduced, but did not erase, operational pressure. */
  developmentPayoffOffset?: number;
}

/**
 * Calculate an end-of-season performance review from submitted reports.
 *
 * PerformanceReview shape from types.ts:
 *   { season, reportsSubmitted, averageQuality, successfulRecommendations,
 *     tablePoundsUsed, tablePoundsSuccessful, reputationChange,
 *     outcome: "promoted" | "retained" | "warning" | "fired" }
 *
 * Tiers 3-5 receive additional scoring criteria via the optional
 * `tierContext` parameter. Every tier shares the same accountability-weighted
 * foundation.
 */
export function calculatePerformanceReview(
  scout: Scout,
  reports: ScoutReport[],
  season: number,
  tierContext?: TierReviewContext,
): PerformanceReview {
  const seasonReports = selectLatestReportsByCaseOpenedInRange(
    reports.filter((report) => report.scoutId === scout.id),
    { submittedSeason: season, submittedWeek: Number.MIN_SAFE_INTEGER },
    { submittedSeason: season, submittedWeek: Number.MAX_SAFE_INTEGER },
  );

  const reportsSubmitted = seasonReports.length;

  const averageQuality =
    reportsSubmitted > 0
      ? seasonReports.reduce((sum, r) => sum + r.qualityScore, 0) /
        reportsSubmitted
      : 0;

  // Count table-pound reports
  const tablePoundReports = seasonReports.filter(
    (r) => r.conviction === "tablePound",
  );
  const tablePoundsUsed = tablePoundReports.length;

  // "Successful" table pounds: club acted on it (clubResponse === "signed")
  const tablePoundsSuccessful = tablePoundReports.filter(
    (r) => r.clubResponse === "signed",
  ).length;

  // Successful recommendations: any conviction level where club signed
  const successfulRecommendations = seasonReports.filter(
    (r) => r.clubResponse === "signed",
  ).length;

  // ---------------------------------------------------------------------------
  // Base composite score (tiers 1–2, and foundation for tiers 3–5)
  // Reports:       up to 10 pts
  // Craft:         up to 15 pts
  // Signings:      up to 20 pts
  // Mature accuracy:      up to 35 pts
  // Decision calibration: up to 15 pts
  // Table pounds:          up to 5 pts bonus
  // ---------------------------------------------------------------------------
  const contractObjectives = scout.careerPath === "club"
    ? scout.employmentContract?.objectives
    : undefined;
  const reportsTarget = Math.max(1, contractObjectives?.reportsPerSeason ?? 10);
  const qualityTarget = Math.max(1, contractObjectives?.minimumAverageQuality ?? 75);
  const recommendationsTarget = Math.max(
    1,
    contractObjectives?.successfulRecommendations ?? 3,
  );
  const youthPlacements = scout.primarySpecialization === "youth"
    ? Math.max(0, tierContext?.successfulPlacements ?? 0)
    : 0;
  const youthDiscoveries = scout.primarySpecialization === "youth"
    ? Math.max(0, tierContext?.unsignedYouthDiscovered ?? 0)
    : 0;
  const effectiveRecommendations = successfulRecommendations + youthPlacements;
  const effectiveDeliverables = reportsSubmitted
    + youthPlacements * 2
    + Math.min(2, Math.floor(youthDiscoveries / 2));
  const reportScore = Math.min(10, (effectiveDeliverables / reportsTarget) * 10);
  const qualityScore = Math.min(15, (averageQuality / qualityTarget) * 15);
  const signingScore = Math.min(
    20,
    (effectiveRecommendations / recommendationsTarget) * 20,
  );
  // Evaluate accountability over a rolling 3-season window (allowing 2 seasons
  // for recommendations to mature) so stale Season 1 reports cannot mask
  // much later idle seasons.
  const recentAccountabilityReports = reports.filter(
    (report) =>
      report.scoutId === scout.id
      && (typeof report.submittedSeason !== "number" || report.submittedSeason >= season - 2),
  );
  const accountability = calculateReportAccountabilityMetrics(
    recentAccountabilityReports,
    scout.id,
  );
  // Outcomes need time to mature. Active work receives a deliberately capped
  // provisional baseline: enough for retention, never enough for craft and
  // volume alone to manufacture a promotion.
  const hasCurrentSeasonDeliverables = effectiveDeliverables > 0;
  const provisionalAccuracy = hasCurrentSeasonDeliverables
    ? Math.min(50, reportsSubmitted > 0 ? averageQuality : 50)
    : 0;
  const accuracyBasis = accountability.averageAccuracy ?? provisionalAccuracy;
  const decisionValueBasis = accountability.averageDecisionValue
    ?? (hasCurrentSeasonDeliverables ? 50 : 0);
  const accuracyScore = Math.min(35, (accuracyBasis / 100) * 35);
  const decisionValueScore = Math.min(15, (decisionValueBasis / 100) * 15);
  const tablePoundBonus = tablePoundsSuccessful >= 1 ? 5 : 0;
  let total = reportScore
    + qualityScore
    + signingScore
    + accuracyScore
    + decisionValueScore
    + tablePoundBonus;

  // An active club role carries relationship pressure appropriate to its
  // authority. The same evidence is judged more harshly when a senior scout
  // has lost the trust required to use that authority.
  total += calculateClubRolePressurePenalty(scout);

  // ---------------------------------------------------------------------------
  // Tier 3 — Full-time scout
  // Bonus:   international reports broaden coverage (+up to 10 pts)
  // Penalty: narrow regional coverage with no international work (−up to 10 pts)
  // ---------------------------------------------------------------------------
  if (scout.careerTier >= 3 && tierContext !== undefined) {
    const tierBonus = calculateTier3Bonus(tierContext);
    total += tierBonus;
  }

  // ---------------------------------------------------------------------------
  // Tier 4 — Head Scout
  // Bonus:   NPC management quality and manager satisfaction (+up to 15 pts)
  // ---------------------------------------------------------------------------
  if (scout.careerTier >= 4 && tierContext !== undefined) {
    const tierBonus = calculateTier4Bonus(tierContext);
    total += tierBonus;
  }

  // ---------------------------------------------------------------------------
  // Tier 5 — Director
  // Bonus:   board directive completion and department performance (+up to 20 pts)
  // ---------------------------------------------------------------------------
  if (scout.careerTier >= 5 && tierContext !== undefined) {
    const tierBonus = calculateTier5Bonus(tierContext);
    total += tierBonus;
  }

  // ---------------------------------------------------------------------------
  // Youth Specialist — additional scoring for youth scouting activity
  // Only applies when the scout's primary specialization is "youth".
  // Bonus:   unsigned youth discovered (+up to 10 pts, 1 pt each, max 10)
  //          successful placements    (+up to 10 pts, 5 pts each, max 10)
  //          alumni milestones        (+up to 5 pts,  2.5 pts each, max 5)
  // ---------------------------------------------------------------------------
  if (scout.primarySpecialization === "youth" && tierContext !== undefined) {
    const youthBonus = calculateYouthSpecialistBonus(tierContext);
    total += youthBonus;
  }

  const developmentPressurePenalty = Math.max(
    0,
    Math.min(12, Math.round(tierContext?.developmentPressurePenalty ?? 0)),
  );
  total -= developmentPressurePenalty;

  // Employed club scouts must show real current-season output: zero deliverables in
  // a full season cannot be retained, and severe under-delivery caps at warning.
  // For Youth Specialists, completed youth placements and discoveries count toward
  // seasonal delivery so high-impact academy placements are never penalized as idle.
  const isEmployedClubScout = scout.careerPath === "club" && Boolean(scout.currentClubId);
  if (isEmployedClubScout) {
    const minimumDeliveryFloor = Math.max(1, Math.ceil(reportsTarget * 0.35));
    if (effectiveDeliverables === 0) {
      total = Math.min(total, 25);
    } else if (effectiveDeliverables < minimumDeliveryFloor && youthPlacements === 0) {
      total = Math.min(total, 50);
    }
  }

  // Cap total to 100 so stacking tier bonuses does not trivialise the outcome
  total = Math.max(0, Math.min(100, total));

  const outcome =
    total >= 85 ? "promoted" :
    total >= 55 ? "retained" :
    total >= 30 ? "warning" :
    "fired";

  const reputationChange = getPerformanceReviewReputationChange(outcome);

  return {
    season,
    reportsSubmitted,
    averageQuality: Math.round(averageQuality),
    successfulRecommendations,
    tablePoundsUsed,
    tablePoundsSuccessful,
    reputationChange,
    outcome,
    contractSummary: contractObjectives
      ? {
          objectivesMet: [
            effectiveDeliverables >= reportsTarget,
            averageQuality >= qualityTarget,
            effectiveRecommendations >= recommendationsTarget,
          ].filter(Boolean).length,
          objectivesTotal: 3,
          reportsTarget,
          qualityTarget,
          recommendationsTarget,
        }
      : undefined,
    coverageSummary: tierContext !== undefined
      ? {
          countriesScouted: new Set(
            tierContext.countriesScoutedThisSeason ?? [],
          ).size,
          regionsScouted: new Set(
            tierContext.regionsScoutedThisSeason ?? [],
          ).size,
          internationalCountriesScouted: new Set(
            (tierContext.countriesScoutedThisSeason ?? []).filter(
              (country) =>
                !tierContext.homeCountry || country !== tierContext.homeCountry,
            ),
          ).size,
        }
      : undefined,
    youthSummary:
      scout.primarySpecialization === "youth" && tierContext !== undefined
        ? {
            unsignedYouthDiscovered:
              tierContext.unsignedYouthDiscovered ?? 0,
            successfulPlacements: tierContext.successfulPlacements ?? 0,
            alumniMilestones:
              tierContext.alumniMilestonesThisSeason ?? 0,
          }
        : undefined,
    developmentSummary: developmentPressurePenalty > 0
      ? {
          pressurePenalty: developmentPressurePenalty,
          youthPayoffOffset: Math.max(
            0,
            Math.round(tierContext?.developmentPayoffOffset ?? 0),
          ),
          reasons: [...new Set(tierContext?.developmentPressureReasons ?? [])].slice(0, 3),
        }
      : undefined,
  };
}

// ---------------------------------------------------------------------------
// Tier 3 scoring helper
// ---------------------------------------------------------------------------

/**
 * Returns a score modifier in the range [−10, +10] for tier 3 scouts.
 *
 * International coverage is rewarded because full-time scouts are expected to
 * broaden their scouting network beyond the domestic market.
 *
 * Scoring:
 *  - +2 pts per country beyond the home country (capped at +10)
 *  - −5 pts if every report came from a single country (narrow coverage)
 *  - An additional −5 pts if that single country is also the home country
 */
function calculateTier3Bonus(ctx: TierReviewContext): number {
  const countries = ctx.countriesScoutedThisSeason ?? [];
  const regions = ctx.regionsScoutedThisSeason ?? [];
  const home      = ctx.homeCountry ?? "";

  if (countries.length === 0 && regions.length === 0) return 0;

  const uniqueCountries     = new Set(countries);
  const uniqueRegions       = new Set(regions);
  const internationalCount  = home
    ? [...uniqueCountries].filter((c) => c !== home).length
    : uniqueCountries.size;

  // Bonus for international breadth
  const bonus = Math.min(10, internationalCount * 2);

  // Penalty for overly narrow coverage
  let penalty = 0;
  if (uniqueCountries.size === 1) {
    penalty = 5;
    if (home && uniqueCountries.has(home)) {
      penalty = 10; // Entirely domestic-only at full-time level is worse
    }

    const regionalBreadthRelief = Math.max(0, uniqueRegions.size - 1) * 2;
    penalty = Math.max(0, penalty - Math.min(penalty, regionalBreadthRelief));
  }

  return bonus - penalty;
}

// ---------------------------------------------------------------------------
// Tier 4 scoring helper
// ---------------------------------------------------------------------------

/**
 * Returns a score modifier in the range [0, +15] for tier 4 (Head Scout) scouts.
 *
 * Head scouts are judged on how well they manage their NPC scout network and
 * maintain their relationship with the club manager.
 *
 * Scoring:
 *  - NPC management (up to 8 pts): average NPC morale and report output
 *  - Manager satisfaction (up to 7 pts): trust level and directive fulfilment
 */
function calculateTier4Bonus(ctx: TierReviewContext): number {
  let npcScore = 0;
  const npcScouts = ctx.npcScouts ?? [];

  if (npcScouts.length > 0) {
    // Average morale across managed scouts (1–10 scale)
    const avgMorale =
      npcScouts.reduce((sum, n) => sum + n.morale, 0) / npcScouts.length;
    // Average report output (target = 5 reports each)
    const avgReports =
      npcScouts.reduce((sum, n) => sum + n.reportsSubmitted, 0) / npcScouts.length;

    // Morale contributes up to 4 pts (10/10 morale → 4 pts)
    const moraleScore  = Math.min(4, (avgMorale / 10) * 4);
    // Report volume contributes up to 4 pts (5+ reports per NPC → 4 pts)
    const reportVolume = Math.min(4, (avgReports / 5) * 4);
    npcScore = moraleScore + reportVolume;
  }

  let managerScore = 0;
  const rel = ctx.managerRelationship;
  if (rel !== undefined) {
    // Trust level (0–100) contributes up to 4 pts
    const trustScore = Math.min(4, (rel.trust / 100) * 4);

    // Directive fulfilment rate contributes up to 3 pts
    const issued    = ctx.directivesIssued ?? 0;
    const fulfilled = ctx.directivesFulfilled ?? 0;
    const fulfilRate = issued > 0 ? fulfilled / issued : 0;
    const directiveScore = Math.min(3, fulfilRate * 3);

    managerScore = trustScore + directiveScore;
  }

  return npcScore + managerScore;
}

// ---------------------------------------------------------------------------
// Tier 5 scoring helper
// ---------------------------------------------------------------------------

/**
 * Returns a score modifier in the range [−10, +20] for tier 5 (Director) scouts.
 *
 * Directors are accountable for department-wide outcomes and board mandate delivery.
 *
 * Scoring:
 *  - Board directive completion (up to 12 pts, −10 pts for failures)
 *  - Department performance — NPC report volume and quality (up to 8 pts)
 */
function calculateTier5Bonus(ctx: TierReviewContext): number {
  let boardScore = 0;
  const directives = ctx.boardDirectives ?? [];

  if (directives.length > 0) {
    const completed = directives.filter((d) => d.completed).length;
    const failed    = directives.filter((d) => !d.completed).length;

    // Each completed directive: proportional share of the 12-pt pool
    const completionRate = completed / directives.length;
    const completionBonus = Math.round(completionRate * 12);

    // Each failed directive applies its own reputation penalty, scaled to
    // a score impact: sum the penalty fields and scale to ≤10 pts deduction
    const totalPenaltyField = directives
      .filter((d) => !d.completed)
      .reduce((sum, d) => sum + d.penaltyReputation, 0);
    const failurePenalty = failed > 0
      ? Math.min(10, Math.round(totalPenaltyField / 5))
      : 0;

    boardScore = completionBonus - failurePenalty;
  }

  let departmentScore = 0;
  const deptCount   = ctx.departmentReportCount ?? 0;
  const deptQuality = ctx.departmentAverageQuality ?? 0;

  // Department report count: target = 20 reports across NPC scouts (4 pts)
  const volumeScore  = Math.min(4, (deptCount / 20) * 4);
  // Department quality: target = avg quality 70 (4 pts)
  const qualScore    = Math.min(4, (deptQuality / 70) * 4);
  departmentScore    = volumeScore + qualScore;

  return boardScore + departmentScore;
}

// ---------------------------------------------------------------------------
// Youth specialist scoring helper
// ---------------------------------------------------------------------------

/**
 * Returns a score modifier in the range [0, +25] for youth specialist scouts.
 *
 * Youth scouts are judged on their unsigned youth discovery and placement
 * activity, and on the career progress of their placed alumni.
 *
 * Scoring:
 *  - Unsigned youth discovered: +1 pt each, max +10 pts
 *  - Successful placements:     +5 pts each, max +10 pts
 *  - Career-impact alumni milestones: +2.5 pts each, max +5 pts
 */
function calculateYouthSpecialistBonus(ctx: TierReviewContext): number {
  const discovered  = ctx.unsignedYouthDiscovered ?? 0;
  const placements  = ctx.successfulPlacements ?? 0;
  const milestones  = ctx.alumniMilestonesThisSeason ?? 0;

  const discoveryScore  = Math.min(10, discovered * 1);
  const placementScore  = Math.min(10, placements * 5);
  const milestoneScore  = Math.min(5,  milestones * 2.5);

  return discoveryScore + placementScore + milestoneScore;
}

// ---------------------------------------------------------------------------
// Job offer generation
// ---------------------------------------------------------------------------

/**
 * Generate plausible job offers for a scout at end-of-season or when their
 * reputation crosses a tier threshold.
 *
 * For tiers 3-5, philosophy alignment is preferred but not required — the
 * pool falls back to any club in the reputation band when an aligned-only
 * search returns nothing. Tier 4+ scouts receive a minimum of 1 offer even if
 * no perfectly-aligned club exists, reflecting the narrower market at the top.
 */
export interface JobOfferMarketOptions {
  leagues?: Record<string, League>;
  regionalKnowledge?: GameState["regionalKnowledge"];
}

export function generateJobOffers(
  rng: RNG,
  scout: Scout,
  clubs: Record<string, Club>,
  season: number,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
  options?: JobOfferMarketOptions,
): JobOffer[] {
  const targetTier = determineTargetTier(scout);
  if (targetTier === null) return [];

  return generateJobOffersForTier(
    rng,
    scout,
    clubs,
    season,
    targetTier,
    seasonLength,
    options,
  );
}

/**
 * Generate openings for an explicitly selected tier.
 *
 * The normal offer market targets the next tier. The first club-path choice is
 * different: the player has already earned their current tier through work and
 * is choosing an employer at that level, so it needs a current-tier opening.
 */
export function generateJobOffersForTier(
  rng: RNG,
  scout: Scout,
  clubs: Record<string, Club>,
  season: number,
  targetTier: CareerTier,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
  options?: JobOfferMarketOptions,
): JobOffer[] {
  const offers: JobOffer[] = [];

  // Try aligned clubs first; a real career choice must not disappear because
  // a generated world lacks an exact philosophy match in a narrow tier band.
  let candidateClubs = filterCandidateClubs(clubs, scout, targetTier, true, options);
  if (candidateClubs.length === 0) {
    candidateClubs = filterCandidateClubs(clubs, scout, targetTier, false, options);
  }
  if (candidateClubs.length === 0) return offers;

  // Offer count:
  //   Tier 1-2: 1–3 offers scaled by reputation
  //   Tier 3:   1–2 offers (smaller market)
  //   Tier 4-5: exactly 1 offer (very limited openings at the top)
  const offerCount =
    targetTier >= 4 ? 1 :
    targetTier === 3 ? rng.nextInt(1, 2) :
    rng.nextInt(1, Math.max(1, Math.ceil(scout.reputation / 30)));

  const shuffled = rng.shuffle(candidateClubs).slice(0, offerCount);

  for (const club of shuffled) {
    offers.push(buildJobOffer(
      rng,
      club,
      scout,
      targetTier,
      season,
      seasonLength,
    ));
  }

  return offers;
}

function determineTargetTier(scout: Scout): CareerTier | null {
  const nextTier = (scout.careerTier + 1) as CareerTier;
  if (nextTier > 5) return null;

  const required = TIER_REPUTATION_REQUIREMENTS[nextTier];
  if (scout.reputation < required) return null;

  return nextTier;
}

const CLUB_REPUTATION_WINDOWS: Record<CareerTier, readonly [number, number]> = {
  1: [0, 32], 2: [22, 52], 3: [42, 72], 4: [62, 88], 5: [78, 100],
};

/**
 * Filter clubs to candidates for a job offer.
 *
 * @param requirePhilosophyAlignment - When true only returns clubs whose
 *   scouting philosophy aligns with the scout's specialization. When false,
 *   returns any club in the reputation band (fallback for higher tiers).
 */
function filterCandidateClubs(
  clubs: Record<string, Club>,
  scout: Scout,
  targetTier: CareerTier,
  requirePhilosophyAlignment: boolean,
  options?: JobOfferMarketOptions,
): Club[] {
  const [repMin, repMax] = CLUB_REPUTATION_WINDOWS[targetTier];
  const reachable = filterReachableClubs(Object.values(clubs), {
    scout: { ...scout, careerTier: targetTier },
    leagues: options?.leagues,
    regionalKnowledge: options?.regionalKnowledge,
    context: "job",
  });
  return reachable.filter((club) => {
    if (club.reputation < repMin || club.reputation > repMax) return false;

    if (!requirePhilosophyAlignment) return true;

    const affinitySpecs = getPhilosophySpecializationAffinity(club.scoutingPhilosophy);
    return affinitySpecs.includes(scout.primarySpecialization);
  });
}

function buildJobOffer(
  rng: RNG,
  club: Club,
  scout: Scout,
  tier: CareerTier,
  season: number,
  seasonLength: number,
): JobOffer {
  const band = SALARY_BANDS[tier];

  // Base salary within the band
  const baseSalary = tier === 1 ? 0 : rng.nextInt(band.min, band.max);

  // Reputation premium: higher rep → up to 20 % bonus within the band
  const repPremium =
    Math.round(((scout.reputation - 25) / 75) * (band.max - band.min) * 0.2);
  const sourceOperatingModel = deriveCareerOperatingModel(scout);
  const sourceLeverage = sourceOperatingModel === "agency"
    ? 1.08
    : sourceOperatingModel === "independent"
      ? 1.03
      : 1 + Math.max(0, Math.min(100, scout.clubTrust) - 50) / 1_000;
  const salary = Math.min(
    band.max,
    Math.round((baseSalary + Math.max(0, repPremium)) * sourceLeverage),
  );

  const roleProfile = deriveCareerRoleProfile({
    scout,
    club,
    tier,
    operatingModel: "club",
  });
  const contractLength = rng.nextInt(1, 3);
  const expiryWindow = getSeasonEndWindow(seasonLength, 4);
  const expiresWeek = rng.nextInt(expiryWindow.startWeek, expiryWindow.endWeek);

  return {
    id: `offer_${club.id}_s${season}_${rng.nextInt(1000, 9999)}`,
    clubId: club.id,
    tier,
    role: roleProfile.title,
    salary,
    contractLength,
    objectives: deriveContractObjectivesForRole({
      specialization: scout.primarySpecialization,
      tier,
      club,
    }),
    signingBonus: calculateSigningBonus({ tier }),
    performanceBonusRate: 0.05 + tier * 0.02,
    severanceWeeks: tier >= 5 ? 16 : tier >= 4 ? 10 : 4,
    educationBudget: tier * 750,
    travelBudget: getContractTravelAllowance(tier),
    expiresWeek,
  };
}

/** Create a transparent renewal package when the current agreement is due. */
export function generateContractRenewalOffer(
  rng: RNG,
  scout: Scout,
  club: Club | undefined,
  review: PerformanceReview,
  season: number,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): JobOffer | null {
  if (
    !club
    || scout.careerPath !== "club"
    || scout.currentClubId !== club.id
    || review.outcome === "fired"
    || (scout.contractEndSeason ?? Number.POSITIVE_INFINITY) > season
  ) return null;

  if (review.outcome === "warning" && rng.chance(0.45)) return null;
  const performanceMultiplier = review.outcome === "promoted"
    ? 1.15
    : review.outcome === "retained"
      ? 1.07
      : 0.96;
  const trustMultiplier = 0.96 + Math.max(0, Math.min(100, scout.clubTrust)) / 1_000;
  const salary = Math.max(
    SALARY_BANDS[scout.careerTier].min,
    Math.min(
      SALARY_BANDS[scout.careerTier].max,
      Math.round(scout.salary * performanceMultiplier * trustMultiplier),
    ),
  );
  const expiresWeek = Math.min(4, Math.max(2, seasonLength));
  const contractLength = review.outcome === "warning" ? 1 : rng.nextInt(1, 3);
  const currentObjectives = scout.employmentContract?.objectives;

  return {
    id: `renewal_${club.id}_s${season}_${rng.nextInt(1000, 9999)}`,
    clubId: club.id,
    tier: scout.careerTier,
    role: scout.employmentContract?.role
      ?? getCareerRoleTitle(
        scout.primarySpecialization,
        scout.careerTier,
        "club",
      ),
    salary,
    contractLength,
    territory: scout.employmentContract?.territory,
    objectives: deriveContractObjectivesForRole({
      specialization: scout.primarySpecialization,
      tier: scout.careerTier,
      club,
      currentObjectives,
      reviewOutcome: review.outcome,
    }),
    signingBonus: 0,
    performanceBonusRate: Math.min(
      0.2,
      (scout.employmentContract?.performanceBonusRate ?? 0.05) + 0.01,
    ),
    severanceWeeks: scout.employmentContract?.severanceWeeks ?? 4,
    educationBudget: Math.round(
      (scout.employmentContract?.educationBudget ?? scout.careerTier * 750) * 1.1,
    ),
    renewalOfContractId: scout.employmentContract?.id
      ?? `legacy-contract:${club.id}:s${scout.contractEndSeason ?? season}`,
    travelBudget: getContractTravelAllowance(scout.careerTier),
    expiresWeek,
  };
}

// ---------------------------------------------------------------------------
// Accept job offer
// ---------------------------------------------------------------------------

/** A pending offer remains actionable through the end of its expiry week. */
export function canAcceptJobOffer(
  offer: JobOffer,
  currentWeek: number,
  currentSeason?: number,
): boolean {
  const generatedSeason = getGeneratedJobOfferSeason(offer);
  if (
    currentSeason !== undefined &&
    generatedSeason !== undefined &&
    generatedSeason < currentSeason
  ) {
    return false;
  }
  return currentWeek <= offer.expiresWeek;
}

function getGeneratedJobOfferSeason(offer: JobOffer): number | undefined {
  const match = offer.id.match(/_s(\d+)_\d+$/);
  if (!match) return undefined;
  const season = Number.parseInt(match[1], 10);
  return Number.isFinite(season) ? season : undefined;
}

/**
 * Resolve offers whose deadline is consumed by advancing the current week.
 * Returning both collections lets the store close matching action messages.
 */
export function expireJobOffersAtWeekEnd(
  offers: JobOffer[],
  currentWeek: number,
  currentSeason?: number,
): { active: JobOffer[]; expired: JobOffer[] } {
  const active: JobOffer[] = [];
  const expired: JobOffer[] = [];

  for (const offer of offers) {
    const generatedSeason = getGeneratedJobOfferSeason(offer);
    const isFromPriorSeason =
      currentSeason !== undefined &&
      generatedSeason !== undefined &&
      generatedSeason < currentSeason;
    if (isFromPriorSeason || offer.expiresWeek <= currentWeek) expired.push(offer);
    else active.push(offer);
  }

  return { active, expired };
}

/** Resolve the same contract for a preview and for acceptance, including legacy offer defaults. */
export function buildEmploymentContract(
  scout: Pick<Scout, "primarySpecialization">,
  offer: JobOffer,
  currentSeason: number,
): ScoutEmploymentContract {
  return {
    id: offer.renewalOfContractId ?? `scout-contract:${offer.id}`,
    clubId: offer.clubId,
    role: offer.role,
    tier: offer.tier,
    weeklySalary: offer.salary,
    startSeason: currentSeason,
    endSeason: currentSeason + Math.max(1, offer.contractLength),
    status: "active",
    objectives: offer.objectives ?? deriveContractObjectivesForRole({
      specialization: scout.primarySpecialization,
      tier: offer.tier,
    }),
    signingBonus: calculateSigningBonus(offer),
    performanceBonusRate: offer.performanceBonusRate ?? 0.05,
    severanceWeeks: offer.severanceWeeks ?? 4,
    educationBudget: offer.educationBudget ?? 0,
    travelBudget: offer.travelBudget ?? getContractTravelAllowance(offer.tier),
    territory: offer.territory,
  };
}

/**
 * Apply an accepted job offer to the scout and return the updated Scout.
 * Does not mutate the input.
 */
export function acceptJobOffer(scout: Scout, offer: JobOffer, currentSeason: number): Scout {
  const contract = buildEmploymentContract(scout, offer, currentSeason);
  return {
    ...scout,
    careerPath: "club",
    careerPathChosen: true,
    independentTier: undefined,
    careerTier: offer.tier,
    currentClubId: offer.clubId,
    contractEndSeason: contract.endSeason,
    salary: contract.weeklySalary,
    employmentContract: contract,
    clubTrust: 50, // Start with neutral trust at a new employer
  };
}

/**
 * End club employment without erasing the career that produced it.
 * Lifetime counters, reputation, skills, discoveries, and XP are deliberately
 * retained; only fields that assert an active employer relationship are reset.
 */
export function endClubEmployment(scout: Scout): Scout {
  return {
    ...scout,
    careerPath: "independent",
    careerPathChosen: true,
    independentTier: 1,
    currentClubId: undefined,
    contractEndSeason: undefined,
    salary: 0,
    employmentContract: scout.employmentContract
      ? { ...scout.employmentContract, status: "terminated" }
      : undefined,
    clubTrust: 0,
    managerRelationship: undefined,
    boardDirectives: [],
  };
}
