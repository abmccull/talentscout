import { recruitOpeningLoans } from "@/engine/freeAgents/openingLoans";
import { readSeasonRatings } from "@/engine/players/seasonRatings";
import { repairCompetitiveRosterGaps } from "@/engine/freeAgents/emergencyRestock";
import { findArchivedClubSeason, findArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import type {
  DiscoveryRecord,
  GameState,
  InboxMessage,
  Player,
  ScoutReport,
} from "@/engine/core/types";
import { careerDate, closeReputationSeason, reconcileReputation, recordReputationChange } from "@/engine/career/reputationJournal";
import { getSeasonLength } from "@/engine/core/gameLoop";
import { getDifficultyModifiers } from "@/engine/core/difficulty";
import { generateSeasonAwardsData } from "@/engine/core/seasonAwards";
import { generateSeasonEvents } from "@/engine/core/seasonEvents";
import { rollWorldShock } from "@/engine/world/worldShocks";
import {
  getCurrentTransferWindow,
  initializeTransferWindows,
  isTransferWindowOpen,
} from "@/engine/core/transferWindow";
import { createRNG } from "@/engine/rng";
import {
  calculatePerformanceReview,
  generateContractRenewalOffer,
  generateJobOffers,
  getPerformanceReviewReputationChange,
  updateReputation,
  type TierReviewContext,
} from "@/engine/career/progression";
import { countDepartmentSignings } from "@/engine/finance/clubBonuses";
import { deriveSeasonReviewMetrics } from "@/engine/career/seasonReviewContext";
import {
  deriveYouthSeasonCaseReview,
  formatYouthSeasonReviewBody,
} from "@/engine/youth/youthSeasonReview";
import {
  attemptCareerTierAdvancement,
  generateBoardDirectives,
  projectDevelopmentPressureForState,
  processSeasonDiscoveries,
} from "@/engine/career";
import { applyCareerPathTransition } from "@/engine/career/transitions";
import {
  isCareerRecoveryBlockingOffers,
  openCareerSetback,
} from "@/engine/career/recovery";
import {
  applyScoutAccountability,
  generateDirectives,
  updateTransferRecords,
} from "@/engine/firstTeam";
import { generateBoardProfile } from "@/engine/firstTeam/boardAI";
import { hasDeliveredTransferReport } from "@/engine/firstTeam/transferTracker";
import { industryAwardEvidence } from "@/engine/finance/awards";
import {
  calculateDepartmentBonusPool,
  calculateGoldenParachute,
  calculatePerformanceBonusAmount,
  processAnnualAwards,
  reapproveAnnualClubEconomics,
} from "@/engine/finance";
import { generateAnalystCandidate, resolvePredictions } from "@/engine/data";
import {
  calculateReportAccountabilityMetrics,
  isReportOutcomeValidatable,
  REPORT_VALIDATION_HORIZON_SEASONS,
  selectMatureReportCasesForValidation,
  selectLatestReportsByCase,
  selectLatestReportsByCaseOpenedInRange,
} from "@/engine/reports/reportAccountability";
import { trackAttributeAccuracy, trackPostTransfer, type ReportSeasonPerformance } from "@/engine/reports/reporting";
import { ensureSeasonFixtures } from "@/engine/world/fixtures";
import {
  generateAcademyIntake,
  limitAcademyIntakeToClubCapacity,
} from "@/engine/youth/generation";
import { generateSeasonTournaments } from "@/engine/youth";
import { getRegionalYouthCountries } from "@/engine/youth/regionalIntake";
import { evaluateMatureGutFeelings } from "@/engine/youth/gutFeeling";
import { getSecondaryCountries } from "@/data";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerDisplayName, resolvePlayerEntity } from "@/lib/playerResolution";
import { starsToAbility } from "@/engine/scout/starRating";
import {
  createCareerChronologyState,
  getFinalChapterEligibility,
  processCareerSeasonRollover,
  recordCareerTierReached,
} from "@/engine/career/chronology";
import { selectLateCareerDilemma } from "@/engine/career/lateCareerDilemmas";
import {
  getSeenLateCareerDilemmaIds,
  offerLateCareerDilemma,
} from "@/engine/career/lateCareerDilemmaMaterializer";
import { getManagerStakeholderRef } from "@/engine/consequences/stakeholderProfiles";

export interface WeeklySeasonRolloverInput {
  state: GameState;
  beforeTick: GameState;
  sourceState: GameState;
  endOfSeasonTriggered: boolean;
  predictionAccuracyBonus: number;
}

export interface WeeklySeasonRolloverResult {
  state: GameState;
  terminal?: "ironman-fired";
}

function synchronizeDiscoveryAccuracyWithReports(
  discoveries: DiscoveryRecord[],
  reports: Record<string, ScoutReport>,
): DiscoveryRecord[] {
  const ratingsByPlayerId = new Map<string, number[]>();
  const validatedReports = selectLatestReportsByCase(
    Object.values(reports).filter((report) => report.attributeAccuracyRating !== undefined),
  );
  for (const report of validatedReports) {
    if (report.attributeAccuracyRating === undefined) continue;
    const ratings = ratingsByPlayerId.get(report.playerId) ?? [];
    ratings.push(report.attributeAccuracyRating);
    ratingsByPlayerId.set(report.playerId, ratings);
  }
  return discoveries.map((discovery) => {
    const ratings = ratingsByPlayerId.get(discovery.playerId);
    return {
      ...discovery,
      predictionAccuracy: ratings && ratings.length > 0
        ? Math.round(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length)
        : undefined,
    };
  });
}

function getReportCareerPerformance(
  state: GameState,
  player: Player,
  startSeason: number,
  completedSeason: number,
  transfer?: GameState["transferRecords"][number],
): ReportSeasonPerformance[] {
  if (transfer) {
    return (transfer.seasonParticipation ?? [])
      .filter((entry) => entry.season >= startSeason && entry.season <= completedSeason)
      .map((entry) => ({
        appearances: entry.appearances,
        averageRating: entry.avgMatchRating,
        // A complete slate without an appearance is confirmed zero minutes.
        minutesPlayed: entry.appearancesWithoutMinutes === 0 && entry.teamMatches > 0
          ? entry.minutesPlayed ?? 0 : undefined,
      }));
  }

  // Use complete seasons after filing to exclude pre-report performances.
  const bySeason = new Map<number, ReportSeasonPerformance>();
  for (const season of readSeasonRatings(player)) {
    if (season.season > startSeason && season.season <= completedSeason) {
      bySeason.set(season.season, { appearances: season.appearances, averageRating: season.avgRating });
    }
  }
  for (const season of state.worldHistory?.seasons ?? []) {
    if (season.season <= startSeason || season.season > completedSeason) continue;
    const history = findArchivedPlayerSeason(season.players, player.id);
    if (history?.performance) bySeason.set(season.season, history.performance);
  }
  return [...bySeason.values()];
}

interface ReportSigning {
  clubId: string;
  season: number;
  week: number;
  transfer?: GameState["transferRecords"][number];
}

