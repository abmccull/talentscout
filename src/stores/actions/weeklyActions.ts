import { careerDate, recordReputationChange } from "@/engine/career/reputationJournal";
import { createIronmanDismissal } from "@/engine/career/careerAttempt";
import { careerDismissalPatch } from "./careerDismissal";
import { canBookGroundTarget } from "@/engine/world/observationBooking";
import { canScheduleFieldworkPlan, fieldworkDays, isVisitChoice } from "@/engine/observation/fieldworkPlanning";
import { dateScheduleGrounds, bookDelegateTeamSheet } from "./bookObservationSchedule";
import { reserveOrdinaryClashes, settleOrdinaryFixtureWeek } from "@/engine/finance/ordinaryFixtureCoverage";
import { recordOwnerFollowUps } from "@/engine/observation/followUpQuestions";
import { settlePlacementMinutesReplies } from "@/engine/finance/placementFollowThrough";
import { settleProspectBacking } from "@/engine/reports/prospectBackingSettlement";
import { archiveBackingMinutes } from "@/engine/reports/prospectBackingMinutes";
import { processScoutingDecisionReviews } from "@/engine/youth/decisionReviews";
/**
 * Weekly cycle, calendar scheduling, match, day simulation, and season
 * transition actions extracted from gameStore.
 *
 * Handles scheduleActivity, advanceWeek (the giant weekly processing loop),
 * startWeekSimulation, advanceDay, match lifecycle, autoSchedule, batchAdvance,
 * delegation, fast-forward, and related helpers.
 */
import type { GetState, SetState } from "./types";
import type { GameScreen } from "../gameStoreTypes";
import { createWeekSimulationActions } from "./weekSimulationActions";
import { processWeeklyEconomy } from "./weeklyEconomy";
import {
  flushGameplayAutosave,
  queueGameplayAutosave,
  resetGameplayAutosaveWatermark,
  snapshotPersistedGameState,
} from "./persistGameplayAutosave";
import type {
  GameState,
  Activity,
  Player,
  Club,
  League,
  Fixture,
  ScoutReport,
  Contact,
  InboxMessage,
  JobOffer,
  FocusSelection,
  MatchPhase,
  NPCScout,
  NPCScoutReport,
  Territory,
  Specialization,
  RivalScout,
  SeasonEvent,
  ScoutPerformanceSnapshot,
  HiddenIntel,
  ManagerDirective,
  LeaderboardEntry,
  PlayerMatchRating,
  LegacyProfile,
  ConvictionLevel,
} from "@/engine/core/types";
import { createRNG } from "@/engine/rng";
import { updateUrgentAssessment } from "@/engine/reports/urgentAssessment";
import { getActiveSeasonEvents } from "@/engine/core/seasonEvents";
import { resolveSeasonEventChoice } from "@/engine/core/seasonEventEffects";
import {

  isDeadlineDayPressure,
} from "@/engine/core/transferWindow";
import {
  getSeasonLength,
} from "@/engine/core/gameLoop";
import {
  createWeeklySimulationPipeline,
  evaluateWeekAdvancePreflight,
} from "@/engine/core/weeklySimulationPipeline";
import { createWeeklyTransactionJob } from "@/engine/core/weeklyTransactionProtocol";
import {
  selectDelegationPolicy,
  selectWeeklyIntent,
  type DelegationPolicyId,
  type WeeklyIntentId,
} from "@/engine/core/weeklyStrategy";
import {
  expireJobOffersAtWeekEnd,
} from "@/engine/career/progression";
import { collectCareerInterventionEvidence } from "@/engine/career/careerInterventionPortfolio";
import { generateContactForType, pickContactOrganization } from "@/engine/network/contacts";
import {
  createWeekSchedule,
  addActivity,
  removeActivity,
  canAddActivity,
  canScheduleActivity,
  isPlacementAudienceEdit,
  getAvailableActivities,
  getScheduledActivityInstances,
  applyWeekResults,
  ACTIVITY_SLOT_COSTS,
  ACTIVITY_SKILL_XP as ACTIVITY_SKILL_XP_MAP,
} from "@/engine/core/calendar";
import {
  generateLegacyProfile as generateLegacyProfileEngine,
  applyLegacyPerks as applyLegacyPerksEngine,
  readLegacyProfile,
  writeLegacyProfile,
} from "@/engine/career/legacy";
import { getPlacementPitchOptions } from "@/engine/youth/placement";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { canAttendTerritoryEdition, hasTerritoryAccess, deliverTerritoryStatements } from "@/engine/finance/territoryTrials";
import { canRunEmployerTrial } from "@/engine/youth/employerVacancy";
import { findEyeTestSourceMark, validReturnWatch } from "@/engine/observation/eyeTestFollowUp";
import { returnDayAlternative, returnWatchBrief } from "@/engine/observation/returnWatchDecision";
import { setFollowUpQuestion } from "@/engine/observation/followUpQuestions";
import { matchesBookedTravel } from "@/engine/world/travel";
import { cancelPendingTravel } from "./cancelPendingTravel";
import {
  createLeaderboardEntry,
  submitLeaderboardEntry,
} from "@/lib/leaderboard";
import {
  bookTravel,
  getTravelDuration,
  getScoutHomeCountry as getScoutHome,
  processInternationalWeek,
  classifyStandingZone,
  getActiveWorldConditionNames,
  getWorldConditionModifiers,
} from "@/engine/world/index";
import { refreshCulturalCalendarState } from "@/engine/world/culturalCalendarState";
import { initializeRegionalKnowledge } from "@/engine/specializations/regionalKnowledge";
import { ALL_PERKS } from "@/engine/specializations/perks";
import {
  initializeFinances,
  getActiveEquipmentBonuses,
  getContextualEquipmentBonuses,
  migrateEquipmentLevel,
  negotiateRetainerTerms,
  calculateSigningBonus,
  processWeeklyInfrastructureCosts,
} from "@/engine/finance";
import { getCreditScore } from "@/engine/finance/creditScore";
import { getLifestyleEffects } from "@/engine/finance/expenses";
import { settleWeeklyOperatingCash } from "@/engine/finance/expenses";
import {
  generateRivalScouts,
} from "@/engine/rivals";
import { checkToolUnlocks } from "@/engine/tools";
import { getActiveToolBonuses } from "@/engine/tools/unlockables";
import { generateManagerProfiles } from "@/engine/analytics";
import {
  advanceYouthRecruitmentBriefs,
  deriveYouthRecruitmentBriefCapacity,
  generateYouthRecruitmentBriefs,
} from "@/engine/youth";
import {
  completeAcademyRecommendationReview,
} from "@/engine/youth/recommendationReviews";
import { calibrateSourceEvidenceFromReviews } from "@/engine/scout/sourceCalibration";
import { settlePlacementReviewLearning } from "@/engine/scout/placementLearning";
import { getCountryDataSync, getAvailableCountries } from "@/data/index";
import {
  useTutorialStore,
  resolveOnboardingSequence,
  type TutorialState,
} from "@/stores/tutorialStore";
import { IS_DEMO, isDemoLimitReached, DEMO_ALLOWED_SPECS } from "@/lib/demo";
import { applyScenarioOverrides } from "@/engine/scenarios";

import { deriveTacticalStyleFromPhilosophy } from "@/engine/firstTeam/tacticalStyle";
import {
  createPrediction,
  generatePredictionSuggestions,
} from "@/engine/data";
import { createInsightState, accumulateInsight, calculateCapacity, tickCooldown } from "@/engine/insight/insight";
import { nextGameWeek } from "@/engine/reports/scoutingCases";
import { deriveScoutingCaseObservationFocus } from "@/engine/reports/caseQuestions";
import {
  createWeeklyQuickScoutActions,
  isBatchAdvanceInProgress,
} from "./weeklyQuickScoutActions";
import {
  buildDayInteraction,
  buildDaySpanInfo,
  buildScoutQualityDataForState,
  isDayInteractionPending,
  isQualityRelevantActivity,
  processInternationalTravelLifecycle,
  resolveScoutEffectiveCountry,
  rollDayActivityQuality,
  seedKnownPlayersForContact,
} from "./weeklySimulationSupport";

const OBSERVATION_FOCUS_ACTIVITY_TYPES = new Set<Activity["type"]>([
  "schoolMatch",
  "grassrootsTournament",
  "streetFootball",
  "academyTrialDay",
  "youthFestival",
  "academyVisit",
  "youthTournament",
  "followUpSession",
  "parentCoachMeeting",
  "reserveMatch",
  "attendMatch",
  "trainingVisit",
  "trialMatch",
]);

