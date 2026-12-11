/**
 * Career path choice — at the tier 1→2 transition, the player chooses between
 * the Club Scout path (employment, salary, bonuses) or the Independent Scout
 * path (freelance, marketplace, agency).
 *
 * All functions are pure: (state) => newState.
 */

import type {
  Scout,
  FinancialRecord,
  CareerPath,
  IndependentTier,
  CareerTier,
  GameState,
  JobOffer,
} from "@/engine/core/types";
import { getSeasonLength } from "@/engine/core/gameDate";
import { createRNG } from "@/engine/rng";
import {
  transitionToClubCareer,
  transitionToIndependentCareer,
} from "./transitions";
import { hasRequiredCoursesForTier } from "./courses";
import { canAcceptJobOffer, generateJobOffersForTier } from "./progression";
import {
  deriveCareerOperatingModel,
  deriveCareerRoleProfile,
  getMinimumClubTrustForRole,
  type CareerRoleProfile,
} from "./roleProfile";
import {
  deriveAgencyStrategicHealth,
  type AgencyStrategicHealth,
} from "../finance/agency";
import { careerPromotionWork, type CareerPromotionPortfolio, type CareerPromotionPortfolioSource } from "./promotionPortfolio";

// ---------------------------------------------------------------------------
// Independent tier requirements
// ---------------------------------------------------------------------------

interface IndependentTierRequirement {
  minReputation: number;
  minBalance: number;
  minReportsSubmitted: number;
  minRetainers?: number;
  minEmployees?: number;
}

const INDEPENDENT_TIER_REQUIREMENTS: Record<IndependentTier, IndependentTierRequirement> = {
  1: { minReputation: 0, minBalance: 0, minReportsSubmitted: 0 },
  2: { minReputation: 20, minBalance: 1000, minReportsSubmitted: 5 },
  3: { minReputation: 40, minBalance: 5000, minReportsSubmitted: 20, minRetainers: 1 },
  4: { minReputation: 60, minBalance: 15000, minReportsSubmitted: 50, minRetainers: 3, minEmployees: 1 },
  5: { minReputation: 80, minBalance: 50000, minReportsSubmitted: 100, minRetainers: 5, minEmployees: 3 },
};

// ---------------------------------------------------------------------------
// Path eligibility
// ---------------------------------------------------------------------------

type ReferencePortfolio = Pick<GameState, "scout" | "reports" | "placementReports" | "alumniRecords" | "playerMovementHistory" | "currentSeason" | "currentWeek">;

/** Prove a reference from the original author's accepted proposal and actual registration.
 * Looking up older v5 records here also preserves references after a later transfer. */
export function getProfessionalPlacementReferences(state: ReferencePortfolio) {
  const players = new Set<string>();
  const clubs = new Set<string>();
  if (state.alumniRecords?.length) {
    const registrations = new Set((state.playerMovementHistory ?? [])
      .filter(movement => movement.type === "youthSigning" && movement.toClubId)
      .map(movement => JSON.stringify([movement.playerId, movement.toClubId, movement.season, movement.week])));
    for (const record of state.alumniRecords) {
      const report = record.originatingReportId && state.reports[record.originatingReportId];
      const pitch = record.placementReportId && state.placementReports[record.placementReportId];
      if (!report || !pitch || pitch.reportId !== report.id || report.scoutId !== state.scout.id || pitch.scoutId !== state.scout.id
        || !record.caseId || pitch.caseId !== record.caseId || report.caseId !== record.caseId
        || report.playerId !== record.playerId || pitch.targetClubId !== record.placedClubId || pitch.clubResponse !== "accepted"
        || players.has(record.playerId)) continue;
      const placementDate = record.placedSeason * 1000 + record.placedWeek;
      if (placementDate > state.currentSeason * 1000 + state.currentWeek ||
        report.submittedSeason * 1000 + report.submittedWeek > placementDate ||
        pitch.season * 1000 + pitch.week > placementDate ||
        !registrations.has(JSON.stringify([record.playerId, record.placedClubId, record.placedSeason, record.placedWeek]))) continue;
      players.add(record.playerId);
      clubs.add(record.placedClubId);
    }
  }
  return { players: players.size, clubs: clubs.size, eligible: players.size >= 3 && clubs.size >= 2 };
}