function indexReportSignings(state: GameState): Map<string, ReportSigning> {
  const byReport = new Map<string, ReportSigning>();
  function record(report: ScoutReport | undefined, playerId: string, signing: ReportSigning) {
    if (!report || report.playerId !== playerId || signing.season < report.submittedSeason
      || (signing.season === report.submittedSeason && signing.week < report.submittedWeek)) return;
    const prior = byReport.get(report.id);
    if (!prior || signing.season < prior.season || (signing.season === prior.season && signing.week < prior.week)) {
      byReport.set(report.id, signing);
    }
  }
  for (const transfer of state.transferRecords) {
    record(state.reports[transfer.reportId], transfer.playerId, {
      clubId: transfer.toClubId, season: transfer.transferSeason, week: transfer.transferWeek, transfer,
    });
  }
  for (const alumni of state.alumniRecords) {
    const pitch = alumni.placementReportId ? state.placementReports?.[alumni.placementReportId] : undefined;
    const reportId = alumni.originatingReportId ?? pitch?.reportId;
    const caseId = alumni.caseId ?? pitch?.caseId;
    const report = reportId ? state.reports[reportId] : undefined;
    if (reportId && (!report || (caseId && report.caseId !== caseId))) continue;
    // Old placements may retain only their case. Attribute such a placement
    // to the last public revision filed before the pitch, never to a later edit.
    const pitchSeason = pitch?.season ?? alumni.placedSeason;
    const pitchWeek = pitch?.week ?? alumni.placedWeek;
    const origin = report ?? (caseId ? Object.values(state.reports)
      .filter((candidate) => candidate.caseId === caseId && candidate.playerId === alumni.playerId
        && candidate.recommendedAction !== "pass"
        && (candidate.submittedSeason < pitchSeason
          || (candidate.submittedSeason === pitchSeason && candidate.submittedWeek <= pitchWeek)))
      .sort((a, b) => b.submittedSeason - a.submittedSeason || b.submittedWeek - a.submittedWeek
        || (b.revision ?? 1) - (a.revision ?? 1) || a.id.localeCompare(b.id))[0] : undefined);
    record(origin, alumni.playerId, { clubId: alumni.placedClubId, season: alumni.placedSeason, week: alumni.placedWeek });
  }
  return byReport;
}

function originalAbilityComparison(report: ScoutReport) {
  if (report.currentAbilityAtSubmission !== undefined && report.perceivedCAStars !== undefined) {
    return { predictedCA: starsToAbility(report.perceivedCAStars), actualCA: report.currentAbilityAtSubmission };
  }
  // Both sides of this fallback cover precisely the same attributes on the
  // filing date. Without paired original evidence there is no history point.
  const paired = report.attributeAssessments.flatMap((assessment) => {
    const actual = report.validationSnapshot?.[assessment.attribute];
    return actual === undefined ? [] : [{ predicted: assessment.estimatedValue, actual }];
  });
  if (paired.length === 0) return undefined;
  return {
    predictedCA: Math.round(10 * paired.reduce((sum, pair) => sum + pair.predicted, 0) / paired.length),
    actualCA: Math.round(10 * paired.reduce((sum, pair) => sum + pair.actual, 0) / paired.length),
  };
}

function getMatureCareerOutcome(
  state: GameState,
  report: ScoutReport,
  player: Player,
  signing: ReportSigning | undefined,
  completedSeason: number,
): number | undefined {
  const startSeason = signing?.season ?? report.submittedSeason;
  const ageOfEvidence = completedSeason - startSeason;
  if (ageOfEvidence < REPORT_VALIDATION_HORIZON_SEASONS) return undefined;
  const performance = getReportCareerPerformance(state, player, startSeason, completedSeason, signing?.transfer);
  // Explicit zero minutes on a documented destination fixture slate is usable
  // evidence. An absent or unsimulated competition ledger is not.
  if (!performance.some((row) => row.appearances > 0 || row.minutesPlayed !== undefined)) return undefined;
  const playerClub = state.clubs?.[player.clubId];
  const destinationAtSigning = signing && findArchivedClubSeason(
    state.worldHistory?.seasons.find((season) => season.season === signing.season)?.clubs,
    signing.clubId,
  );
  const targetRep = destinationAtSigning?.reputation
    ?? (signing ? state.clubs?.[signing.clubId]?.reputation : undefined)
    ?? report.clubReputationAtSubmission ?? 50;
  return trackPostTransfer(report, player, targetRep, ageOfEvidence, performance,
    playerClub ? state.leagues[playerClub.leagueId]?.tier : undefined);
}

export interface MatureReportValidationResult {
  state: GameState;
  messages: InboxMessage[];
}

/**
 * Validate every mature, evidence-backed scouting case. Recruitment action is
 * useful context but never an eligibility condition, so ignored, monitored,
 * and no-deal recommendations remain professionally accountable.
 */