function withScoutingCaseFocus(
  state: GameState,
  activity: Activity,
): Activity {
  if (
    !activity.targetId
    || !OBSERVATION_FOCUS_ACTIVITY_TYPES.has(activity.type)
    || activity.scoutingQuestionId
  ) {
    return activity;
  }
  const focus = deriveScoutingCaseObservationFocus(state, {
    playerId: activity.targetId,
    briefId: activity.briefId,
  });
  if (!focus) return activity;
  return {
    ...activity,
    scoutingQuestionId: focus.scoutingQuestionId,
    scoutingQuestionIds: focus.scoutingQuestionIds,
  };
}
import { HIDDEN_LEAGUE_DEFINITIONS } from "@/engine/world/hiddenLeagues";
import { prepareHiddenLeagueVisit } from "@/engine/world/hiddenLeagueVisits";
import { processNewWeekConsequences, processWeeklyWorldProgression } from "./weeklyWorldProgression";
import { settleAgencyPlacementWeek } from "@/engine/finance/agencyPlacementMilestones";
import { processWeeklyTransferAccountability } from "./weeklyTransferAccountability";
import { processWeeklySpecializationSystems } from "./weeklySpecializationSystems";
import { processWeeklyPostTickSystems } from "./weeklyPostTickSystems";
import { processWeeklySeasonRollover } from "./weeklySeasonRollover";
import { processWeeklyRelationshipActivities } from "./weeklyRelationshipActivities";
import { processWeeklyReportActivities } from "./weeklyReportActivities";
import { processWeeklyActivityFeedback } from "./weeklyActivityFeedback";
import { processWeeklyObservationActivities } from "./weeklyObservationActivities";
import { openPlacementAftercare } from "@/engine/youth/placementAftercare";
import { processWeeklyPlacementResolution } from "./weeklyPlacementResolution";
import {
  applyWeeklyStrategyAndInteractiveModifiers,
  createWeeklyChoiceModifiers,
} from "./weeklyActivityModifiers";
import { runWeeklyNarrativeArbitration } from "./weeklyNarrativeArbitration";
import { finalizeWeeklyState } from "./weeklyFinalizeState";
import { settleGoalkeeperMandateWeek } from "@/engine/finance/goalkeeperMandateWeek";
import { settleEmployerTrialFootball } from "@/engine/youth/employerTrialFootball";
import { closeAgencySolvency } from "@/engine/finance/agencySolvency";
import { closeTerritoryPeriod } from "@/engine/finance/territoryStatements";
import { planCasePractice, resolveCasePractice } from "@/engine/scout/developmentPractice";
import { prepareWeeklyActivityResolution } from "./weeklyActivityPreparation";
import { runWeeklyRivalLifecycle } from "./weeklyRivalLifecycle";
import { completeWeeklyHandoff } from "./weeklyCompletionHandoff";
import { advanceTournamentBrackets } from "@/engine/youth/tournamentBrackets";
import { advanceProspectMarketExposureWeekly } from "@/engine/scout/visibilityRace";
import { createCounterplayActions } from "./counterplayActions";

export { projectExpiredNarrativeDefaults } from "./weeklyNarrativeConsequences";
export {
  getNarrativeRetentionAge,
  refreshWeeklyStakeholderProfiles,
} from "./weeklyFinalizeState";

// ── Module-level state ─────────────────────────────────────────────────────
// ── Local type alias ───────────────────────────────────────────────────────

export { queueWeeklyAutosave } from "./persistGameplayAutosave";


export interface WeeklyActionRuntime {
  /** Persistence belongs to the browser store, never the simulation worker. */
  persistenceEnabled: boolean;
  /** Presentation effects are routed through a serializable worker port. */
  getTutorialState: () => TutorialState;
}

const INTERACTIVE_WEEKLY_RUNTIME: WeeklyActionRuntime = {
  persistenceEnabled: true,
  getTutorialState: () => useTutorialStore.getState(),
};