export function getCareerPathRequirements(scout: Scout, portfolio?: ReferencePortfolio) {
  const tierTwo = INDEPENDENT_TIER_REQUIREMENTS[2];
  const references = scout.careerPathChosen !== true && portfolio?.scout.id === scout.id
    ? getProfessionalPlacementReferences(portfolio)
    : { players: 0, clubs: 0, eligible: false };
  const youthDepth = scout.primarySpecialization === "youth"
    ? { minRegisteredPlayers: 2, minReportsSubmitted: 4 }
    : undefined;
  return {
    references,
    youthDepth,
    minReputation: tierTwo.minReputation,
    minTierTwoBalance: tierTwo.minBalance,
    minChoiceBalance: 500,
    minReportsSubmitted: youthDepth && references.players >= youthDepth.minRegisteredPlayers
      ? youthDepth.minReportsSubmitted
      : tierTwo.minReportsSubmitted,
  };
}

/**
 * Check if the scout meets the requirements to choose the independent path.
 * Called at the tier 1→2 transition point.
 */
export function canChooseIndependentPath(
  scout: Scout,
  finances: FinancialRecord,
  portfolio?: ReferencePortfolio,
): boolean {
  return canChooseCareerPath(scout, finances, portfolio);
}

/**
 * Shared eligibility for the first deliberate career-path commitment.
 * Both options become available from the same body of earned work; the club
 * path must not be an easier hidden default than the independent path.
 */
export function canChooseCareerPath(
  scout: Scout,
  finances: FinancialRecord,
  portfolio?: ReferencePortfolio,
): boolean {
  if (scout.careerPathChosen === true || scout.careerTier < 2) return false;
  const requirements = getCareerPathRequirements(scout, portfolio);
  return (
    (scout.reputation >= requirements.minReputation || requirements.references.eligible) &&
    scout.reportsSubmitted >= requirements.minReportsSubmitted &&
    finances.balance >= requirements.minChoiceBalance
  );
}

// ---------------------------------------------------------------------------
// Path selection
// ---------------------------------------------------------------------------

type ClubPathMarket = Pick<GameState, "clubs" | "currentSeason" | "currentWeek" | "fixtures" | "jobOffers" | "scout" | "seed">
  & Partial<Pick<GameState, "leagues" | "regionalKnowledge">>;

export function getClubPathOpening(state: ClubPathMarket): {
  offer: JobOffer | undefined;
  generatedOffers: JobOffer[];
} {
  const { currentSeason, currentWeek, scout } = state;
  const existing = state.jobOffers.find(
    (offer) => offer.tier === scout.careerTier && canAcceptJobOffer(offer, currentWeek, currentSeason),
  );
  const generatedOffers = existing ? [] : generateJobOffersForTier(
    createRNG(`${state.seed}-career-path-club-s${currentSeason}w${currentWeek}`),
    scout,
    state.clubs,
    currentSeason,
    scout.careerTier,
    getSeasonLength(state.fixtures, currentSeason),
    { leagues: state.leagues, regionalKnowledge: state.regionalKnowledge },
  );
  const opening = existing ?? generatedOffers[0];
  // Initial path choice has no signing payout, including in imported higher-tier careers.
  const offer = opening && opening.tier >= 3 ? { ...opening, signingBonus: 0 } : opening;
  return { offer, generatedOffers };
}

/**
 * Apply the chosen career path to the scout and financial record.
 * Called once when the player makes their choice at tier 1→2.
 */