export function validateMatureReportCasesAtSeasonEnd(
  state: GameState,
  completedSeason: number,
  closingWeek?: number,
): MatureReportValidationResult {
  const reportCases = selectMatureReportCasesForValidation(
    Object.values(state.reports),
    completedSeason,
    state.scout.id,
  );
  if (reportCases.length === 0) return { state, messages: [] };

  const signings = indexReportSignings(state);
  const reviewDate = { season: completedSeason, week: closingWeek ?? getSeasonLength(state.fixtures ?? {}, completedSeason) };
  const updatedReports = { ...state.reports };
  let changed = false;
  let validationScout = state.scout;
  const accuracyHistory = [...(validationScout.accuracyHistory ?? [])];
  const messages: InboxMessage[] = [];

  for (const reportCase of reportCases) {
    const accountableReport = reportCase.latestReport;
    const entity = resolvePlayerEntity(state, accountableReport.playerId);
    for (const report of reportCase.revisions) {
      if (completedSeason - report.submittedSeason < REPORT_VALIDATION_HORIZON_SEASONS
        || !isReportOutcomeValidatable(report)) continue;
      // Before the split the lone retrospective field stored attribute accuracy.
      const legacyAccuracy = report.attributeAccuracyRating === undefined ? report.postTransferRating : undefined;
      const accuracy = report.attributeAccuracyRating ?? legacyAccuracy ?? trackAttributeAccuracy(report);
      if (accuracy === undefined) continue;
      const existingOutcome = legacyAccuracy === undefined ? report.postTransferRating : undefined;
      const outcome = existingOutcome ?? (entity && !entity.isUnsignedYouth
        ? getMatureCareerOutcome(state, report, entity.player, signings.get(report.id), completedSeason)
        : undefined);
      if (accuracy === report.attributeAccuracyRating && outcome === report.postTransferRating) continue;
      updatedReports[report.id] = {
        ...report,
        attributeAccuracyRating: accuracy,
        postTransferRating: outcome,
        ...(report.attributeAccuracyRating === undefined && legacyAccuracy === undefined && { accuracyReviewDate: reviewDate }),
      };
      changed = true;
    }
    const reviewed = updatedReports[accountableReport.id];
    // Only a newly earned accuracy grade changes reputation, history or the inbox.
    // A later career outcome is persisted independently on the original revision.
    if (accountableReport.attributeAccuracyRating !== undefined || reviewed.attributeAccuracyRating === undefined) continue;
    const displayName = resolvePlayerDisplayName(state, accountableReport.playerId);
    const accountableAccuracy = reviewed.attributeAccuracyRating;
    const seasonsSinceReport = completedSeason - accountableReport.submittedSeason;
    const before = validationScout.reputation;
    if (!reportCase.wasPreviouslyValidated) {
      const projected = updateReputation(validationScout, { type: "reportValidated", accuracy: accountableAccuracy });
      validationScout = recordReputationChange(validationScout, {
        id: "accuracy:" + accountableReport.id, ...reviewDate,
        playerId: accountableReport.playerId, label: "Filed assessment reviewed · " + displayName,
      }, projected.reputation - before);
      const comparison = originalAbilityComparison(accountableReport);
      if (comparison) accuracyHistory.push({ week: state.currentWeek, season: state.currentSeason,
        ...comparison, assessmentBasis: "submission" });
    }
    const accuracyReputationDelta = +(validationScout.reputation - before).toFixed(1);
    updatedReports[reviewed.id] = { ...reviewed, accuracyReputationDelta };
    const reviewContext = reviewed.postTransferRating === undefined
      ? "The filing-time assessment is complete. The career outcome is still pending competitive evidence."
      : `Career outcome: ${reviewed.postTransferRating}/100.`;
    messages.push({
      id: `retro-${accountableReport.id}-s${completedSeason}`,
      week: state.currentWeek,
      season: state.currentSeason,
      title: `Report Validated: ${displayName}`,
      body: `Your active judgment on ${displayName} from season ${accountableReport.submittedSeason} has been validated after ${seasonsSinceReport} seasons. Accuracy: ${accountableAccuracy}/100. ${reviewContext} This scouting case changed reputation ${accuracyReputationDelta >= 0 ? "+" : ""}${accuracyReputationDelta}.`,
      type: "feedback",
      read: false,
      actionRequired: false,
      relatedId: accountableReport.playerId,
      relatedEntityType: "player",
    });
  }

  if (!changed) return { state, messages };
  return {
    state: {
      ...state,
      reports: updatedReports,
      scout: {
        ...validationScout,
        accuracyHistory: accuracyHistory.slice(-50),
      },
    },
    messages,
  };
}

function selectLateCareerDilemmaSubject(
  state: GameState,
  dilemmaId: string,
): string | undefined {
  const reportPlayerIds = Object.values(state.reports)
    .slice()
    .sort((left, right) =>
      right.submittedSeason - left.submittedSeason
      || right.submittedWeek - left.submittedWeek
      || left.id.localeCompare(right.id),
    )
    .map((report) => report.playerId);
  const alumniPlayerIds = state.alumniRecords
    .slice()
    .sort((left, right) =>
      right.placedSeason - left.placedSeason
      || right.placedWeek - left.placedWeek
      || left.id.localeCompare(right.id),
    )
    .map((record) => record.playerId);
  const unsignedPlayerIds = Object.values(state.unsignedYouth)
    .map((candidate) => candidate.player.id)
    .sort();
  const candidates = [...new Set([
    ...reportPlayerIds,
    ...state.watchlist,
    ...alumniPlayerIds,
    ...unsignedPlayerIds,
  ])]
    .map((playerId) => {
      const resolved = resolvePlayerEntity(state, playerId);
      return resolved ? { playerId, player: resolved.player } : null;
    })
    .filter((candidate): candidate is { playerId: string; player: Player } => candidate !== null);
  if (dilemmaId === "youthGuardianship") {
    return candidates.find(({ player }) => player.age <= 21)?.playerId
      ?? candidates[0]?.playerId;
  }
  return candidates[0]?.playerId;
}