export function createWeeklyActions(
  get: GetState,
  set: SetState,
  runtime: WeeklyActionRuntime = INTERACTIVE_WEEKLY_RUNTIME,
) {
  return {
  // ══════════════════════════════════════════════════════════════════════════
  // Schedule Management (scheduleActivity, unscheduleActivity)
  // ══════════════════════════════════════════════════════════════════════════

  scheduleActivity: (activity: Activity, dayIndex: number) => {
    const { gameState } = get();
    if (!gameState || isWeekPlanningLocked(gameState)) return;
    // The client invitation has exactly one dated place; its store action books only that slot.
    if (activity.mandateVisit) return;
    if (activity.targetId && gameState.finances?.ordinaryFixtureBookings?.some(b => b.eventId === activity.targetId && b.mode !== "coAttend")) return;
    if (activity.commissionVisitId) {
      const job = gameState.finances?.clientFieldwork?.find(j => j.id === activity.commissionVisitId && j.status === "active");
      if (job?.visit?.day === dayIndex && !get().weekSimulation) get().bookPersonalClientVisit();
      return;
    }
    if (!canRunEmployerTrial(gameState, activity)) return;
    const tournament = activity.targetId ? gameState.youthTournaments?.[activity.targetId] : undefined;
    if (tournament?.category === "named" && tournament.prestige === "national" && activity.type === "youthFestival"
      && (!tournament.discovered || gameState.scout.careerTier < 2) && !hasTerritoryAccess(gameState, tournament.id)) return;
    if (tournament && hasTerritoryAccess(gameState, tournament.id)) {
      const type = tournament.territoryTrialId ? "grassrootsTournament" : "youthFestival";
      if (activity.type !== type || activity.slots !== ACTIVITY_SLOT_COSTS[type] || !canAttendTerritoryEdition(gameState, tournament)) return;
    }
    const sourceVisitId = activity.fieldworkPlanId ?? activity.fieldVisitReturn?.sourceSessionId;
    if (sourceVisitId) {
      const visit = gameState.reflectionJournal?.[sourceVisitId];
      if (get().weekSimulation || !visit || !fieldworkDays(gameState, activity, visit).includes(dayIndex)) return;
    }
    if (activity.fieldworkPlanId) {
      const intention = gameState.fieldworkPlans?.find(plan => plan.sessionId === activity.fieldworkPlanId);
      if (!intention || intention.activity.type !== activity.type || intention.activity.targetId !== activity.targetId
        || !isVisitChoice(gameState, intention.sessionId, activity)
        || !canScheduleFieldworkPlan(gameState, activity, get().getAvailableCalendarActivities())
        || gameState.schedule.activities.some(booked => booked?.fieldworkPlanId === activity.fieldworkPlanId)) return;
    }
    if (activity.fieldVisitReturn) {
      const { sourceSessionId, match } = activity.fieldVisitReturn;
      if (activity.type !== "followUpSession" || activity.slots !== 1 || !activity.targetId || activity.eyeTestFollowUp ||
        (match !== "smallSided" && match !== "fullPitch") ||
        !gameState.reflectionJournal?.[sourceSessionId]?.fieldworkRoster?.includes(activity.targetId) ||
        !canScheduleFieldworkPlan(gameState, activity, get().getAvailableCalendarActivities())) return;
    }
    if (activity.type === "placementCheck") {
      const visit = openPlacementAftercare(gameState);
      if (!visit || activity.targetId !== visit.playerId || activity.slots !== 1 || activity.instanceId !== `aftercare:${visit.id}`
        || gameState.schedule.activities.some(a => a?.instanceId === activity.instanceId)
        || gameState.finances?.employees?.some(e => e.currentAssignment?.placementCheckId === visit.id)) return;
    }
    if (activity.eyeTestFollowUp && (activity.type !== "followUpSession" || activity.slots !== 1 || !activity.targetId
      || !validReturnWatch(activity.eyeTestFollowUp)
      || !findEyeTestSourceMark(gameState, activity.targetId, activity.eyeTestFollowUp.markId))) return;
    // An auto-planned pitch can receive its audience in its existing slot.
    // Validate the proposed edit before writing so a rejected choice preserves the booking.
    const booked = gameState.schedule.activities[dayIndex];
    const choosingAudience = isPlacementAudienceEdit(booked, activity);
    if (activity.type === "writePlacementReport" && activity.destinationClubId && activity.instanceId && !choosingAudience) return;
    if (activity.type === "writePlacementReport" && activity.destinationClubId) {
      const options = activity.targetId && getPlacementPitchOptions(gameState, activity.targetId);
      const source = options && options.reportByClubId[activity.destinationClubId];
      if (!source || (activity.placementSourceReportId && activity.placementSourceReportId !== source.id)) return;
      const duplicate = gameState.schedule.activities.some((other, index) => index !== dayIndex
        && other?.type === "writePlacementReport" && other.destinationClubId === activity.destinationClubId
        && (other.targetId === options.youth.id || other.targetId === options.youth.player.id));
      if (duplicate) return;
      activity = { ...activity, placementSourceReportId: source.id };
    }
    const baseSchedule = choosingAudience ? removeActivity(gameState.schedule, dayIndex) : gameState.schedule;
    // Equipment travelSlotReduction: reduce slot cost for travel activities
    let effectiveActivity = choosingAudience
      ? {
          ...booked,
          destinationClubId: activity.destinationClubId,
          placementSourceReportId: activity.placementSourceReportId,
          ...(activity.placementPitchPosture ? { placementPitchPosture: activity.placementPitchPosture } : {}),
          ...(activity.placementSupportCondition ? { placementSupportCondition: activity.placementSupportCondition } : {}),
        }
      : withScoutingCaseFocus(gameState, planCasePractice(gameState, activity));
    if (effectiveActivity.type === "travel" || effectiveActivity.type === "internationalTravel") {
      const travelEquipBonuses = gameState.finances?.equipment
        ? getActiveEquipmentBonuses(gameState.finances.equipment.loadout)
        : undefined;
      const slotReduction = travelEquipBonuses?.travelSlotReduction ?? 0;
      if (slotReduction > 0 && effectiveActivity.slots > 1) {
        effectiveActivity = {
          ...effectiveActivity,
          slots: Math.max(1, effectiveActivity.slots - slotReduction),
        };
      }
    }
    if (!canBookGroundTarget(gameState, effectiveActivity, dayIndex)) return;
    if (!canScheduleActivity(
      baseSchedule,
      effectiveActivity,
      dayIndex,
      gameState.scout,
    )) {
      return;
    }
    const hiddenLeagueId = effectiveActivity.hiddenLeagueId ??
      (effectiveActivity.targetId ? gameState.youthTournaments?.[effectiveActivity.targetId]?.sourceLeagueId : undefined);
    let preparedState = gameState;
    if (hiddenLeagueId) {
      const league = HIDDEN_LEAGUE_DEFINITIONS.find(entry => entry.id === hiddenLeagueId);
      if (!league) return;
      effectiveActivity = { ...effectiveActivity, hiddenLeagueId };
      const prepared = prepareHiddenLeagueVisit(gameState, effectiveActivity, getCountryDataSync(league.countryId));
      if (!prepared) return;
      preparedState = prepared;
    }
    const returnSubject = effectiveActivity.watchQuestionPlayerId
      ?? ((effectiveActivity.eyeTestFollowUp || effectiveActivity.fieldVisitReturn) && effectiveActivity.targetId);
    if (returnSubject) {
      if (effectiveActivity.eyeTestFollowUp || effectiveActivity.fieldVisitReturn) {
        const question = gameState.followUpQuestions?.[returnSubject]?.question ?? returnWatchBrief(gameState,returnSubject)?.question;
        if (question) preparedState = setFollowUpQuestion(preparedState,returnSubject,question);
      }
      const alternative = returnDayAlternative(gameState, get().getAvailableCalendarActivities(), returnSubject, dayIndex,
        effectiveActivity.type === "attendMatch" ? effectiveActivity.targetId : undefined);
      effectiveActivity = { ...effectiveActivity, returnAlternative: alternative && {
        type: alternative.type, slots:alternative.slots, targetId:alternative.targetId, description:alternative.description,
        ...(alternative.excludeFromFootage && {excludeFromFootage:alternative.excludeFromFootage}),
      } };
    }
    const schedule = dateScheduleGrounds(preparedState, addActivity(baseSchedule, effectiveActivity, dayIndex));
    const nextState = reserveOrdinaryClashes({ ...preparedState, schedule, ...(activity.fieldworkPlanId && {
      fieldworkPlans: preparedState.fieldworkPlans?.filter(plan => plan.sessionId !== activity.fieldworkPlanId),
    }) }, bookDelegateTeamSheet);
    set({
      gameState: nextState,
      weekSimulation: null,
    });
    if (runtime.persistenceEnabled) {
      queueGameplayAutosave(snapshotPersistedGameState(nextState), set);
    }

    if (choosingAudience) return;

    // Tutorial auto-advance — generic and specialization-specific conditions.
    const tutorial = runtime.getTutorialState();
    tutorial.checkAutoAdvance("activityScheduled");
    tutorial.completeMilestone("scheduledActivity");
    // Scheduling records progress, but opting out must not reopen onboarding.
    const automaticGuidance = gameState.guidedSessionRequested !== false
      || tutorial.guidedSessionForcedReplay;

    const YOUTH_ACTIVITIES = new Set([
      "schoolMatch", "grassrootsTournament", "streetFootball",
      "academyTrialDay", "youthFestival", "youthTournament",
    ]);
    if (YOUTH_ACTIVITIES.has(effectiveActivity.type)) {
      tutorial.checkAutoAdvance("youthActivityScheduled");
      // Contextual trigger: first youth activity → specialization onboarding
      const hasClub = !!gameState.scout.currentClubId;
      if (automaticGuidance) tutorial.startSequence(resolveOnboardingSequence("youth", hasClub));
    }

    const DATA_ACTIVITIES = new Set([
      "databaseQuery", "deepVideoAnalysis", "statsBriefing",
      "algorithmCalibration", "marketInefficiency",
    ]);
    if (DATA_ACTIVITIES.has(effectiveActivity.type)) {
      tutorial.checkAutoAdvance("dataActivityScheduled");
      // Contextual trigger: first data activity → specialization onboarding
      const hasClub = !!gameState.scout.currentClubId;
      if (automaticGuidance) tutorial.startSequence(resolveOnboardingSequence("data", hasClub));
    }

    // Contextual trigger: first opposition analysis → first team onboarding
    const FT_ACTIVITIES = new Set([
      "oppositionAnalysis", "reserveMatch", "tacticalBriefing",
    ]);
    if (FT_ACTIVITIES.has(effectiveActivity.type)) {
      const hasClub = !!gameState.scout.currentClubId;
      if (automaticGuidance) tutorial.startSequence(resolveOnboardingSequence("firstTeam", hasClub));
    }
  },

  unscheduleActivity: (dayIndex: number) => {
    const { gameState } = get();
    if (!gameState || isWeekPlanningLocked(gameState) || !gameState.schedule.activities[dayIndex]) return;
    const visit = gameState.schedule.activities[dayIndex]?.mandateVisit;
    if (visit) {
      get().applyGoalkeeperMandateChoice({ kind: "cancel", visitId: visit.visitId });
      return;
    }
    const schedule = removeActivity(gameState.schedule, dayIndex);
    if (schedule === gameState.schedule) return;
    const reduced = matchesBookedTravel(gameState.scout.travelBooking, gameState.schedule.activities[dayIndex])
      ? cancelPendingTravel(gameState)
      : gameState;
    const nextState = reserveOrdinaryClashes({ ...reduced, schedule }, bookDelegateTeamSheet);
    set({
      gameState: nextState,
      weekSimulation: null,
    });
    if (runtime.persistenceEnabled) {
      queueGameplayAutosave(snapshotPersistedGameState(nextState), set);
    }
  },

  setWeeklyIntent: (intentId: WeeklyIntentId) => {
    const { gameState } = get();
    if (!gameState) return;
    set({
      gameState: {
        ...gameState,
        weeklyStrategy: selectWeeklyIntent(
          gameState.weeklyStrategy,
          intentId,
          gameState.currentWeek,
          gameState.currentSeason,
        ),
      },
      weekSimulation: null,
    });
  },

  setDelegationPolicy: (policyId: DelegationPolicyId) => {
    const { gameState } = get();
    if (!gameState) return;
    set({
      gameState: {
        ...gameState,
        weeklyStrategy: selectDelegationPolicy(
          gameState.weeklyStrategy,
          policyId,
          gameState.currentWeek,
          gameState.currentSeason,
        ),
      },
      weekSimulation: null,
    });
  },

  // ══════════════════════════════════════════════════════════════════════════
  // Week Advancement (requestWeekAdvance, resolveSeasonEvent, advanceWeek)
  // ══════════════════════════════════════════════════════════════════════════

  requestWeekAdvance: (fixturePolicy?: "standing") => {
    const { weekSimulation, gameState } = get();
    if (gameState?.finances?.agencySolvency?.status === "bankrupt") return;
    if (weekSimulation) {
      set({ currentScreen: "weekSimulation" });
      return;
    }
    runtime.getTutorialState().completeMilestone("advancedWeek");
    get().startWeekSimulation(fixturePolicy);
  },

  resolveSeasonEvent: (eventId: string, choiceIndex: number) => {
    const { gameState, weekSimulation, isAdvancingWeek, activeSession, activeMatch } = get();
    if (!gameState || weekSimulation || isAdvancingWeek || activeSession || activeMatch || isWeekPlanningLocked(gameState)) return;
    const newState = resolveSeasonEventChoice(gameState, eventId, choiceIndex);
    if (newState === gameState) return;
    set({ gameState: newState });
    if (runtime.persistenceEnabled && get().gameState === newState) {
      queueGameplayAutosave(snapshotPersistedGameState(newState), set);
    }
  },

  advanceWeek: () => {
    const { gameState } = get();
    if (!gameState || gameState.finances?.agencySolvency?.status === "bankrupt") return;

    // Checkpoint autosave before processing — if the game crashes during week
    // simulation the player has a save from immediately before.
    if (runtime.persistenceEnabled && !isBatchAdvanceInProgress()) {
      void flushGameplayAutosave(snapshotPersistedGameState(gameState), set).catch((err) => {
        console.warn("Pre-advance checkpoint autosave failed:", err);
      });
    }

    const simState = get().weekSimulation;
    const pendingFixtureIds = simState && gameState.scout.primarySpecialization !== "youth"
      ? get().getPendingMatches(simState.settleFixturesWithStandingInstructions)
      : [];
    const preflight = evaluateWeekAdvancePreflight({
      hasWeekSimulation: Boolean(simState),
      hasPendingDayInteractions: simState?.dayResults.some((day) => isDayInteractionPending(day)) ?? false,
      demoLimitReached: isDemoLimitReached(gameState.currentSeason),
      hasPendingInteractiveMatch: pendingFixtureIds.length > 0,
    });

    // Keep progression consistent across all entry points:
    // advancing a week must flow through day-by-day simulation first.
    if (preflight.kind === "start-week-simulation") {
      get().startWeekSimulation();
      return;
    }
    if (preflight.kind === "await-day-interaction") {
      return;
    }

    // ── Demo limit gate ────────────────────────────────────────────────────
    if (preflight.kind === "show-demo-end") {
      set({ currentScreen: "demoEnd" as GameScreen });
      return;
    }

    // Personal fixture bookings open the live Watch before weekly settlement.
    if (preflight.kind === "start-pending-match") {
      if (pendingFixtureIds.length > 0) {
        // Launch the first unplayed fixture. The user will call endMatch(), which
        // records it in playedFixtures. They then click "Advance Week" again and
        // this gate re-evaluates — eventually clearing all pending matches.
        get().startMatch(pendingFixtureIds[0]);
        return;
      }
    }

    // Non-match interactive sessions are optional, but skipped sessions now
    // incur opportunity-cost penalties in the modifier aggregation stage below.

    const {
      rng,
      scheduledTravelActivity,
      weekResult,
      qualityRollsByDay,
      qualityByType,
    } = prepareWeeklyActivityResolution(gameState);




    const simChoices = get().weekSimulation;
    const activityModifiers = createWeeklyChoiceModifiers({
      gameState,
      weekSimulation: simChoices,
    });
    const {
      discoveryModifiers: choiceDiscoveryModifiers,
      profileModifiers: choiceProfileModifiers,
      anomalyModifiers: choiceAnomalyModifiers,
      relationshipModifiers: choiceRelationshipModifiers,
      reportQualityModifiers: choiceReportQualityModifiers,
      focusDepthByType: choiceFocusDepthByType,
      focusedPlayersByType: choiceFocusedPlayersByType,
      completedInteractiveIds,
      completedLiveActivityTypes,
    } = activityModifiers;

    // This serializable identity is telemetry/worker-protocol metadata only.
    // The mature synchronous transaction below remains authoritative until a
    // complete worker implementation can preserve every interaction gate.
    const weeklyTransaction = createWeeklyTransactionJob(gameState);
    const weeklyPipeline = createWeeklySimulationPipeline(gameState, {
      transaction: weeklyTransaction,
    });
    const readDiagnosticNow = (): number => (
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now()
    );
    const noteActivityDiagnostic = (
      key: string,
      value: string | number | boolean | null | undefined,
    ): void => {
      weeklyPipeline.noteDiagnostic(`activityResolution.${key}`, value);
    };
    const runActivityDiagnosticStep = <T>(
      key: string,
      execute: () => T,
    ): T => {
      const startedAtMs = readDiagnosticNow();
      try {
        return execute();
      } finally {
        noteActivityDiagnostic(
          `${key}Ms`,
          Math.round(Math.max(0, readDiagnosticNow() - startedAtMs) * 10) / 10,
        );
      }
    };
    weeklyPipeline.enter("activity-resolution");
    noteActivityDiagnostic(
      "scheduledActivities",
      gameState.schedule.activities.filter((activity) => activity !== null).length,
    );
    noteActivityDiagnostic(
      "scheduledActivityTypes",
      gameState.schedule.activities
        .map((activity) => activity?.type)
        .filter((activityType): activityType is Activity["type"] => Boolean(activityType))
        .join("|"),
    );
    noteActivityDiagnostic(
      "workActivities",
      gameState.schedule.activities.filter(
        (activity) => activity !== null && activity.type !== "rest",
      ).length,
    );
    noteActivityDiagnostic("completedInteractiveIds", completedInteractiveIds.size);
    noteActivityDiagnostic("completedLiveActivityTypes", completedLiveActivityTypes.size);

    applyWeeklyStrategyAndInteractiveModifiers(
      { gameState, weekSimulation: simChoices },
      activityModifiers,
    );

    let updatedScout = applyWeekResults(gameState.scout, weekResult);
    const priorPerkIds = new Set(gameState.scout.unlockedPerks ?? []);
    const newlyUnlockedPerks = updatedScout.unlockedPerks
      .filter((perkId) => !priorPerkIds.has(perkId))
      .map((perkId) => ALL_PERKS.find((perk) => perk.id === perkId))
      .filter((perk): perk is NonNullable<typeof perk> => !!perk);

      // Central equipment bonus aggregation for the week
      const weekEquipBonuses = gameState.finances?.equipment
        ? getActiveEquipmentBonuses(gameState.finances.equipment.loadout)
        : undefined;
      const scoutHomeCountry = getScoutHome(gameState.scout);

    // Issue 5c+5d: Apply tool fatigue reduction bonuses
    const weekToolBonuses = getActiveToolBonuses(gameState.unlockedTools);
    const hasReportActivity = gameState.schedule.activities.some(
      (activity) => activity?.type === "writeReport" || activity?.type === "writePlacementReport",
    );
    const workActivityCount = gameState.schedule.activities.filter(
      (activity) => activity !== null && activity.type !== "rest",
    ).length;
    const fatigueReduction = hasReportActivity
      ? weekToolBonuses.fatigueReduction ?? 0
      : 0;
    const workflowFatigueReduction = workActivityCount >= 3
      ? weekToolBonuses.workflowFatigueReduction ?? 0
      : 0;

      // Equipment fatigueReduction: per-activity-type reductions from equipped items
      let equipFatigueReduction = 0;
      if (weekEquipBonuses?.fatigueReduction) {
        const seenTypes = new Set<string>();
        for (const activity of gameState.schedule.activities) {
          if (activity && !seenTypes.has(activity.type)) {
            seenTypes.add(activity.type);
            const activityBonuses = gameState.finances?.equipment && (
              activity.type === "travel"
              || activity.type === "internationalTravel"
              || activity.type === "attendMatch"
            )
              ? getContextualEquipmentBonuses(
                  gameState.finances.equipment.loadout,
                  {
                    scoutHomeCountry,
                    country: activity.type === "attendMatch"
                      ? (scheduledTravelActivity?.targetId ?? scoutHomeCountry)
                      : activity.targetId,
                  },
                )
              : weekEquipBonuses;
            const activityReduction = activityBonuses?.fatigueReduction[activity.type] ?? 0;
            if (activityReduction > 0) equipFatigueReduction += activityReduction;
          }
        }
      }

    if (
      fatigueReduction > 0
      || (weekToolBonuses.travelFatigueReduction ?? 0) > 0
      || workflowFatigueReduction > 0
      || equipFatigueReduction > 0
    ) {
      // Check if any travel activities were scheduled this week
      const hasTravelActivity = gameState.schedule.activities.some(
        (a) => a?.type === "internationalTravel" || a?.type === "travel",
      );
      const travelFatigueReduction = hasTravelActivity
        ? Math.max(
            0,
            Math.round(
              Math.max(0, weekResult.fatigueChange)
              * (weekToolBonuses.travelFatigueReduction ?? 0),
            ),
          )
        : 0;
      const totalReduction = fatigueReduction
        + workflowFatigueReduction
        + travelFatigueReduction
        + equipFatigueReduction;
      if (totalReduction > 0) {
        updatedScout = {
          ...updatedScout,
          fatigue: Math.max(0, updatedScout.fatigue - totalReduction),
        };
      }
    }

    // Tick insight cooldown
    const currentInsightForTick = updatedScout.insightState;
    if (currentInsightForTick) {
      updatedScout = {
        ...updatedScout,
        insightState: tickCooldown(currentInsightForTick),
      };
    }

    // Accumulate Insight Points earned during the week
    if (weekResult.insightPointsEarned > 0) {
      const insightForAccum = updatedScout.insightState ?? createInsightState();
      const ipCapacity = calculateCapacity(updatedScout.attributes.intuition);
      updatedScout = {
        ...updatedScout,
        insightState: accumulateInsight(insightForAccum, weekResult.insightPointsEarned, ipCapacity),
      };
    }

    let stateWithScheduleApplied = {
      ...gameState,
      scout: updatedScout,
      inbox: updatedScout.specializationLevel > gameState.scout.specializationLevel
        ? [
            ...gameState.inbox,
            {
              id: `specialization-level-${updatedScout.specializationLevel}-s${gameState.currentSeason}w${gameState.currentWeek}`,
              week: gameState.currentWeek,
              season: gameState.currentSeason,
              type: "performance" as const,
              title: `${updatedScout.primarySpecialization === "youth" ? "Youth Scouting" : "Scouting"} Mastery: Level ${updatedScout.specializationLevel}`,
              body: newlyUnlockedPerks.length > 0
                ? `Your fieldwork unlocked ${newlyUnlockedPerks.map((perk) => perk.name).join(", ")}. ${newlyUnlockedPerks.map((perk) => perk.description).join(" ")}`
                : "Continued fieldwork has deepened your specialization mastery.",
              read: false,
              actionRequired: false,
            },
          ]
        : gameState.inbox,
    };

    // ── Process week results for new activity types ─────────────────────────

    stateWithScheduleApplied = runActivityDiagnosticStep(
      "relationshipActivities",
      () => processWeeklyRelationshipActivities({
        state: stateWithScheduleApplied,
        sourceState: gameState,
        result: weekResult,
        relationshipModifiers: choiceRelationshipModifiers,
      }),
    );

    // d2) Free agent outreach — direct, schedule-driven discovery pressure.
    // This makes the calendar activity materially different from passive weekly
    // pool discovery by surfacing immediate leads tied to player choices.
    noteActivityDiagnostic("freeAgentOutreachExecuted", weekResult.freeAgentOutreachExecuted);
    runActivityDiagnosticStep("freeAgentOutreach", () => {
      if (weekResult.freeAgentOutreachExecuted <= 0 || !stateWithScheduleApplied.freeAgentPool) {
        noteActivityDiagnostic("freeAgentCandidates", 0);
        noteActivityDiagnostic("freeAgentDiscoveries", 0);
        return;
      }
      const qr = qualityByType.get("freeAgentOutreach");
      const qualityDiscoveryMod = qr?.discoveryModifier ?? 0;
      const choiceDiscoveryMod = choiceDiscoveryModifiers.get("freeAgentOutreach") ?? 0;
      const totalDiscoveryBudget = Math.max(
        1,
        weekResult.freeAgentOutreachExecuted + qualityDiscoveryMod + choiceDiscoveryMod,
      );
      const focusIds = new Set(choiceFocusedPlayersByType.get("freeAgentOutreach") ?? []);
      const candidates = stateWithScheduleApplied.freeAgentPool.agents.filter(
        (agent) => agent.status === "available" && !agent.discoveredByScout,
      );
      noteActivityDiagnostic("freeAgentCandidates", candidates.length);
      noteActivityDiagnostic("freeAgentDiscoveryBudget", totalDiscoveryBudget);
      const prioritized = [...candidates].sort((a, b) => {
        const aFocus = focusIds.has(a.playerId) ? 1 : 0;
        const bFocus = focusIds.has(b.playerId) ? 1 : 0;
        if (aFocus !== bFocus) return bFocus - aFocus;
        const interestDelta = b.npcInterest.length - a.npcInterest.length;
        if (interestDelta !== 0) return interestDelta;
        return b.weeksInPool - a.weeksInPool;
      });
      const discoveredNow = prioritized.slice(0, totalDiscoveryBudget);
      noteActivityDiagnostic("freeAgentDiscoveries", discoveredNow.length);

      if (discoveredNow.length <= 0) return;
      const discoveredIds = new Set(discoveredNow.map((agent) => agent.playerId));
      const updatedAgents = stateWithScheduleApplied.freeAgentPool.agents.map((agent) =>
        discoveredIds.has(agent.playerId)
          ? { ...agent, discoveredByScout: true, discoverySource: "contactTip" as const }
          : agent,
      );
      const outreachMessages: InboxMessage[] = [];
      for (const [idx, agent] of discoveredNow.entries()) {
        const player = stateWithScheduleApplied.players[agent.playerId];
        if (!player) continue;
        const formerClub = stateWithScheduleApplied.clubs[agent.releasedFrom];
        const formerClubName = formerClub?.name ?? "an unknown club";
        const qualityPrefix = qr && idx === 0 ? `${qr.narrative}\n\n` : "";
        outreachMessages.push({
          id: `fa-outreach-${agent.playerId}-w${stateWithScheduleApplied.currentWeek}-${idx}`,
          week: stateWithScheduleApplied.currentWeek,
          season: stateWithScheduleApplied.currentSeason,
          type: "news" as const,
          title: `Free Agent Lead: ${player.firstName} ${player.lastName}`,
          body: `${qualityPrefix}Your outreach work surfaced ${player.firstName} ${player.lastName} (${player.position}, ${player.age}) after release from ${formerClubName}. This player is now in your known free agent pool.`,
          read: false,
          actionRequired: false,
          relatedId: player.id,
          relatedEntityType: "player" as const,
        });
      }

      stateWithScheduleApplied = {
        ...stateWithScheduleApplied,
        freeAgentPool: {
          ...stateWithScheduleApplied.freeAgentPool,
          agents: updatedAgents,
        },
        inbox: [...stateWithScheduleApplied.inbox, ...outreachMessages],
      };
    });

    // d3) Loan activity counters → reputation bumps
    if (weekResult.loanMonitoringExecuted > 0) {
      const monitoringRep = weekResult.loanMonitoringExecuted * 1;
      stateWithScheduleApplied = {
        ...stateWithScheduleApplied,
        scout: recordReputationChange(stateWithScheduleApplied.scout, {
          ...careerDate(gameState), id: `loan-monitoring:${gameState.currentSeason}:${gameState.currentWeek}`,
          label: "Completed scheduled loan monitoring",
        }, monitoringRep),
      };
    }

    // e) Write Reports — process scheduled writeReport activities into actual reports
    noteActivityDiagnostic("reportsWritten", weekResult.reportsWritten.length);
    stateWithScheduleApplied = runActivityDiagnosticStep(
      "reportActivities",
      () => processWeeklyReportActivities({
        state: stateWithScheduleApplied,
        playerIds: weekResult.reportsWritten,
        qualityModifier: choiceReportQualityModifiers.get("writeReport") ?? 0,
        equipmentQualityBonus: weekEquipBonuses?.reportQuality ?? 0,
      }),
    );

    // f) Activity feedback — narrative-driven feedback using quality rolls
    stateWithScheduleApplied = runActivityDiagnosticStep(
      "activityFeedback",
      () => processWeeklyActivityFeedback({
        state: stateWithScheduleApplied,
        qualityRolls: qualityRollsByDay,
        weekResult,
      }),
    );

    const observationActivities = runActivityDiagnosticStep(
      "observationActivities",
      () => processWeeklyObservationActivities({
        gameState,
        state: stateWithScheduleApplied,
        weekResult,
        equipmentBonuses: weekEquipBonuses,
        qualityByType,
        completedInteractiveIds,
        completedLiveActivityTypes,
        venueDays: activityModifiers.venueDays,
        discoveryModifiers: choiceDiscoveryModifiers,
        profileModifiers: choiceProfileModifiers,
        anomalyModifiers: choiceAnomalyModifiers,
        relationshipModifiers: choiceRelationshipModifiers,
        reportQualityModifiers: choiceReportQualityModifiers,
        focusDepthByType: choiceFocusDepthByType,
        focusedPlayersByType: choiceFocusedPlayersByType,
        weekSimulation: simChoices,
        noteDiagnostic: (key, value) => {
          noteActivityDiagnostic(`observation.${key}`, value);
        },
      }),
    );
    stateWithScheduleApplied = resolveCasePractice(observationActivities.state);

    stateWithScheduleApplied = runActivityDiagnosticStep(
      "placementResolution",
      () => processWeeklyPlacementResolution({
        sourceState: gameState,
        state: stateWithScheduleApplied,
        weekResult,
      }),
    );

    // h) New contact generation — every 8th week, 30% chance
    // Academy briefs age every week: pressure rises, expired opportunities
    // close, and a bounded number of new club needs enter the market.
    let academyBriefSeasonLength = 0;
    runActivityDiagnosticStep("academyBriefRefresh", () => {
      academyBriefSeasonLength = Math.max(
        stateWithScheduleApplied.currentWeek,
        getSeasonLength(
          stateWithScheduleApplied.fixtures,
          stateWithScheduleApplied.currentSeason,
        ),
      );
      const academyBriefDate = nextGameWeek(
        stateWithScheduleApplied.currentWeek,
        stateWithScheduleApplied.currentSeason,
        academyBriefSeasonLength,
      );
      const academyBriefCapacity = deriveYouthRecruitmentBriefCapacity(
        getWorldConditionModifiers(stateWithScheduleApplied).opportunityMultiplier,
      );
      const briefCycle = advanceYouthRecruitmentBriefs(
        stateWithScheduleApplied.youthRecruitmentBriefs,
        academyBriefDate.week,
        academyBriefDate.season,
        academyBriefSeasonLength,
        academyBriefCapacity,
      );
      const replacementBriefs = generateYouthRecruitmentBriefs(
        createRNG(`${stateWithScheduleApplied.seed}-academy-brief-refresh-s${academyBriefDate.season}w${academyBriefDate.week}`),
        Object.values(stateWithScheduleApplied.clubs),
        stateWithScheduleApplied.players,
        academyBriefDate.week,
        academyBriefDate.season,
        briefCycle.briefs,
        academyBriefCapacity,
        academyBriefSeasonLength,
        stateWithScheduleApplied.seed,
        stateWithScheduleApplied.runManifest,
        stateWithScheduleApplied.scout.careerPath === "club" ? stateWithScheduleApplied.scout.currentClubId : undefined,
      );
      noteActivityDiagnostic("academyBriefCapacity", academyBriefCapacity);
      noteActivityDiagnostic("academyBriefExpired", briefCycle.expiredIds.length);
      noteActivityDiagnostic("academyBriefOpened", replacementBriefs.length);
      const recruitmentBriefs = {
        ...briefCycle.briefs,
        ...Object.fromEntries(replacementBriefs.map((brief) => [brief.id, brief])),
      };
      const briefMessages: InboxMessage[] = [
        ...briefCycle.expiredIds.map((briefId) => {
          const brief = briefCycle.briefs[briefId];
          const clubName = brief ? stateWithScheduleApplied.clubs[brief.clubId]?.name : undefined;
          return {
            id: `academy-brief-expired-${briefId}`,
            week: academyBriefDate.week,
            season: academyBriefDate.season,
            type: "event" as const,
            title: "Academy Brief Expired",
            body: `${clubName ?? "A client club"} closed its ${brief?.requiredPositions.join("/") ?? "youth"} request. Waiting for certainty carried an opportunity cost.`,
            read: false,
            actionRequired: false,
          };
        }),
        ...replacementBriefs.map((brief) => ({
          id: `academy-brief-opened-${brief.id}`,
          week: academyBriefDate.week,
          season: academyBriefDate.season,
          type: "event" as const,
          title: `New Academy Brief: ${brief.requiredPositions.join("/")}`,
          body: `${stateWithScheduleApplied.clubs[brief.clubId]?.name ?? "A client club"} needs a ${brief.requiredPositions.join("/")} prospect by Season ${brief.expiresSeason}, Week ${brief.expiresWeek}. Rival pressure is ${brief.competitionPressure}/100.`,
          read: false,
          actionRequired: false,
        })),
      ];
      stateWithScheduleApplied = {
        ...stateWithScheduleApplied,
        youthRecruitmentBriefs: recruitmentBriefs,
        inbox: briefMessages.length > 0
          ? [...stateWithScheduleApplied.inbox, ...briefMessages]
          : stateWithScheduleApplied.inbox,
      };
    });

    // Complete due one- and two-season reviews from canonical movement,
    // appearance/rating, and injury history. Hidden ability is never read.
    stateWithScheduleApplied = processScoutingDecisionReviews(stateWithScheduleApplied);
    let recommendationReviews = { ...stateWithScheduleApplied.recommendationReviews };
    let reviewedScout = stateWithScheduleApplied.scout;
    let reviewedAlumni = stateWithScheduleApplied.alumniRecords;
    const reviewMessages: InboxMessage[] = [];
    const completedReviewNotifications: Array<{
      review: GameState["recommendationReviews"][string];
      player: Player;
    }> = [];
    const dueRecommendationReviews = Object.values(recommendationReviews).filter((review) => {
      if (review.status !== "scheduled" || review.origin === "decision") return false;
      return stateWithScheduleApplied.currentSeason > review.dueSeason
        || (
          stateWithScheduleApplied.currentSeason === review.dueSeason
          && stateWithScheduleApplied.currentWeek >= review.dueWeek
        );
    });
    noteActivityDiagnostic("dueRecommendationReviews", dueRecommendationReviews.length);
    const movementHistoryByPlayerId = new Map<
      string,
      typeof stateWithScheduleApplied.playerMovementHistory
    >();
    const careerInterventionsByPlayerId = new Map<
      string,
      ReturnType<typeof collectCareerInterventionEvidence>
    >();
    const recommendationEvidenceStartedAtMs = readDiagnosticNow();
    if (dueRecommendationReviews.length > 0) {
      const dueReviewPlayerIds = new Set(
        dueRecommendationReviews.map((review) => review.playerId),
      );
      noteActivityDiagnostic("dueRecommendationReviewPlayers", dueReviewPlayerIds.size);
      for (const movement of stateWithScheduleApplied.playerMovementHistory) {
        if (!dueReviewPlayerIds.has(movement.playerId)) continue;
        const movements = movementHistoryByPlayerId.get(movement.playerId) ?? [];
        movements.push(movement);
        movementHistoryByPlayerId.set(movement.playerId, movements);
      }
      for (const intervention of collectCareerInterventionEvidence(
        stateWithScheduleApplied,
        dueReviewPlayerIds,
      )) {
        const interventions = careerInterventionsByPlayerId.get(intervention.playerId) ?? [];
        interventions.push(intervention);
        careerInterventionsByPlayerId.set(intervention.playerId, interventions);
      }
    }
    noteActivityDiagnostic(
      "recommendationEvidenceMs",
      Math.round(Math.max(0, readDiagnosticNow() - recommendationEvidenceStartedAtMs) * 10) / 10,
    );
    const recommendationMovementEntries = Array.from(
      movementHistoryByPlayerId.values(),
      (movements) => movements.length,
    ).reduce((sum, count) => sum + count, 0);
    const recommendationInterventionEntries = Array.from(
      careerInterventionsByPlayerId.values(),
      (interventions) => interventions.length,
    ).reduce((sum, count) => sum + count, 0);
    noteActivityDiagnostic("recommendationMovementEntries", recommendationMovementEntries);
    noteActivityDiagnostic(
      "recommendationInterventionEntries",
      recommendationInterventionEntries,
    );
    runActivityDiagnosticStep("recommendationReviewCompletion", () => {
      for (const review of dueRecommendationReviews) {
        const scoutingCase = stateWithScheduleApplied.scoutingCases[review.caseId];
        const sourceReport = stateWithScheduleApplied.reports[review.reportId];
        const placementReport = scoutingCase?.placementReportIds
          .map((id) => stateWithScheduleApplied.placementReports[id])
          .find((placement) =>
            placement?.reportId === review.reportId
            && placement.targetClubId === review.clubId
            && placement.clubResponse === "accepted"
          );
        const clubDecision = placementReport?.decisionId
          ? stateWithScheduleApplied.clubDecisions[placementReport.decisionId]
          : undefined;
        const reviewedPlayer = stateWithScheduleApplied.players[review.playerId]
          ?? stateWithScheduleApplied.retiredPlayers[review.playerId];
        if (!scoutingCase || !sourceReport || !placementReport || !clubDecision || !reviewedPlayer) {
          continue;
        }
        const caseReports = scoutingCase.reportIds.map((id) => stateWithScheduleApplied.reports[id])
          .filter((candidate): candidate is ScoutReport => Boolean(candidate));
        const alumnusIndex = reviewedAlumni.findIndex((record) =>
          record.playerId === review.playerId && record.placementReportId === placementReport.id);
        const alumnus = reviewedAlumni[alumnusIndex];
        const result = completeAcademyRecommendationReview({
          review,
          scoutingCase,
          report: sourceReport,
          caseReports,
          placementReport,
          clubDecision,
          player: reviewedPlayer,
          alumniStats: alumnus?.seasonStats,
          movementHistory: movementHistoryByPlayerId.get(review.playerId) ?? [],
          careerInterventions: careerInterventionsByPlayerId.get(review.playerId) ?? [],
          currentWeek: stateWithScheduleApplied.currentWeek,
          currentSeason: stateWithScheduleApplied.currentSeason,
          seasonLength: academyBriefSeasonLength,
        });
        if (result.status !== "completed") continue;
        recommendationReviews[result.review.id] = result.review;
        if (alumnus) {
          const credit = settlePlacementReviewLearning(reviewedScout, alumnus, sourceReport, placementReport, result.review, caseReports,
            movementHistoryByPlayerId.get(review.playerId) ?? []);
          if (credit.record !== alumnus) {
            if (reviewedAlumni === stateWithScheduleApplied.alumniRecords) reviewedAlumni = [...reviewedAlumni];
            reviewedAlumni[alumnusIndex] = credit.record;
            reviewedScout = credit.scout;
          }
        }
        completedReviewNotifications.push({
          review: result.review,
          player: reviewedPlayer,
        });
      }
    });
    noteActivityDiagnostic("completedRecommendationReviews", completedReviewNotifications.length);
    const sourceCalibration = runActivityDiagnosticStep(
      "sourceCalibration",
      () => (completedReviewNotifications.length > 0
        ? calibrateSourceEvidenceFromReviews({
            npcReports: stateWithScheduleApplied.npcReports,
            contactIntel: stateWithScheduleApplied.contactIntel,
            reviews: completedReviewNotifications.map(({ review }) => review),
          })
        : {
            npcReports: stateWithScheduleApplied.npcReports,
            contactIntel: stateWithScheduleApplied.contactIntel,
            calibratedClaimIds: [],
            calibratedClaimIdsByReviewId: {},
          }),
    );
    noteActivityDiagnostic("calibratedSourceClaims", sourceCalibration.calibratedClaimIds.length);
    for (const { review, player: reviewedPlayer } of completedReviewNotifications) {
      const calibratedClaimIds = sourceCalibration.calibratedClaimIdsByReviewId[review.id] ?? [];
      reviewMessages.push({
        id: `recommendation-review-${review.id}`,
        week: stateWithScheduleApplied.currentWeek,
        season: stateWithScheduleApplied.currentSeason,
        type: "feedback",
        title: `${review.checkpoint === "oneSeason" ? "One-Season" : "Two-Season"} Recommendation Review`,
        body: `Your recommendation for ${reviewedPlayer.firstName} ${reviewedPlayer.lastName} ${review.overallScore !== undefined ? `scored ${review.overallScore}/100` : "cannot yet be scored from the recorded outcomes"}. ${(review.findings ?? []).join(" ")}${calibratedClaimIds.length > 0 ? ` ${calibratedClaimIds.length} attributed source claim${calibratedClaimIds.length === 1 ? " was" : "s were"} calibrated against the observable outcome.` : ""}`,
        read: false,
        actionRequired: false,
        relatedId: reviewedPlayer.id,
        relatedEntityType: "player",
      });
    }
    stateWithScheduleApplied = {
      ...stateWithScheduleApplied,
      recommendationReviews,
      npcReports: sourceCalibration.npcReports,
      contactIntel: sourceCalibration.contactIntel,
      scout: reviewedScout,
      alumniRecords: reviewedAlumni,
      inbox: reviewMessages.length > 0
        ? [...stateWithScheduleApplied.inbox, ...reviewMessages]
        : stateWithScheduleApplied.inbox,
    };

    if (stateWithScheduleApplied.currentWeek % 8 === 0) {
      const contactRng = createRNG(
        `${gameState.seed}-newcontact-${gameState.currentWeek}-${gameState.currentSeason}`,
      );
      if (contactRng.nextFloat(0, 1) < 0.3) {
        const contactTypes: Array<"agent" | "scout" | "clubStaff" | "journalist" | "academyCoach" | "sportingDirector"> = [
          "agent", "scout", "clubStaff", "journalist", "academyCoach", "sportingDirector",
        ];
        const type = contactRng.pick(contactTypes);
        const org = pickContactOrganization(type, contactRng);
        const newContact = generateContactForType(
          contactRng,
          type,
          org,
          getScoutHome(gameState.scout),
        );
        const knownIds = seedKnownPlayersForContact(
          contactRng,
          newContact,
          stateWithScheduleApplied,
        );
        const contactWithPlayers = { ...newContact, knownPlayerIds: knownIds };
        const contactMsg: InboxMessage = {
          id: `new-contact-${newContact.id}`,
          week: stateWithScheduleApplied.currentWeek,
          season: stateWithScheduleApplied.currentSeason,
          type: "event" as const,
          title: `New Contact: ${newContact.name}`,
          body: `You've been introduced to ${newContact.name} (${type}) from ${org}${newContact.region ? `, covering ${newContact.region}` : ""}. They know ${knownIds.length} player${knownIds.length !== 1 ? "s" : ""} and appear in your contact network.`,
          read: false,
          actionRequired: false,
          relatedId: newContact.id,
          relatedEntityType: "contact" as const,
        };
        stateWithScheduleApplied = {
          ...stateWithScheduleApplied,
          contacts: { ...stateWithScheduleApplied.contacts, [newContact.id]: contactWithPlayers },
          inbox: [...stateWithScheduleApplied.inbox, contactMsg],
        };
      }
    }

    // ── Process cross-country transfers (only when multiple countries are active) ──
    // ── Process international system — generate/expire assignments periodically ──
    const internationalRng = createRNG(
      `${gameState.seed}-international-${gameState.currentWeek}-${gameState.currentSeason}`,
    );
    const internationalResult = processInternationalWeek(
      internationalRng,
      stateWithScheduleApplied.scout,
      stateWithScheduleApplied,
      stateWithScheduleApplied.internationalAssignments,
    );

    // Surface new international assignments as inbox messages so the player is notified
    const retainedAssignments = stateWithScheduleApplied.internationalAssignments.filter(
      (assignment) => !internationalResult.expiredAssignmentIds.includes(assignment.id),
    );
    const updatedAssignments = [...retainedAssignments, ...internationalResult.newAssignments];
    let stateWithInternational = {
      ...stateWithScheduleApplied,
      internationalAssignments: updatedAssignments,
    };
    if (internationalResult.newAssignments.length > 0) {
      const newMessages: InboxMessage[] = internationalResult.newAssignments.map((assignment) => ({
        id: `assignment-${assignment.id}`,
        week: stateWithScheduleApplied.currentWeek,
        season: stateWithScheduleApplied.currentSeason,
        type: "assignment" as const,
        title: `International Assignment: ${assignment.country}`,
        body: assignment.description,
        read: false,
        actionRequired: true,
        relatedId: assignment.id,
        relatedEntityType: "assignment" as const,
      }));
      stateWithInternational = {
        ...stateWithInternational,
        inbox: [...stateWithScheduleApplied.inbox, ...newMessages],
      };
    }

    // ── Phase 2: Finance, Rivals, Narrative Events, Tools ──────────────────

    weeklyPipeline.enter("world-systems");
    let stateWithPhase2 = stateWithInternational;

    // 1. Process finances at the competition's twelve financial period closes.
    //    Difficulty modifiers adjust income and expenses.
    if (stateWithPhase2.finances) {
      const finances = settleWeeklyOperatingCash(
        stateWithPhase2.finances, stateWithPhase2.scout, stateWithPhase2.currentWeek, stateWithPhase2.currentSeason,
        getSeasonLength(stateWithPhase2.fixtures, stateWithPhase2.currentSeason), stateWithPhase2.difficulty, stateWithPhase2,
      );
      stateWithPhase2 = { ...stateWithPhase2, finances };
    }

    // 1a. Economics, marketplace, agency, and career-business processing
    stateWithPhase2 = processWeeklyEconomy(stateWithPhase2, gameState);

    stateWithPhase2 = processWeeklyInfrastructureCosts(stateWithPhase2);

    // 1b. Transfer window urgency — generate urgent assessments during open windows
    // Youth scouts discover talent organically; they don't receive club-driven
    // urgent assessment requests for signed players.
    const activeTransferWindow = stateWithPhase2.transferWindow;
    if (activeTransferWindow?.isOpen && stateWithPhase2.scout.primarySpecialization !== "youth") {
      if (isDeadlineDayPressure(activeTransferWindow, stateWithPhase2.currentWeek)) {
        const deadlineMsg: InboxMessage = {
          id: `deadline-w${stateWithPhase2.currentWeek}-s${stateWithPhase2.currentSeason}`,
          week: stateWithPhase2.currentWeek,
          season: stateWithPhase2.currentSeason,
          type: "news" as const,
          title: "Transfer Deadline Approaching",
          body: "The transfer window closes this week. Clubs are making final decisions — file any outstanding reports now.",
          read: false,
          actionRequired: false,
        };
        stateWithPhase2 = {
          ...stateWithPhase2,
          inbox: [...stateWithPhase2.inbox, deadlineMsg],
        };
      }
    }

    // 1b. Advance multi-round youth showcase tournament brackets & weekly market exposure drift
    const bracketTick = advanceTournamentBrackets(stateWithPhase2);
    stateWithPhase2 = {
      ...stateWithPhase2,
      youthTournaments: bracketTick.youthTournaments,
      unsignedYouth: bracketTick.unsignedYouth,
      prospectMarketExposure: bracketTick.prospectMarketExposure,
      inbox: bracketTick.inbox,
    };
    stateWithPhase2 = {
      ...stateWithPhase2,
      prospectMarketExposure: advanceProspectMarketExposureWeekly(stateWithPhase2),
    };

    // 2. Process the persistent organization layer before individual rivals.
    // The resulting pressure is ephemeral for this week, while the action,
    // agenda progression, opportunity, and fact all survive save/load.
    const rivalLifecycle = runWeeklyRivalLifecycle({
      state: stateWithPhase2,
      seedSource: gameState,
    });
    stateWithPhase2 = rivalLifecycle.state;
    const {
      rivalOpportunity,
      rivalCampaignWeek,
      rivalAlertCount,
    } = rivalLifecycle;

    // 3. Arbitrate standalone events, storylines, world arcs, and rival pressure.
    // 3b. Storyline system — trigger new storylines and advance active ones
    stateWithPhase2 = runWeeklyNarrativeArbitration({
      state: stateWithPhase2,
      rivalOpportunity,
      rivalCampaignWeek,
    }).state;

    // 4. Check for newly unlocked tools
    const toolRng = createRNG(
      `${gameState.seed}-tools-${gameState.currentWeek}-${gameState.currentSeason}`,
    );
    void toolRng; // deterministic seed; unlock check is pure
    const newlyUnlocked = checkToolUnlocks(
      stateWithPhase2.scout,
      stateWithPhase2.unlockedTools,
      stateWithPhase2.careerChronology?.completedSeasons ?? stateWithPhase2.legacyScore?.totalSeasons ?? 0,
    );
    if (newlyUnlocked.length > 0) {
      const toolMessages: InboxMessage[] = newlyUnlocked.map((toolId) => ({
        id: `tool-unlocked-${toolId}-w${stateWithPhase2.currentWeek}`,
        week: stateWithPhase2.currentWeek,
        season: stateWithPhase2.currentSeason,
        type: "event" as const,
        title: "New Tool Unlocked",
        body: `You have unlocked a new scouting tool: ${toolId}. Check your tools panel to see the bonuses it provides.`,
        read: false,
        actionRequired: false,
        relatedId: toolId,
        relatedEntityType: "tool" as const,
      }));
      stateWithPhase2 = {
        ...stateWithPhase2,
        unlockedTools: [...stateWithPhase2.unlockedTools, ...newlyUnlocked],
        inbox: [...stateWithPhase2.inbox, ...toolMessages],
      };
    }

    // ── Specialization-specific weekly systems ──────────────────────────────

    stateWithPhase2 = processWeeklySpecializationSystems({
      state: stateWithPhase2,
      analyticsTeamMeetingsExecuted: weekResult.analyticsTeamMeetingsExecuted,
      predictionAccuracyBonus: weekEquipBonuses?.predictionAccuracy ?? 0,
    });

    // ── Core game loop tick ─────────────────────────────────────────────────

    weeklyPipeline.enter("core-world-tick");
    const worldProgression = processWeeklyWorldProgression({
      openingFatigue: gameState.scout.fatigue,
      state: stateWithPhase2,
      bookedTravelExecuted: weekResult.bookedTravelExecuted,
      sourceWeek: gameState.currentWeek,
      sourceSeason: gameState.currentSeason,
      dayResults: simChoices?.dayResults ?? [],
      rng,
    });
    const tickResult = worldProgression.tick;
    let newState = worldProgression.state;

    // ── B10: Link transfers to scout reports for accountability tracking ────
    // Only transfers accepted by the authoritative lifecycle resolver may
    // produce records, bonuses, placement fees, or sell-on payments. A market
    // proposal can still be rejected when a higher-priority lifecycle event
    // resolves for the same player in this tick.
    weeklyPipeline.enter("post-tick-accountability");
    newState = processWeeklyTransferAccountability({
      beforeTick: stateWithPhase2,
      state: newState,
      transfers: tickResult.transfers,
    });
    newState = settleAgencyPlacementWeek(stateWithPhase2, newState, tickResult);
    newState = processWeeklyPostTickSystems({
      beforeWeek: gameState,
      state: newState,
      fixturesPlayed: tickResult.fixturesPlayed,
      alumniMilestones: tickResult.alumniMilestones,
    });
    // ── Season transition: regenerate events, fixtures, and transfer windows ─
    weeklyPipeline.enter("season-rollover");
    const seasonRollover = processWeeklySeasonRollover({
      state: newState,
      beforeTick: stateWithPhase2,
      sourceState: gameState,
      endOfSeasonTriggered: tickResult.endOfSeasonTriggered,
      predictionAccuracyBonus: weekEquipBonuses?.predictionAccuracy ?? 0,
    });
    if (seasonRollover.terminal === "ironman-fired") {
      const receipt = createIronmanDismissal(gameState);
      if (!runtime.persistenceEnabled) {
        set(careerDismissalPatch(receipt));
        return;
      }
      set({ isAdvancingWeek: true });
      void import("@/lib/careerDismissalPersistence")
        .then(({ persistCareerDismissal }) => persistCareerDismissal(receipt))
        .then(committed => {
          if (get().gameState?.careerAttemptId !== gameState.careerAttemptId
            || get().gameState?.createdAt !== gameState.createdAt) return;
          resetGameplayAutosaveWatermark();
          set({ ...careerDismissalPatch(committed), isAdvancingWeek: false });
        })
        .catch(error => {
          if (get().gameState?.careerAttemptId !== gameState.careerAttemptId
            || get().gameState?.createdAt !== gameState.createdAt) return;
          set({ isAdvancingWeek: false, weeklyTransactionError: `Unable to record the Ironman dismissal. ${String(error)}` });
        });
      return;
    }
    const openingWeek = tickResult.endOfSeasonTriggered
      ? processNewWeekConsequences(seasonRollover.state)
      : seasonRollover.state;
    newState = updateUrgentAssessment(openingWeek);
    if (tickResult.endOfSeasonTriggered) {
      newState = {
        ...newState,
        culturalCalendarState: refreshCulturalCalendarState(newState),
      };
    }

    // The season-opening world condition is selected inside the core rollover,
    // after the ordinary brief refresh above. Reconcile once more against that
    // new market so a contraction cannot leave more open work than the player
    // is told the market supports.
    if (tickResult.endOfSeasonTriggered) {
      const seasonOpeningBriefCapacity = deriveYouthRecruitmentBriefCapacity(
        getWorldConditionModifiers(newState).opportunityMultiplier,
      );
      const seasonOpeningBriefCycle = advanceYouthRecruitmentBriefs(
        newState.youthRecruitmentBriefs,
        newState.currentWeek,
        newState.currentSeason,
        getSeasonLength(newState.fixtures, newState.currentSeason),
        seasonOpeningBriefCapacity,
      );
      if (seasonOpeningBriefCycle.expiredIds.length > 0) {
        const existingMessageIds = new Set(newState.inbox.map((message) => message.id));
        const capacityMessages: InboxMessage[] = seasonOpeningBriefCycle.expiredIds
          .flatMap((briefId): InboxMessage[] => {
            const messageId = `academy-brief-expired-${briefId}`;
            if (existingMessageIds.has(messageId)) return [];
            const brief = seasonOpeningBriefCycle.briefs[briefId];
            return [{
              id: messageId,
              week: newState.currentWeek,
              season: newState.currentSeason,
              type: "event" as const,
              title: "Academy Brief Closed",
              body: `${newState.clubs[brief?.clubId ?? ""]?.name ?? "A client club"} closed its ${brief?.requiredPositions.join("/") ?? "youth"} request as the market shifted at the start of the season.`,
              read: false,
              actionRequired: false,
            }];
          });
        newState = {
          ...newState,
          youthRecruitmentBriefs: seasonOpeningBriefCycle.briefs,
          inbox: capacityMessages.length > 0
            ? [...newState.inbox, ...capacityMessages]
            : newState.inbox,
        };
      }
    }

    // Resolved or orphaned narrative prompts must not remain permanently pinned
    // as action-required messages in long-running saves.
    newState = finalizeWeeklyState(gameState, newState);
    newState = settleEmployerTrialFootball(gameState, newState);
    newState = settleGoalkeeperMandateWeek(gameState, newState);
    newState = settleOrdinaryFixtureWeek(gameState, newState, tickResult.fixturesPlayed);
    newState = recordOwnerFollowUps(gameState, newState);
    newState = settlePlacementMinutesReplies(newState, stateWithPhase2, tickResult.fixturesPlayed);
    newState = settleProspectBacking(newState);
    newState = archiveBackingMinutes(newState, stateWithPhase2, tickResult.fixturesPlayed);
    newState = deliverTerritoryStatements(newState, { week: gameState.currentWeek, season: gameState.currentSeason });
    newState = closeAgencySolvency(gameState, newState);
    newState = closeTerritoryPeriod(newState, { week: gameState.currentWeek, season: gameState.currentSeason },
      getSeasonLength(gameState.fixtures, gameState.currentSeason));

    // ── Build week summary for UI feedback ──────────────────────────────────
    completeWeeklyHandoff({
      beforeWeek: gameState,
      state: newState,
      pipeline: weeklyPipeline,
      tickResult,
      weekResult,
      qualityRollsByDay,
      rivalAlertCount,
      newlyUnlockedToolIds: newlyUnlocked,
      set,
      persistenceEnabled:
        runtime.persistenceEnabled && !isBatchAdvanceInProgress(),
      getTutorialState: runtime.getTutorialState,
      queueAutosave: queueGameplayAutosave,
    });

  },

  // ── Quick Scout Mode (F17) ──────────────────────────────────────────────
  // Quick Scout orchestration stays on the canonical weekly transaction.
  ...createWeeklyQuickScoutActions(get, set, { queueAutosave: queueGameplayAutosave }),
  ...createCounterplayActions(get, set),
  ...createWeekSimulationActions(get, set, {
    buildDaySpanInfo,
    buildDayInteraction,
    isQualityRelevantActivity,
    rollDayActivityQuality,
    resolveScoutEffectiveCountry,
    buildScoutQualityDataForState,
    isDayInteractionPending,
  }),

  };
}