export function chooseCareerPath(
  scout: Scout,
  finances: FinancialRecord,
  path: CareerPath,
): { scout: Scout; finances: FinancialRecord } {
  const isInitialChoice = scout.careerPathChosen !== true;
  const transition = path === "independent"
    ? transitionToIndependentCareer(scout, finances)
    : transitionToClubCareer(scout, finances);
  return {
    scout: {
      ...transition.scout,
      careerPathChosen: true,
      ...(path === "independent" && isInitialChoice
        ? { independentTier: scout.careerTier }
        : {}),
    },
    finances: {
      ...transition.finances,
      ...(path === "independent" && isInitialChoice
        ? { independentTier: scout.careerTier }
        : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Independent tier advancement
// ---------------------------------------------------------------------------

export type CareerTierAdvancementSource =
  | "performanceReview"
  | "independentMilestone";

export type CareerTierAdvancementBlocker =
  | "maxTier"
  | "careerPath"
  | "activeEmployer"
  | "pathCommitment"
  | "finances"
  | "qualification"
  | "reputation"
  | "balance"
  | "reports"
  | "outcomePortfolio"
  | "retainers"
  | "employees"
  | "rolePressure"
  | "agencyHealth";

export interface CareerTierAdvancementDecision {
  source: CareerTierAdvancementSource;
  currentTier: CareerTier;
  targetTier?: CareerTier;
  eligible: boolean;
  blockers: CareerTierAdvancementBlocker[];
  currentRole: CareerRoleProfile;
  targetRole?: CareerRoleProfile;
  promotionPortfolio?: CareerPromotionPortfolio;
  agencyHealth?: Pick<
    AgencyStrategicHealth,
    "score" | "status" | "seniorAgencyReady" | "promotionBlockers"
  >;
}

export interface CareerTierAdvancementResult {
  scout: Scout;
  finances?: FinancialRecord;
  decision: CareerTierAdvancementDecision;
}

function getAdvancementCurrentTier(
  scout: Scout,
  finances: FinancialRecord | undefined,
  source: CareerTierAdvancementSource,
): CareerTier {
  if (source === "performanceReview") return scout.careerTier;
  // Older saves may contain divergent mirrors after one promotion path wrote
  // only one field. Never demote those saves while reconciling on advancement.
  return Math.max(
    scout.careerTier,
    scout.independentTier ?? 1,
    finances?.independentTier ?? 1,
  ) as CareerTier;
}

/**
 * The canonical career-tier authority. Review promotions and independent
 * business milestones use one qualification gate and one state transition.
 */
export function attemptCareerTierAdvancement(
  scout: Scout,
  finances: FinancialRecord | undefined,
  source: CareerTierAdvancementSource,
  portfolio?: CareerPromotionPortfolioSource,
  options?: { includePromotionReceipts?: boolean },
): CareerTierAdvancementResult {
  const currentTier = getAdvancementCurrentTier(scout, finances, source);
  const currentRole = deriveCareerRoleProfile({ scout, finances, tier: currentTier });
  if (currentTier >= 5) {
    return {
      scout,
      finances,
      decision: {
        source,
        currentTier,
        eligible: false,
        blockers: ["maxTier"],
        currentRole,
      },
    };
  }

  const targetTier = (currentTier + 1) as CareerTier;
  const blockers: CareerTierAdvancementBlocker[] = [];
  const targetOperatingModel = source === "performanceReview"
    ? "club"
    : targetTier >= 3
      ? "agency"
      : "independent";
  const targetRole = deriveCareerRoleProfile({
    scout,
    finances,
    tier: targetTier,
    operatingModel: targetOperatingModel,
  });
  let agencyHealth: CareerTierAdvancementDecision["agencyHealth"];
  const promotionPortfolio = scout.primarySpecialization === "youth" && targetTier >= 3
    ? careerPromotionWork(portfolio?.scout.id === scout.id ? portfolio : undefined, finances, targetTier as 3 | 4 | 5,
      source === "performanceReview" ? scout.currentClubId : undefined,
      options?.includePromotionReceipts && (source !== "performanceReview" || Boolean(scout.currentClubId)))
    : undefined;

  if (!hasRequiredCoursesForTier(
    finances?.completedCourses ?? [],
    targetTier,
  )) {
    blockers.push("qualification");
  }
  if (promotionPortfolio && (promotionPortfolio.points < promotionPortfolio.requiredPoints
    || promotionPortfolio.categories < promotionPortfolio.requiredCategories)) {
    blockers.push("outcomePortfolio");
  }

  if (source === "performanceReview") {
    if (scout.careerPath !== "club") blockers.push("careerPath");
    if (!scout.currentClubId) blockers.push("activeEmployer");
    if (
      scout.employmentContract?.status === "active"
      && scout.clubTrust < getMinimumClubTrustForRole(targetTier)
    ) {
      blockers.push("rolePressure");
    }
  } else {
    if (scout.careerPath !== "independent") blockers.push("careerPath");
    if (!finances) {
      blockers.push("finances");
    } else {
      // Tier 2 is the shared choice threshold. Before the deliberate path
      // decision, no further independent promotion may happen silently.
      if (scout.careerPathChosen !== true && currentTier >= 2) {
        blockers.push("pathCommitment");
      }
      const requirement = INDEPENDENT_TIER_REQUIREMENTS[targetTier as IndependentTier];
      const introductory = targetTier === 2 && scout.careerPathChosen !== true
        ? getCareerPathRequirements(scout, portfolio)
        : undefined;
      if (scout.reputation < requirement.minReputation && !introductory?.references.eligible) {
        blockers.push("reputation");
      }
      if (finances.balance < requirement.minBalance) blockers.push("balance");
      if (!promotionPortfolio && scout.reportsSubmitted < (introductory?.minReportsSubmitted ?? requirement.minReportsSubmitted)) {
        blockers.push("reports");
      }
      if (
        requirement.minRetainers
        && (finances.retainerContracts ?? []).filter((retainer) => retainer.status === "active").length
          < requirement.minRetainers
      ) {
        blockers.push("retainers");
      }
      if (
        requirement.minEmployees
        && (finances.employees ?? []).length < requirement.minEmployees
      ) {
        blockers.push("employees");
      }
      if (
        targetTier >= 4
        && deriveCareerOperatingModel(scout, finances) === "agency"
      ) {
        const health = deriveAgencyStrategicHealth(finances, scout);
        agencyHealth = {
          score: health.score,
          status: health.status,
          seniorAgencyReady: health.seniorAgencyReady,
          promotionBlockers: health.promotionBlockers,
        };
        if (!health.seniorAgencyReady) blockers.push("agencyHealth");
      }
    }
  }

  const decision: CareerTierAdvancementDecision = {
    source,
    currentTier,
    targetTier,
    eligible: blockers.length === 0,
    blockers,
    currentRole,
    targetRole,
    promotionPortfolio,
    agencyHealth,
  };
  if (!decision.eligible) return { scout, finances, decision };

  const independentTier = targetTier as IndependentTier;
  return {
    scout: {
      ...scout,
      careerTier: targetTier,
      ...(source === "independentMilestone"
        ? { independentTier }
        : {}),
    },
    finances: finances
      ? {
          ...finances,
          ...(source === "independentMilestone"
            ? { independentTier }
            : {}),
        }
      : undefined,
    decision,
  };
}

/**
 * Get the requirements for a specific independent tier.
 */
export function getIndependentTierRequirements(
  tier: IndependentTier,
): IndependentTierRequirement {
  return INDEPENDENT_TIER_REQUIREMENTS[tier];
}

/**
 * Check if the scout qualifies for the next independent tier.
 * Returns the next tier number if eligible, or null if not.
 */
export function checkIndependentTierAdvancement(
  scout: Scout,
  finances: FinancialRecord,
  portfolio?: CareerPromotionPortfolioSource,
): IndependentTier | null {
  const result = attemptCareerTierAdvancement(
    scout,
    finances,
    "independentMilestone",
    portfolio,
  );
  return result.decision.eligible
    ? result.decision.targetTier as IndependentTier
    : null;
}

/**
 * Apply independent tier advancement effects.
 */
export function advanceIndependentTier(
  scout: Scout,
  finances: FinancialRecord,
  newTier: IndependentTier,
  portfolio?: CareerPromotionPortfolioSource,
): { scout: Scout; finances: FinancialRecord } {
  const result = attemptCareerTierAdvancement(
    scout,
    finances,
    "independentMilestone",
    portfolio,
  );
  if (!result.decision.eligible || result.decision.targetTier !== newTier) {
    return { scout, finances };
  }
  return { scout: result.scout, finances: result.finances as FinancialRecord };
}