/** Resolve season-end simulation while reporting store-level terminal outcomes. */
export function processWeeklySeasonRollover(
  input: WeeklySeasonRolloverInput,
): WeeklySeasonRolloverResult {
  let newState = input.state;
  const stateWithPhase2 = input.beforeTick;
  const gameState = input.sourceState;
  const tickResult = { endOfSeasonTriggered: input.endOfSeasonTriggered };
  const weekEquipBonuses = { predictionAccuracy: input.predictionAccuracyBonus };
    if (tickResult.endOfSeasonTriggered) {
      const completedSeason = stateWithPhase2.currentSeason;
      // Rollover may already have pruned the outgoing season's final fixtures.
      const closingWeek = stateWithPhase2.currentWeek;
      newState = evaluateMatureGutFeelings(newState, completedSeason);
      const careerRollover = processCareerSeasonRollover({
        scout: newState.scout,
        chronology: createCareerChronologyState({
          currentSeason: completedSeason,
          careerTier: newState.scout.careerTier,
          partial: newState.careerChronology,
        }),
        nextSeason: newState.currentSeason,
      });
      newState = {
        ...newState,
        scout: careerRollover.scout,
        careerChronology: careerRollover.chronology,
      };
      if (newState.scout.managerRelationship) {
        newState = {
          ...newState,
          scout: {
            ...newState.scout,
            managerRelationship: {
              ...newState.scout.managerRelationship,
              meetingsThisSeason: 0,
            },
          },
        };
      }
      // Process end-of-season discoveries before transitioning
      const updatedDiscoveryRecords = processSeasonDiscoveries(
        newState.discoveryRecords,
        newState.players,
        completedSeason,
      );
      newState = { ...newState, discoveryRecords: updatedDiscoveryRecords };

      // B10: Update transfer records with season data and classify outcomes
      const trUpdateRng = createRNG(
        `${gameState.seed}-trupdate-${stateWithPhase2.currentSeason}`,
      );
      const beforeClassification = newState.transferRecords;
      const updatedTransferRecs = updateTransferRecords(
        trUpdateRng,
        newState.transferRecords,
        { ...newState.retiredPlayers, ...newState.players },
        newState.matchRatings,
        {
          fixtures: newState.fixtures,
          completedSeason,
          seasonLength: closingWeek,
          retiredPlayerIds: new Set(newState.retiredPlayerIds),
        },
      );
      newState = { ...newState, transferRecords: updatedTransferRecs };

      // B10: Apply scout accountability for newly classified outcomes
      const accountabilityResult = applyScoutAccountability(
        newState.transferRecords,
        { ...newState.retiredPlayers, ...newState.players },
        newState.clubs,
        stateWithPhase2.currentWeek,
        completedSeason,
        record => hasDeliveredTransferReport(newState,record),
      );
      if (accountabilityResult.reputationDelta !== 0 || accountabilityResult.messages.length > 0) {
        const settledScout = accountabilityResult.adjustments.reduce((scout, {record,delta,label}) =>
          recordReputationChange(scout, {id:"transfer-outcome:" + record.id, playerId:record.playerId,clubId:record.toClubId,
            season:completedSeason,week:stateWithPhase2.currentWeek,label:label+" · "+record.outcome},delta), newState.scout);
        newState = {
          ...newState,
          transferRecords: accountabilityResult.updatedRecords,
          scout: settledScout,
          inbox: [...newState.inbox, ...accountabilityResult.messages],
        };
      }

      const seasonEndMessages: InboxMessage[] = [];
      const validation = validateMatureReportCasesAtSeasonEnd(
        newState,
        completedSeason,
        closingWeek,
      );
      newState = validation.state;
      seasonEndMessages.push(...validation.messages);
      const reportAccountability = calculateReportAccountabilityMetrics(
        Object.values(newState.reports),
        newState.scout.id,
      );
      const seasonReviewMetrics = deriveSeasonReviewMetrics(
        newState,
        completedSeason,
      );
      // Core rollover has already opened next season and reset the planner.
      // Review the completed season against the week the player actually
      // planned, while keeping the post-tick finances/course progress that
      // the rest of the review uses.
      const completedWeekPressureState: GameState = {
        ...newState,
        currentSeason: completedSeason,
        currentWeek: stateWithPhase2.currentWeek,
        schedule: stateWithPhase2.schedule,
      };
      const developmentPressure = projectDevelopmentPressureForState(
        completedWeekPressureState,
        closingWeek,
        seasonReviewMetrics,
      );

      // ── Issue 3: Performance review ──────────────────────────────────────
      const seasonReports = selectLatestReportsByCaseOpenedInRange(
        Object.values(newState.reports).filter(
          (report) => report.scoutId === newState.scout.id,
        ),
        { submittedSeason: completedSeason, submittedWeek: Number.MIN_SAFE_INTEGER },
        { submittedSeason: completedSeason, submittedWeek: Number.MAX_SAFE_INTEGER },
      );
      const tierContext: TierReviewContext = {
        countriesScoutedThisSeason:
          seasonReviewMetrics.countriesScoutedThisSeason,
        regionsScoutedThisSeason:
          seasonReviewMetrics.regionsScoutedThisSeason,
        homeCountry: seasonReviewMetrics.homeCountry,
        npcScouts: Object.values(newState.npcScouts),
        managerRelationship: newState.scout.managerRelationship,
        boardDirectives: newState.scout.boardDirectives,
        unsignedYouthDiscovered:
          seasonReviewMetrics.unsignedYouthDiscovered,
        successfulPlacements: seasonReviewMetrics.successfulPlacements,
        alumniMilestonesThisSeason:
          seasonReviewMetrics.alumniMilestonesThisSeason,
        developmentPressurePenalty:
          developmentPressure.seasonReviewPenalty,
        developmentPressureReasons:
          developmentPressure.fronts.map((front) => `${front.title}: ${front.cause}`),
        developmentPayoffOffset:
          developmentPressure.youthPayoffOffset,
      };
      const review = calculatePerformanceReview(
        newState.scout,
        Object.values(newState.reports),
        completedSeason,
        tierContext,
      );
      newState = {
        ...newState,
        performanceReviews: [...newState.performanceReviews, review],
      };
      if (review.developmentSummary) {
        seasonEndMessages.push({
          id: `development-pressure-review-s${completedSeason}`,
          week: newState.currentWeek,
          season: newState.currentSeason,
          type: "feedback",
          title: "Development commitments shaped your review",
          body: [
            `Unresolved training, staff-review, or agency pressure reduced the review by ${review.developmentSummary.pressurePenalty} points.`,
            ...review.developmentSummary.reasons,
            ...(developmentPressure.youthPayoffSummary
              ? [`Youth payoff: ${developmentPressure.youthPayoffSummary}`]
              : []),
          ].join("\n\n"),
          read: false,
          actionRequired: false,
        });
      }

      // An independent scout cannot be "fired" by a non-existent employer.
      // The same score becomes a formal career warning and opens a recovery
      // plan; bankruptcy remains the independent path's true terminal crisis.
      const hasActiveEmployer = Boolean(
        newState.scout.careerPath === "club" && newState.scout.currentClubId,
      );
      let effectiveReview = review.outcome === "fired" && !hasActiveEmployer
        ? {
            ...review,
            outcome: "warning" as const,
            reputationChange: getPerformanceReviewReputationChange("warning"),
          }
        : review;
      if (effectiveReview !== review) {
        newState = {
          ...newState,
          performanceReviews: [
            ...newState.performanceReviews.slice(0, -1),
            effectiveReview,
          ],
        };
      }

      // Ironman permadeath: if fired at end-of-season, trigger game over
      if (
        effectiveReview.outcome === "fired" &&
        getDifficultyModifiers(newState.difficulty).permadeath
      ) {
        return { state: newState, terminal: "ironman-fired" };
      }

      // Every path uses the same tier authority. Club scouts advance through
      // performance review; independent scouts advance through business
      // milestones, and neither route can bypass course qualifications.
      if (
        effectiveReview.outcome === "retained"
        && hasActiveEmployer
        && newState.scout.primarySpecialization === "youth"
        && newState.scout.careerTier < 5
        && newState.scout.clubTrust >= 55
      ) {
        const portfolioCheck = attemptCareerTierAdvancement(
          newState.scout,
          newState.finances,
          "performanceReview",
          newState,
        );
        if (portfolioCheck.decision.eligible) {
          effectiveReview = {
            ...effectiveReview,
            outcome: "promoted",
            reputationChange: getPerformanceReviewReputationChange("promoted"),
          };
          newState = {
            ...newState,
            performanceReviews: [
              ...newState.performanceReviews.slice(0, -1),
              effectiveReview,
            ],
          };
        }
      }

      if (effectiveReview.outcome === "promoted" && newState.scout.careerTier < 5) {
        const advancement = attemptCareerTierAdvancement(
          newState.scout,
          newState.finances,
          "performanceReview",
          newState,
        );
        if (!advancement.decision.eligible) {
          effectiveReview = {
            ...effectiveReview,
            outcome: "retained",
            reputationChange: getPerformanceReviewReputationChange("retained"),
          };
          newState = {
            ...newState,
            performanceReviews: [
              ...newState.performanceReviews.slice(0, -1),
              effectiveReview,
            ],
          };
          const qualificationBlocked = advancement.decision.blockers.includes("qualification");
          const independentCareer = advancement.decision.blockers.includes("careerPath")
            && newState.scout.careerPath === "independent";
          const promotionPortfolio = advancement.decision.promotionPortfolio;
          seasonEndMessages.push({
            id: `promotion-blocked-s${completedSeason}`,
            week: newState.currentWeek,
            season: newState.currentSeason,
            type: "feedback" as const,
            title: qualificationBlocked ? "Promotion Blocked" : "Career Tier Unchanged",
            body: qualificationBlocked
              ? "Your performance merited a promotion, but you lack the required course qualifications for the next tier. Complete the necessary courses to advance."
              : independentCareer
                ? "Your annual review recognized promotion-level work. Independent career tiers advance through the agency's business milestones and qualification gate, so this review retained your current tier."
                : promotionPortfolio && advancement.decision.blockers.includes("outcomePortfolio")
                  ? `You earned ${promotionPortfolio.points}/${promotionPortfolio.requiredPoints} outcome points across ${promotionPortfolio.categories}/${promotionPortfolio.requiredCategories} kinds of work. See Promotion record in Career for the next requirements.`
                  : "Your performance merited a promotion, but advancement requires an active club employer and sufficient club trust.",
            read: false,
            actionRequired: false,
          });
        }
      }

      // Apply reputation change from review
      const reviewedScout = recordReputationChange(newState.scout, {
        id: `season-review:${completedSeason}`, season: completedSeason, week: stateWithPhase2.currentWeek,
        label: `Season review · ${effectiveReview.outcome}`,
      }, getPerformanceReviewReputationChange(effectiveReview.outcome));
      newState = { ...newState, scout: reviewedScout };

      // If promoted, advance career tier
      if (effectiveReview.outcome === "promoted" && newState.scout.careerTier < 5) {
        const advancement = attemptCareerTierAdvancement(
          newState.scout,
          newState.finances,
          "performanceReview",
          newState,
        );
        const newTier = advancement.decision.targetTier;
        if (!advancement.decision.eligible || newTier === undefined) {
          throw new Error("Career promotion gate changed during season review resolution.");
        }
        newState = {
          ...newState,
          scout: advancement.scout,
          finances: advancement.finances,
          careerChronology: recordCareerTierReached(
            careerRollover.chronology,
            newTier,
            { week: newState.currentWeek, season: newState.currentSeason },
          ),
        };

        // F10: Generate board profile on promotion to tier 5
        if (newTier === 5 && !newState.boardProfile) {
          const boardRng = createRNG(`${gameState.seed}-board-profile-${completedSeason}`);
          newState = {
            ...newState,
            boardProfile: generateBoardProfile(boardRng),
          };
        }
      }

      const reviewOutcomeText =
        effectiveReview.outcome === "promoted"
          ? "Congratulations! You have been promoted."
          : effectiveReview.outcome === "retained"
            ? "You have been retained for next season."
            : effectiveReview.outcome === "warning"
              ? "You have received a formal warning. Improve your performance next season."
              : "Your contract has been terminated.";
      const youthCaseReview = newState.scout.primarySpecialization === "youth"
        ? deriveYouthSeasonCaseReview(completedWeekPressureState, completedSeason)
        : null;
      seasonEndMessages.push({
        id: `review-s${completedSeason}`,
        week: newState.currentWeek,
        season: newState.currentSeason,
        type: "feedback" as const,
        title: `Season ${completedSeason} Performance Review`,
        body: [
          youthCaseReview ? formatYouthSeasonReviewBody(youthCaseReview) : null,
          `New cases filed ${review.reportsSubmitted} · Average craft ${review.averageQuality}/100`,
          `Successful recommendations: ${review.successfulRecommendations}`,
          reportAccountability.validatedCases > 0
            ? `Validated cases: ${reportAccountability.validatedCases} | Accuracy: ${reportAccountability.averageAccuracy}/100 | Decision value: ${reportAccountability.averageDecisionValue === undefined ? "pending" : `${reportAccountability.averageDecisionValue}/100`}`
            : "Validated cases: awaiting mature outcomes",
          `Reputation change: ${effectiveReview.reputationChange >= 0 ? "+" : ""}${effectiveReview.reputationChange}`,
          reviewOutcomeText,
        ].filter(Boolean).join("\n\n"),
        read: false,
        actionRequired: false,
      });

      // W3d: Performance bonus for club-path scouts
      if (newState.scout.careerPath === "club" && newState.finances) {
        const perfBonus = calculatePerformanceBonusAmount(
          effectiveReview,
          newState.scout.careerTier,
          newState.scout.employmentContract,
        );
        const perfBonusReferenceId = `performance-bonus:${newState.scout.employmentContract?.id ?? newState.scout.id}:s${completedSeason}`;
        const performanceBonusAlreadyPaid = newState.finances.transactions.some(
          (transaction) => transaction.referenceId === perfBonusReferenceId,
        );
        if (perfBonus > 0 && !performanceBonusAlreadyPaid) {
          newState = {
            ...newState,
            finances: {
              ...newState.finances,
              balance: newState.finances.balance + perfBonus,
              bonusRevenue: newState.finances.bonusRevenue + perfBonus,
              transactions: [
                ...newState.finances.transactions,
                {
                  week: newState.currentWeek,
                  season: newState.currentSeason,
                  amount: perfBonus,
                  description: `Performance bonus (${effectiveReview.outcome})`,
                  referenceId: perfBonusReferenceId,
                  category: "bonus",
                  counterpartyId: newState.scout.currentClubId,
                },
              ],
            },
          };
          seasonEndMessages.push({
            id: `perf-bonus-s${completedSeason}`,
            week: newState.currentWeek,
            season: newState.currentSeason,
            type: "event" as const,
            title: "Performance Bonus",
            body: `You've received a £${perfBonus.toLocaleString()} performance bonus based on your season review.`,
            read: false,
            actionRequired: false,
          });
        }
      }

      // W3d: Golden parachute for tier 5 club scouts who are fired
      if (
        effectiveReview.outcome === "fired" &&
        newState.scout.careerPath === "club" &&
        newState.finances &&
        newState.scout.careerTier === 5
      ) {
        const remainingSeasons = Math.max(
          0,
          (newState.scout.contractEndSeason ?? newState.currentSeason) - newState.currentSeason,
        );
        const parachute = calculateGoldenParachute(
          newState.scout.salary,
          remainingSeasons,
          newState.scout.employmentContract?.severanceWeeks,
        );
        const severanceReferenceId = `scout-severance:${newState.scout.employmentContract?.id ?? newState.scout.id}:s${completedSeason}`;
        const severanceAlreadyPaid = newState.finances.transactions.some(
          (transaction) => transaction.referenceId === severanceReferenceId,
        );
        if (parachute > 0 && !severanceAlreadyPaid) {
          newState = {
            ...newState,
            finances: {
              ...newState.finances,
              balance: newState.finances.balance + parachute,
              bonusRevenue: newState.finances.bonusRevenue + parachute,
              transactions: [
                ...newState.finances.transactions,
                {
                  week: newState.currentWeek,
                  season: newState.currentSeason,
                  amount: parachute,
                  description: "Golden parachute severance",
                  referenceId: severanceReferenceId,
                  category: "bonus",
                  counterpartyId: newState.scout.currentClubId,
                },
              ],
            },
          };
          seasonEndMessages.push({
            id: `golden-parachute-s${completedSeason}`,
            week: newState.currentWeek,
            season: newState.currentSeason,
            type: "event" as const,
            title: "Golden Parachute",
            body: `Your contract included a golden parachute clause. You've received £${parachute.toLocaleString()} in severance pay for ${remainingSeasons} remaining season(s).`,
            read: false,
            actionRequired: false,
          });
        }
      }

      // ── Issue 1: Generate job offers ─────────────────────────────────────
      // A normal-mode firing is an atomic employment transition, not only a
      // narrative outcome. Preserve lifetime career statistics while clearing
      // every field that would otherwise leave the scout employed on paper.
      const recoveryTriggerReport = seasonReports
        .slice()
        .sort((left, right) =>
          (left.attributeAccuracyRating ?? left.qualityScore)
            - (right.attributeAccuracyRating ?? right.qualityScore)
          || left.id.localeCompare(right.id),
        )[0];
      const recoveryClubId = newState.scout.currentClubId;
      const recoveryManager = getManagerStakeholderRef(newState, recoveryClubId);
      const recoveryTrigger = {
        triggerReportId: recoveryTriggerReport?.id,
        triggerPlayerId: recoveryTriggerReport?.playerId,
        triggerSummary: `the Season ${completedSeason} review (${effectiveReview.outcome} after ${effectiveReview.reportsSubmitted} new cases filed at ${effectiveReview.averageQuality}/100 average quality)`,
        affectedStakeholders: [
          ...(recoveryClubId ? [{ kind: "board" as const, id: recoveryClubId }] : []),
          ...(recoveryManager ? [recoveryManager] : []),
        ],
      };

      if (
        effectiveReview.outcome === "fired"
        && newState.scout.careerPath === "club"
        && newState.scout.currentClubId
      ) {
        const previousTier = newState.scout.careerTier;
        const previousClubId = newState.scout.currentClubId;
        newState = applyCareerPathTransition(newState, "independent");
        newState = openCareerSetback(newState, {
          kind: "firing",
          previousTier,
          previousClubId,
          ...recoveryTrigger,
        });
        seasonEndMessages.push({
          id: `employment-ended-s${completedSeason}`,
          week: newState.currentWeek,
          season: newState.currentSeason,
          type: "feedback" as const,
          title: "Now Available for Work",
          body: "Your club employment has ended. Your career record remains intact, and you can rebuild independently or accept a new offer.",
          read: false,
          actionRequired: false,
        });
      } else if (
        effectiveReview.outcome === "warning"
        && (
          !newState.careerRecovery?.current
          || newState.careerRecovery.current.status === "completed"
          || newState.careerRecovery.current.status === "failed"
        )
      ) {
        newState = openCareerSetback(newState, {
          kind: "warning",
          previousTier: newState.scout.careerTier,
          previousClubId: newState.scout.currentClubId,
          ...recoveryTrigger,
        });
      }

      const seasonEndRng = createRNG(`${gameState.seed}-seasonend-${completedSeason}`);
      const renewalOffer = generateContractRenewalOffer(
        seasonEndRng,
        newState.scout,
        newState.scout.currentClubId
          ? newState.clubs[newState.scout.currentClubId]
          : undefined,
        effectiveReview,
        newState.currentSeason,
        getSeasonLength(newState.fixtures, newState.currentSeason),
      );
      if (renewalOffer) {
        newState = {
          ...newState,
          scout: newState.scout.employmentContract
            ? {
                ...newState.scout,
                employmentContract: {
                  ...newState.scout.employmentContract,
                  status: "expiring",
                },
              }
            : newState.scout,
          jobOffers: [...newState.jobOffers, renewalOffer],
        };
        seasonEndMessages.push({
          id: `job-offer-${renewalOffer.id}`,
          week: newState.currentWeek,
          season: newState.currentSeason,
          title: `Contract Renewal: ${newState.clubs[renewalOffer.clubId]?.name ?? "Current Club"}`,
          body: `Your club has offered £${renewalOffer.salary.toLocaleString()}/week for ${renewalOffer.contractLength} season${renewalOffer.contractLength === 1 ? "" : "s"}. File reports on ${renewalOffer.objectives?.reportsPerSeason} new scouting cases at ${renewalOffer.objectives?.minimumAverageQuality}+ average quality. Decide by week ${renewalOffer.expiresWeek}.`,
          type: "jobOffer" as const,
          read: false,
          actionRequired: true,
          relatedId: renewalOffer.id,
          relatedEntityType: "jobOffer" as const,
        });
      }
      const offers = isCareerRecoveryBlockingOffers(newState)
        ? []
        : generateJobOffers(
            seasonEndRng,
            newState.scout,
            newState.clubs,
            newState.currentSeason,
            getSeasonLength(newState.fixtures, newState.currentSeason),
            { leagues: newState.leagues, regionalKnowledge: newState.regionalKnowledge },
          );
      if (offers.length > 0) {
        newState = { ...newState, jobOffers: [...newState.jobOffers, ...offers] };
        for (const offer of offers) {
          const club = newState.clubs[offer.clubId];
          seasonEndMessages.push({
            id: `job-offer-${offer.id}`,
            week: newState.currentWeek,
            season: newState.currentSeason,
            title: `Job Offer: ${club?.name ?? "Unknown"}`,
            body: `You've been offered a ${offer.role} position paying £${offer.salary.toLocaleString()}/week for ${offer.contractLength} season${offer.contractLength !== 1 ? "s" : ""}. File reports on ${offer.objectives?.reportsPerSeason ?? "—"} new scouting cases at ${offer.objectives?.minimumAverageQuality ?? "—"}+ average quality. Decide by week ${offer.expiresWeek}.`,
            type: "jobOffer" as const,
            read: false,
            actionRequired: true,
            relatedId: offer.id,
            relatedEntityType: "jobOffer" as const,
          });
        }
      }

      newState = {
        ...newState,
        discoveryRecords: synchronizeDiscoveryAccuracyWithReports(
          newState.discoveryRecords,
          newState.reports,
        ),
      };

      // W3d: Department bonus pool for tier 4+ club scouts at season end
      if (
        stateWithPhase2.scout.careerPath === "club" &&
        stateWithPhase2.scout.careerTier >= 4 &&
        stateWithPhase2.scout.currentClubId &&
        newState.finances
      ) {
        const seasonSuccesses = countDepartmentSignings(
          newState, beforeClassification, completedSeason, stateWithPhase2.scout.currentClubId,
        );
        const deptBonus = calculateDepartmentBonusPool(
          seasonSuccesses,
          stateWithPhase2.scout.careerTier,
        );
        const departmentBonusReferenceId = `department-bonus:${newState.scout.id}:s${completedSeason}`;
        const departmentBonusAlreadyPaid = newState.finances.transactions.some(
          (transaction) => transaction.referenceId === departmentBonusReferenceId,
        );
        if (deptBonus > 0 && !departmentBonusAlreadyPaid) {
          newState = {
            ...newState,
            finances: {
              ...newState.finances,
              balance: newState.finances.balance + deptBonus,
              bonusRevenue: newState.finances.bonusRevenue + deptBonus,
              transactions: [
                ...newState.finances.transactions,
                {
                  week: newState.currentWeek,
                  season: newState.currentSeason,
                  amount: deptBonus,
                  description: `Department bonus pool (${seasonSuccesses} successful signings)`,
                  referenceId: departmentBonusReferenceId,
                  category: "bonus",
                  counterpartyId: stateWithPhase2.scout.currentClubId,
                },
              ],
            },
          };
          seasonEndMessages.push({
            id: `dept-bonus-s${completedSeason}`,
            week: newState.currentWeek,
            season: newState.currentSeason,
            type: "event" as const,
            title: "Department Bonus",
            body: `Your department achieved ${seasonSuccesses} successful signing(s) this season. You've received a £${deptBonus.toLocaleString()} department bonus.`,
            read: false,
            actionRequired: false,
          });
        }
      }

      // Agency awards now pay through the same season-end authority as other
      // career rewards. The award engine guards each season/type exactly once.
      if (newState.scout.careerPath === "independent" && newState.finances) {
        const industryAwards = processAnnualAwards(
          createRNG(`${newState.seed}-industry-awards-s${completedSeason}`),
          newState.finances,
          newState.scout,
          completedSeason,
          closingWeek,
          industryAwardEvidence(newState),
        );
        if (industryAwards.wonAwards.length > 0) {
          let awardedScout = newState.scout;
          const awardChanges = new Map<string,number>();
          for (const award of industryAwards.wonAwards) {
            const beforeAward=awardedScout.reputation;
            awardedScout = recordReputationChange(awardedScout, {id:`industry-award:${award.type}:s${completedSeason}`,
              season:completedSeason,week:closingWeek,playerId:award.playerId,clubId:award.clubId,label:award.title}, award.reputationBonus);
            awardChanges.set(award.type, +(awardedScout.reputation - beforeAward).toFixed(3));
          }
          newState = {
            ...newState,
            finances: { ...industryAwards.finances, awards:industryAwards.finances.awards.map(award =>
              award.season === completedSeason && awardChanges.has(award.type)
                ? {...award,standingChange:awardChanges.get(award.type)} : award) },
            scout: awardedScout,
          };
          seasonEndMessages.push(...industryAwards.wonAwards.map((award) => ({
            id: `industry-award-${award.type}-s${completedSeason}`,
            week: newState.currentWeek,
            season: newState.currentSeason,
            type: "event" as const,
            title: award.title,
            body: `${award.citation ?? award.title} The prize is £${award.cashBonus.toLocaleString()}. Personal reputation changed by +${awardChanges.get(award.type)}.`,
            ...(award.playerId && {relatedEntityType:"player" as const,relatedId:award.playerId}),
            read: false,
            actionRequired: false,
          })));
        }
      }

      // A8: Generate season awards data before transitioning
      const finalStanding = reconcileReputation(newState.scout, careerDate(stateWithPhase2),
        "Season-end scouting results", stateWithPhase2.scout.reputation);
      newState = { ...newState, scout: closeReputationSeason(finalStanding, completedSeason, newState.currentSeason) };
      const seasonAwardsData = generateSeasonAwardsData(newState, completedSeason);
      newState = { ...newState, seasonAwardsData };

      // Add all season-end messages to inbox
      if (seasonEndMessages.length > 0) {
        newState = { ...newState, inbox: [...newState.inbox, ...seasonEndMessages] };
      }

      // Reapprove the annual recruitment envelope from the live roster and
      // club stature. A small carryover rewards restraint without allowing an
      // unused scouting budget to compound forever.
      newState = {
        ...newState,
        clubs: reapproveAnnualClubEconomics(newState.clubs, newState.players, newState.currentSeason),
      };

      // Generate new season fixtures for core leagues only (skip secondary talent pools)
      const fixtureRng = createRNG(`${gameState.seed}-fixtures-s${newState.currentSeason}`);
      const secondaryCountryKeys = new Set(getSecondaryCountries());
      const scheduledLeagueIds: string[] = [];
      for (const league of Object.values(newState.leagues)) {
        // Derive country key from territory to skip secondary leagues
        const territory = Object.values(newState.territories).find(
          (t) => t.leagueIds.includes(league.id),
        );
        const countryKey = territory
          ? territory.countryKey
            ?? normalizeCountryKey(territory.country)
            ?? territory.id.replace("territory_", "")
          : "";
        if (secondaryCountryKeys.has(countryKey)) continue;
        scheduledLeagueIds.push(league.id);
      }
      newState = {
        ...newState,
        fixtures: ensureSeasonFixtures(
          fixtureRng,
          newState.leagues,
          newState.fixtures,
          newState.currentSeason,
          scheduledLeagueIds,
          completedSeason,
        ),
      };

      const newSeasonEvents = generateSeasonEvents(
        newState.currentSeason,
        getSeasonLength(newState.fixtures, newState.currentSeason),
      );
      const newTransferWindows = initializeTransferWindows(newState.currentSeason);
      const newTransferWindow = getCurrentTransferWindow(
        newTransferWindows.map((w) => ({
          ...w,
          isOpen: isTransferWindowOpen([w], newState.currentWeek),
        })),
        newState.currentWeek,
      );
      // Generate youth tournaments for the new season
      const tournamentRng = createRNG(`${newState.seed}-tournaments-s${newState.currentSeason}`);
      const newTournaments = generateSeasonTournaments(
        tournamentRng, newState.currentSeason, newState.countries, newState.scout,
      );
      newState = {
        ...newState,
        seasonEvents: newSeasonEvents,
        transferWindow: newTransferWindow,
        youthTournaments: newTournaments,
        // Reset at the start of each new season — every fixture is fresh
        playedFixtures: [],
        completedInteractiveSessions: [],
      };

      // Roll a mid-career structural World History Shock at Season 3 to pivot optimal strategy
      if (
        newState.currentSeason === 3
        && !(newState.worldShocks ?? []).some((s) => s.phase === "midCareer")
      ) {
        const midShock = rollWorldShock(newState, "midCareer");
        newState = {
          ...newState,
          clubs: midShock.updatedClubs,
          worldShocks: [...(newState.worldShocks ?? []), midShock.shock],
          inbox: [...newState.inbox, midShock.inboxMessage],
        };
      }

      // Regional registrations occur throughout the year. Clubs take their academy intake at rollover.
      const profiles = getRegionalYouthCountries(newState);
      const youthRng = createRNG(`${gameState.seed}-youth-s${newState.currentSeason}`);
      const newAcademyPlayers: Player[] = [];

      for (const countryKey of newState.countries) {
        const countryData = profiles[countryKey];
        if (!countryData) continue;

        // Academy intake for all clubs in this country
        const countryClubs = Object.values(newState.clubs).filter((c) => {
          const league = newState.leagues[c.leagueId];
          return league?.country.toLowerCase() === countryData.name.toLowerCase();
        });
        for (const club of countryClubs) {
          const intake = limitAcademyIntakeToClubCapacity(
            club,
            generateAcademyIntake(
              youthRng,
              club,
              countryData,
              newState.currentSeason,
            ),
          );
          newAcademyPlayers.push(...intake);
        }
      }

      // Merge academy intake players into players + club rosters
      if (newAcademyPlayers.length > 0) {
        const updatedPlayers = { ...newState.players };
        const updatedClubs = { ...newState.clubs };
        for (const p of newAcademyPlayers) {
          updatedPlayers[p.id] = p;
          const club = updatedClubs[p.clubId];
          if (club) {
            updatedClubs[p.clubId] = {
              ...club,
              academyPlayerIds: [
                ...new Set([...(club.academyPlayerIds ?? []), p.id]),
              ],
            };
          }
        }
        newState = { ...newState, players: updatedPlayers, clubs: updatedClubs };
      }

      // Complete the opening XI after academy registration and funding are known.
      const recruitmentRng = createRNG(`${newState.runManifest?.rootSeed ?? newState.seed}:opening-market:s${newState.currentSeason}`);
      newState = recruitOpeningLoans(newState, recruitmentRng);
      newState = repairCompetitiveRosterGaps(newState, recruitmentRng, true);

      // ── First-team season-end: regenerate directives and update transfer records ──
      if (newState.scout.primarySpecialization === "firstTeam") {
        // Generate new manager directives for the new season
        if (newState.scout.currentClubId) {
          const newSeasonDirectiveRng = createRNG(
            `${gameState.seed}-directives-s${newState.currentSeason}`,
          );
          const scoutClub = newState.clubs[newState.scout.currentClubId];
          const scoutManager = newState.managerProfiles[newState.scout.currentClubId];
          if (scoutClub && scoutManager) {
            const newDirectives = generateDirectives(
              newSeasonDirectiveRng,
              scoutClub,
              scoutManager,
              newState.players,
              newState.currentSeason,
            );
            newState = { ...newState, managerDirectives: newDirectives };
          }
        }

      }

      // ── Board directives for tier 5+ scouts ────────────────────────────────
      if (newState.scout.careerTier >= 5) {
        const boardDirRng = createRNG(
          `${gameState.seed}-board-directives-s${newState.currentSeason}`,
        );
        const directives = generateBoardDirectives(boardDirRng, newState.scout, newState.currentSeason);
        newState = {
          ...newState,
          scout: { ...newState.scout, boardDirectives: directives },
        };
      }

      // The engine has already recorded the complete season before fixture retention.
      // Retained match details were available to transfer reviews above.
      if (Object.keys(newState.matchRatings).length > 0) {
        newState = { ...newState, matchRatings: {} };
      }

      // ── Data scout season-end: resolve predictions and generate new analyst candidates ──
      if (newState.scout.primarySpecialization === "data") {
        // Resolve all outstanding predictions for the completed season
        if (newState.predictions.length > 0) {
          const endSeasonPredRng = createRNG(
            `${gameState.seed}-predend-s${completedSeason}`,
          );
          const faPlayerIdsEnd = new Set(
            (newState.freeAgentPool?.agents ?? []).map((a) => a.playerId),
          );
          const endPredAccBonus = weekEquipBonuses?.predictionAccuracy ?? 0;
          const resolvedAtSeasonEnd = resolvePredictions(
            newState.predictions,
            newState.players,
            completedSeason,
            newState.currentWeek,
            endSeasonPredRng,
            faPlayerIdsEnd,
            endPredAccBonus,
          );
          newState = { ...newState, predictions: resolvedAtSeasonEnd };
        }

        // Generate a new analyst candidate as an end-of-season event
        const analystCandidateRng = createRNG(
          `${gameState.seed}-analystcandidate-s${newState.currentSeason}`,
        );
        const candidate = generateAnalystCandidate(
          analystCandidateRng,
          newState.currentSeason,
          `season-${newState.currentSeason}`,
        );
        const candidateMsg: InboxMessage = {
          id: `analyst-candidate-s${newState.currentSeason}`,
          week: newState.currentWeek,
          season: newState.currentSeason,
          type: "event" as const,
          title: "New Analyst Candidate Available",
          body: `A data analyst has expressed interest in joining your team. ${candidate.name} (Skill: ${candidate.skill}/20, Focus: ${candidate.focus}) is available for £${candidate.salary}/week. Review their profile in your analytics dashboard.`,
          read: false,
          actionRequired: false,
        };
        if (!newState.inbox.some(message => message.id === candidateMsg.id)) {
          newState = {
            ...newState,
            pendingAnalystCandidates: [candidate],
            inbox: [...newState.inbox, candidateMsg],
          };
        }
      }

      const chronology = newState.careerChronology;
      const unresolvedCareerChoices = Object.values(newState.consequenceState.decisions)
        .filter((decision) => decision.status === "offered").length;
      if (
        chronology
        && unresolvedCareerChoices < 2
        && getFinalChapterEligibility(
          newState.scout,
          chronology,
          { week: newState.currentWeek, season: newState.currentSeason },
        ).eligible
      ) {
        const seenDilemmaIds = getSeenLateCareerDilemmaIds(newState);
        const managerProfile = newState.scout.currentClubId
          ? newState.managerProfiles[newState.scout.currentClubId]
          : undefined;
        const dilemma = selectLateCareerDilemma({
          rootSeed: newState.runManifest.rootSeed,
          season: newState.currentSeason,
          week: newState.currentWeek,
          seenIds: seenDilemmaIds,
          context: {
            careerTier: newState.scout.careerTier,
            careerPath: newState.scout.careerPath,
            specialization: newState.scout.primarySpecialization,
            staffCount: (newState.finances?.employees.length ?? 0)
              + Object.keys(newState.npcScouts).length,
            seasonsCompleted: chronology.completedSeasons,
            boardPersonality: newState.boardProfile?.personality,
            managerPreference: managerProfile?.preference,
          },
        });
        if (dilemma) {
          const subjectPlayerId = dilemma.stakeholders.includes("family")
            ? selectLateCareerDilemmaSubject(newState, dilemma.id)
            : undefined;
          const offered = offerLateCareerDilemma(newState, dilemma, { subjectPlayerId });
          if (offered.changed && offered.decision) {
            newState = {
              ...offered.state,
              inbox: [
                ...offered.state.inbox,
                {
                  id: `late-career-offer-${offered.decision.id}`,
                  week: newState.currentWeek,
                  season: newState.currentSeason,
                  type: "event",
                  title: dilemma.title,
                  body: dilemma.premise,
                  read: false,
                  actionRequired: true,
                  relatedId: offered.decision.id,
                  relatedEntityType: "narrative",
                },
              ],
            };
          }
        }
      }

    } else {
      // Keep season events as-is; update transfer window open/closed state
      const existingWindows = initializeTransferWindows(newState.currentSeason);
      const updatedTransferWindow = getCurrentTransferWindow(
        existingWindows.map((w) => ({
          ...w,
          isOpen: isTransferWindowOpen([w], newState.currentWeek),
        })),
        newState.currentWeek,
      );
      newState = { ...newState, transferWindow: updatedTransferWindow };
    }
  return { state: newState };
}
