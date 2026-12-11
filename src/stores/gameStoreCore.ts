import { careerDate, recordReputationChange } from "@/engine/career/reputationJournal";
import { careerAttemptIdOf } from "@/engine/career/careerAttempt";
import { careerDismissalPatch } from "./actions/careerDismissal";
import { withActivityGround } from "@/engine/world/observationBooking";
import { hasSchoolMatchEntrants } from "@/engine/world/schoolMatch";
import { availableStaffReferrals } from "@/engine/finance/staffReferralWatch";
import { reportRendererError } from "@/lib/reportRendererError";
import { revealLoadedGamePortraits } from "@/engine/players/portraits/portraitRuntime";
import { create } from "zustand";
import { createNavigationActions } from "./actions/navigationActions";
import { fileRoutineVisit } from "./actions/routineFieldwork";
import { createObservationActionFactory, type ObservationRuntime } from "./actions/observationActionFactory";
import { createReportActions } from "./actions/reportActions";
import { createPlacementAdviceActions } from "./actions/placementAdviceActions";
import { createProgressionActions } from "./actions/progressionActions";
import { createFinanceActions } from "./actions/financeActions";
import { addTerritoryOpportunities } from "@/engine/finance/territoryTrials";
import { createDurableGameplaySetter } from "./actions/durableGameplayCommit";
import { runOwnedSaveLoad } from "./actions/saveLoadOwnership";
import { createDashboardActions } from "./actions/dashboardActions";
import { terminateRegisteredWeeklyWorker as terminateWeeklySimulationWorker } from "@/lib/weeklyWorkerLifecycle";
import type {
  GameState,
  NewGameConfig,
  Activity,
  WeekSchedule,
  Scout,
  Player,
  Observation,
  ScoutReport,
  InboxMessage,
  JobOffer,
  ConvictionLevel,
  FocusSelection,
  MatchPhase,
  NPCScout,
  NPCScoutReport,
  Territory,
  NarrativeEvent,
  RivalScout,
  SeasonEvent,
  DiscoveryRecord,
  ScoutPerformanceSnapshot,
  HiddenIntel,
  AnomalyFlag,
  RetainerContract,
  ConsultingContract,
  OfficeTier,
  AgencyEmployeeRole,
  LoanType,
  LifestyleLevel,
  CareerPath,
  DayResult,
  WeekSimulationState,
  LeaderboardEntry,
  PlayerMatchRating,
  BatchAdvanceResult,
  QuickScoutPriorities,
  DataSubscriptionTier,
  TravelBudgetTier,
  OfficeEquipmentTier,
  TransferRecord,
  TransferAddOn,
  LegacyProfile,
  ActionableGossipItem,
  GossipAction,
  ChainConsequence,
  BoardSatisfactionDelta,
  DifficultyLevel,
  CareerTier,
  GutFeeling,
  StructuredReportInput,
  ManagerMeetingApproach,
  BoardMeetingApproach,
} from "@/engine/core/types";
import type { ObservationSession, SessionFlaggedMoment } from "@/engine/observation/types";
import type { LensType } from "@/engine/observation/types";
import type { InsightActionId, InsightActionResult } from "@/engine/insight/types";
import type { CardEvent } from "@/engine/core/types";
import type { ActivityChoiceId } from "@/engine/core/activityInteractions";
import type { ActivityQualityResult, ActivityQualityTier } from "@/engine/core/activityQuality";
import { classifyStandingZone } from "@/engine/world/relegation";
import { getAttendableFixture, isFixtureInSeason } from "@/engine/world/fixtures";
import { getPlacementPitchOptions } from "@/engine/youth/placement";
import { createLeaderboardEntry, submitLeaderboardEntry } from "@/lib/leaderboard";
import { generateBoardProfile } from "@/engine/firstTeam/boardAI";
import { createRNG } from "@/engine/rng";
import { addCurrentSeasonDecisions, getActiveSeasonEvents } from "@/engine/core/seasonEvents";
import { offerSeasonEventDecisions } from "@/engine/core/seasonEventEffects";
import { generateContactForType } from "@/engine/network/contacts";
import { ACTIVITY_SLOT_COSTS, SUGGESTED_MATCH_LIMIT, getAvailableActivities } from "@/engine/core/calendar";
import { getWeekFixtureIds } from "@/engine/core/gameDate";
import { isLiveEmployerVacancy } from "@/engine/youth/employerVacancy";
import { type DelegationPolicyId, type WeeklyIntentId } from "@/engine/core/weeklyStrategy";
import { getUnlockedPerks } from "@/engine/specializations/perks";
import { applyBalanceTransaction } from "@/engine/finance/expenses";
import type { EquipmentItemId } from "@/engine/finance";
import type { EmployeeAssignment, ClientRelationship } from "@/engine/core/types";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { AUTOSAVE_SLOT } from "@/lib/saveDatabase";
import { loadResultGameState } from "@/lib/saveReadResult";
import { mergePersistedPlayerExperience } from "@/lib/playerExperience";
import type { LoadResult } from "@/lib/saveProvider";
import { getActiveSaveProvider } from "@/lib/activeSaveProvider";
import {
  flushGameplayAutosave,
  queueGameplayAutosave,
  resetGameplayAutosaveWatermark,
  snapshotPersistedGameState,
} from "@/stores/actions/persistGameplayAutosave";
import { useTutorialStore } from "@/stores/tutorialStore";
import { createSessionReflectionResult } from "@/stores/actions/createSessionReflectionResult";
import { reconcileOpeningReportStage } from "@/engine/youth/openingFollowUp";
import { normalizeSavedPlayerDiscipline } from "@/engine/world/saveRetention";
import type { ScenarioProgress } from "@/engine/scenarios";
import {
  generateLegacyProfile as generateLegacyProfileEngine,
  applyLegacyPerks as applyLegacyPerksEngine,
  hasRepresentedCareerCompletionState,
  markCareerVoluntarilyRetired,
  readLegacyProfile,
  writeLegacyProfile,
} from "@/engine/career/legacy";
import { getLatestCareerSignatureSummary } from "@/engine/career/legacySignature";
import {
  getResolvedPlayerIds,
  resolvePlayerEntity,
} from "@/lib/playerResolution";
import { type OpeningCaseChoiceId } from "@/engine/youth/openingCase";

import type {
  ClubStanding,
  GameStoreState,
  SaveSlotSummary,
} from "./gameStoreTypes";
import { isSpecializationAvailableForBuild, resolveGameScreenForBuild } from "./gameScreenScope";

export type {
  ClubStanding,
  GameScreen,
  GameStoreState,
  SaveConflictState,
  SaveSlotSummary,
  WeekSummary,
} from "./gameStoreTypes";

function slotNumberToSaveName(slot: number): string {
  return slot === AUTOSAVE_SLOT ? "autosave" : `slot_${slot}`;
}

function assertEarlyAccessSaveCompatibility(state: GameState): void {
  if (
    !isSpecializationAvailableForBuild(state.scout.primarySpecialization)
    || (state.scout.secondarySpecialization && !isSpecializationAvailableForBuild(state.scout.secondarySpecialization))
  ) {
    throw new Error(
      "This save uses a specialization that is not available in Youth Scout Early Access. The save remains safely stored for a future full-game build.",
    );
  }
}

// ---------------------------------------------------------------------------
// Migration: Player roles, traits & tactical depth expansion
// ---------------------------------------------------------------------------
// Module-level flag to prevent autosave race condition (Fix #24)
let _autosavePending = false;

// Type alias for backward compatibility with external references
type GameStore = GameStoreState;

// World generation crosses several asynchronous boundaries. Keep it
// single-flight so double activation cannot race two careers into one store.
let newGameStartInFlight = false;

// Gameplay screens install the observation generators before offering a watch.
// The menu can navigate and resume a save without loading those catalogues.
let observationRuntime: ObservationRuntime | undefined;
export function installObservationRuntime(runtime: ObservationRuntime) {
  observationRuntime = runtime;
}
function getObservationRuntime(): ObservationRuntime {
  if (!observationRuntime) throw new Error("Observation requires the gameplay store.");
  return observationRuntime;
}

type AttendedMatchActions = ReturnType<typeof import("./actions/matchActions").createMatchActions>;
let attendedMatchActions: AttendedMatchActions | undefined;
export function installAttendedMatchActions(actions: AttendedMatchActions) {
  attendedMatchActions = actions;
}
function matchActions(): AttendedMatchActions {
  if (!attendedMatchActions) throw new Error("Attending a match requires the gameplay store.");
  return attendedMatchActions;
}

type WeeklyActions = ReturnType<typeof import("./actions/weeklyActions").createWeeklyActions>
  & import("./actions/weeklyAsyncActions").WeeklyAsyncActions;
let weeklyActions: WeeklyActions | undefined;
export function installWeeklyActions(actions: WeeklyActions) {
  weeklyActions = actions;
}
function weekActions(): WeeklyActions {
  if (!weeklyActions) throw new Error("Managing a scouting week requires the gameplay store.");
  return weeklyActions;
}

function needsMatchRuntime(raw: unknown): boolean {
  return !attendedMatchActions && typeof raw === "object" && raw !== null && "activeFixtureWatch" in raw
    && !!raw.activeFixtureWatch && !("activeObservationSession" in raw && raw.activeObservationSession);
}

/** Acquire gameplay before committing a restored career. A newer load or career can supersede this one during import. */
async function restoreOwnedCareer(get: () => GameStoreState, result: LoadResult, isCurrent: () => boolean, notice?: string) {
  const raw = loadResultGameState(result);
  if (!observationRuntime || needsMatchRuntime(raw)) await import("./gameStore");
  if (!isCurrent()) return false;
  return (await get().loadGame(raw, notice, result.playerExperience, isCurrent)) === true;
}

export const useMenuGameStore = create<GameStore>((set, get) => ({
  // Navigation
  currentScreen: "mainMenu",
  // Navigation actions (extracted to actions/navigationActions.ts)
  ...createNavigationActions(get, set),
  ...createDashboardActions(get, set),

  // State
  gameState: null,
  isLoaded: false,
  activeMatch: null,
  activeSession: null,
  sessionReturnScreen: null,
  lastReflectionResult: null,
  lastInsightResult: null,
  lastWeekSummary: null,
  batchSummary: null,
  isAdvancingWeek: false,
  activeWeeklyTransactionId: null,
  lastWeeklyExecutionRoute: null,
  lastWeeklyWorkerTelemetry: null,
  weeklyTransactionError: null,
  lastMatchResult: null,
  selectedPlayerId: null,
  playerProfileOrigin: null,
  portfolioReturnView: null,
  selectedFixtureId: null,
  saveSlots: [],
  saveRecoveryCopies: [],
  saveSyncStatus: {
    pendingCount: 0,
    failedCount: 0,
    lastError: null,
    oldestQueuedAt: null,
  },
  isSaving: false,
  isLoadingSave: false,
  activeSaveLoadId: null,
  saveConflict: null,
  isResolvingSaveConflict: false,
  autosaveError: null,
  saveRecoveryNotice: null,
  careerDismissal: null,
  dismissCareerDismissal: () => set({ careerDismissal: null }),

  // Scenario transient state
  selectedScenarioId: null,
  scenarioProgress: null,
  scenarioOutcome: null,
  scenarioOutcomeScenarioId: null,

  // Celebration transient state
  pendingCelebration: null,

  // Transfer Negotiation (F4)
  activeNegotiationId: null,

  // Cross-screen fixture filter
  pendingFixtureClubFilter: null,

  // Cross-screen calendar pre-fill
  pendingCalendarActivity: null,
  pendingNetworkContactId: null,
  pendingRivalOpportunityId: null,
  pendingInternationalCountry: null,

  // Post-submit listing prompt (transient — not persisted)
  requestedReportId: null,
  requestedClientWork: null,
  requestedCareerMomentId: null,
  requestedProspectView: "all",
  pendingListingReportId: null,
  dismissPendingListing: () => {
    useTutorialStore.getState().completeMilestone("checkedInbox");
    set({ pendingListingReportId: null });
  },

  // Report comparison (F11) — transient UI state
  comparisonReportIds: [],
  comparisonPlayerIds: [],

  // Day-by-day simulation state
  weekSimulation: null,

  // Start new game
  startNewGame: async (config) => {
    if (!isSpecializationAvailableForBuild(config.specialization)) {
      throw new Error("Choose Youth Scout to start a career in this Early Access build.");
    }
    if (newGameStartInFlight) return;
    resetGameplayAutosaveWatermark();
    terminateWeeklySimulationWorker();
    set({
      activeMatch: null,
      lastMatchResult: null,
      isAdvancingWeek: false,
      activeWeeklyTransactionId: null,
      activeSaveLoadId: null,
      isLoadingSave: false,
      isResolvingSaveConflict: false,
      lastWeeklyExecutionRoute: null,
      lastWeeklyWorkerTelemetry: null,
      weeklyTransactionError: null,
    });
    newGameStartInFlight = true;
    set({ careerDismissal: null });
    try {
      const [{ startNewCareer }] = await Promise.all([import("./startNewCareer"), import("./gameStore")]);
      await startNewCareer(config, get, set);
    } finally {
      newGameStartInFlight = false;
    }
  },

  loadGame: (rawState, recoveryNotice, playerExperience, ownsLoad) => {
    // Every runtime entrypoint, including direct test/import loads, passes
    // through the same pure and idempotent migration used by save providers.
    const decodedState = reconcileOpeningReportStage(migrateSaveState(rawState));
    const seasonEvents = addCurrentSeasonDecisions(decodedState.seasonEvents, decodedState.currentWeek, decodedState.currentSeason);
    const migratedState = offerSeasonEventDecisions(seasonEvents === decodedState.seasonEvents
      ? decodedState : { ...decodedState, seasonEvents });
    // Provider conflict checks fingerprint the original v5 save. Remove old
    // discipline mirrors only after the player has accepted a career to load.
    normalizeSavedPlayerDiscipline(migratedState);
    assertEarlyAccessSaveCompatibility(migratedState);
    const commitLoaded = () => {
      const scenarioSafeState = revealLoadedGamePortraits(migratedState);
      const allocatedPortraitsOnLoad = scenarioSafeState !== migratedState;
      terminateWeeklySimulationWorker();
      const resumableSession = scenarioSafeState.activeObservationSession ?? null;
      const resumedReflection = resumableSession?.state === "reflection"
        ? createSessionReflectionResult(scenarioSafeState, resumableSession)
        : null;
      // Failed validation must leave the active career's queued save intact.
      const hadPendingAutosave = resetGameplayAutosaveWatermark(scenarioSafeState);
      const openingStage = scenarioSafeState.openingCase?.stage;
      const restoreScreen = resumableSession
        ? "observation"
        : openingStage === "decision"
          ? "openingDiscovery"
          : openingStage === "report"
            ? "reportWriter"
            : "dashboard";
      set({
        comparisonPlayerIds: [],
        gameState: scenarioSafeState,
        saveRecoveryNotice: recoveryNotice ?? null,
        careerDismissal: null,
        isLoaded: true,
        currentScreen: resolveGameScreenForBuild(restoreScreen, true),
        selectedPlayerId: scenarioSafeState.openingCase?.playerId ?? null,
        requestedCareerMomentId: null,
        requestedReportId: null,
        playerProfileOrigin: null,
        portfolioReturnView: null,
        scenarioProgress: null,
        scenarioOutcome: null,
        scenarioOutcomeScenarioId: null,
        pendingCelebration: null,
        activeMatch: null,
        lastMatchResult: null,
        activeSession: resumableSession,
        lastReflectionResult: resumedReflection,
        sessionReturnScreen: resumableSession
          ? resolveGameScreenForBuild("dashboard", true)
          : null,
        weekSimulation: null,
        lastWeekSummary: null,
        batchSummary: null,
        saveConflict: null,
        activeSaveLoadId: null,
        isLoadingSave: false,
        isResolvingSaveConflict: false,
        isAdvancingWeek: false,
        activeWeeklyTransactionId: null,
        lastWeeklyExecutionRoute: null,
        lastWeeklyWorkerTelemetry: null,
        weeklyTransactionError: null,
      });

      if (playerExperience) mergePersistedPlayerExperience(playerExperience);

      const watch = scenarioSafeState.activeFixtureWatch;
      if (!resumableSession && watch) {
        get().startMatch(watch.fixtureId);
        if (!get().activeMatch) set({ gameState: { ...scenarioSafeState, activeFixtureWatch: undefined } });
      }

      if (hadPendingAutosave || allocatedPortraitsOnLoad) {
        // Newly visible legacy/pack bindings must persist with the same live ledger.
        // An already-started old write cannot be cancelled. Commit the loaded
        // career behind it so that old I/O can never become the final autosave.
        const latest = get().gameState ?? scenarioSafeState;
        queueGameplayAutosave(latest, set, latest);
      }

      useTutorialStore.getState().resumeGuidedSession(scenarioSafeState);
      return true;
    };

    const ironman = migratedState.difficulty === "ironman";
    if (!ironman && !needsMatchRuntime(migratedState)) return commitLoaded();

    const checkAndLoad = async (isCurrent: () => boolean) => {
      if (ironman) {
        const { readCareerDismissal } = await import("@/lib/careerDismissalPersistence");
        const ended = await readCareerDismissal(careerAttemptIdOf(migratedState));
        if (!isCurrent()) return;
        if (ended) {
          resetGameplayAutosaveWatermark();
          terminateWeeklySimulationWorker();
          set({ ...careerDismissalPatch(ended), isAdvancingWeek: false, activeWeeklyTransactionId: null });
          return;
        }
      }
      if (needsMatchRuntime(migratedState)) await import("./gameStore");
      if (isCurrent()) return commitLoaded();
    };
    if (ownsLoad) return checkAndLoad(ownsLoad);
    return runOwnedSaveLoad(get, set, "load", async isCurrent => { await checkAndLoad(isCurrent); });
  },

  saveGame: () => {
    const { gameState, activeSession } = get();
    if (!gameState) return null;
    const saved = snapshotPersistedGameState(gameState, activeSession);
    set({ gameState: saved });
    void flushGameplayAutosave(saved, set).catch((err) => {
      console.warn("saveGame: provider persist failed:", err);
      void reportRendererError(err);
    });
    return saved;
  },

  flushGameplaySave: async () => {
    const { gameState, activeSession } = get();
    if (!gameState) return;
    const saved = snapshotPersistedGameState(gameState, activeSession);
    set({ gameState: saved });
    await flushGameplayAutosave(saved, set, { awaitCloudBestEffort: true });
  },

  // Persistence (save provider)
  saveToSlot: async (slot, name) => {
    const { gameState, activeSession } = get();
    if (!gameState) return;
    set({ isSaving: true, saveConflict: null });
    try {
      const saved = {
        ...gameState,
        activeObservationSession: activeSession,
        lastSaved: Date.now(),
      };
      const [provider, { persistGameState }] = await Promise.all([
        getActiveSaveProvider(), import("@/lib/saveProvider"),
      ]);
      const commit = await persistGameState(
        provider,
        slotNumberToSaveName(slot),
        saved,
        name,
      );
      // Saving a snapshot does not authorize restoring it over newer play.
      // Reference checks also protect a different career loaded during I/O.
      set((current) => current.gameState === gameState && current.activeSession === activeSession
        ? {
            gameState: {
              ...current.gameState,
              lastSaved: commit?.record.state.lastSaved ?? saved.lastSaved,
            },
          }
        : {});
      await get().refreshSaveSlots();
    } finally {
      set({ isSaving: false });
    }
  },

  loadFromSlot: async (slot) => {
    if (newGameStartInFlight) return;
    await runOwnedSaveLoad(get, set, "load", async (isCurrent) => {
      const provider = await getActiveSaveProvider();
      if (!isCurrent()) return;
      const slotName = slotNumberToSaveName(slot);
      const conflict = await provider.checkConflict(slotName);
      if (!isCurrent()) return;
      if (conflict) {
        set({
          saveConflict: {
            slot,
            conflict,
          },
        });
        return;
      }

      set({ saveConflict: null });
      const loaded = await provider.load(slotName, { deferSteamAcknowledgement: true });
      if (!isCurrent() || !loaded) return;

      if (await restoreOwnedCareer(get, loaded, isCurrent, loaded.recovery?.message)) await loaded.acknowledgeSteamLoad?.();
    });
  },

  deleteSlot: async (slot) => {
    const provider = await getActiveSaveProvider();
    await provider.delete(slotNumberToSaveName(slot));
    await get().refreshSaveSlots();
  },

  refreshSaveSlots: async () => {
    const provider = await getActiveSaveProvider();
    if (typeof window !== "undefined" && window.electronAPI?.steam) {
      void import("@/lib/careerDismissalPersistence")
        .then(({ retrySteamCareerDismissals }) => retrySteamCareerDismissals())
        .catch(error => console.warn("Unable to retry Steam Ironman receipts:", error));
    }
    const entries = await provider.listSaves();
    const slots: SaveSlotSummary[] = [];
    const bySlot = new Map<string, typeof entries>();
    for (const entry of entries) {
      const group = bySlot.get(entry.slotName) ?? [];
      group.push(entry);
      bySlot.set(entry.slotName, group);
    }

    for (const group of bySlot.values()) {
      const entry = group.find((candidate) => candidate.unavailable?.reason === "future-version")
        ?? group.find((candidate) => !candidate.unavailable) ?? group[0];
      if (!entry) continue;
      const damagedLocal = group.find(
        (candidate) => candidate.source === "local" && candidate.unavailable,
      );
      slots.push({
        slot: entry.slot,
        name: entry.name,
        savedAt: entry.savedAt,
        season: entry.season,
        week: entry.week,
        scoutName: entry.scoutName,
        specialization: entry.specialization,
        reputation: entry.reputation,
        source: entry.source,
        recovery: entry.recovery,
        unavailable: entry.unavailable,
        localUnavailable: entry.unavailable ? undefined : damagedLocal?.unavailable,
      });
    }
    slots.sort((a, b) => b.savedAt - a.savedAt);

    const [saveRecoveryCopies, saveSyncStatus] = await Promise.all([
      provider.listRecoveryCopies(),
      provider.getSyncStatus(),
    ]);
    set({ saveSlots: slots, saveRecoveryCopies, saveSyncStatus });
  },

  restoreSaveRecoveryCopy: async (archiveId) => {
    if (newGameStartInFlight) return;
    await runOwnedSaveLoad(get, set, "load", async (isCurrent, assertCurrent) => {
      const provider = await getActiveSaveProvider();
      if (!isCurrent()) return;
      const restored = await provider.restoreRecoveryCopy(archiveId, assertCurrent);
      if (!isCurrent()) return;
      if (!await restoreOwnedCareer(get, restored, isCurrent)) return;
      await get().refreshSaveSlots();
    });
  },

  refreshSaveSyncStatus: async () => {
    const provider = await getActiveSaveProvider();
    const saveSyncStatus = await provider.getSyncStatus();
    set({ saveSyncStatus });
  },

  retryPendingSaveSync: async () => {
    const provider = await getActiveSaveProvider();
    if (typeof window !== "undefined" && window.electronAPI?.steam) {
      await import("@/lib/careerDismissalPersistence")
        .then(({ retrySteamCareerDismissals }) => retrySteamCareerDismissals())
        .catch(error => console.warn("Unable to retry Steam Ironman receipts:", error));
    }
    const saveSyncStatus = await provider.retryPendingSync();
    set({ saveSyncStatus });
    const slot = saveSyncStatus.conflictSlots?.[0];
    if (slot !== undefined) {
      const conflict = await provider.checkConflict(slotNumberToSaveName(slot));
      if (conflict) set({ saveConflict: { slot, conflict } });
      await get().refreshSaveSlots();
    }
  },

  dismissSaveConflict: () => {
    set({ saveConflict: null, activeSaveLoadId: null, isLoadingSave: false, isResolvingSaveConflict: false });
  },

  resolveSaveConflict: async (slot, preferredSource) => {
    if (newGameStartInFlight) return;
    await runOwnedSaveLoad(get, set, "conflict", async (isCurrent, assertCurrent) => {
      const provider = await getActiveSaveProvider();
      if (!isCurrent()) return;
      const slotName = slotNumberToSaveName(slot);
      const prompt = get().saveConflict;
      const reviewed = prompt?.slot === slot ? prompt.conflict : undefined;
      const resolved = reviewed && (reviewed.local.deleted || reviewed.cloud.deleted || reviewed.local.steamDigest)
        ? await provider.resolveBranchChoice(slotName, preferredSource, reviewed, assertCurrent)
        : await provider.resolveConflict(slotName, preferredSource, reviewed, assertCurrent);
      if (!isCurrent()) return;
      if (resolved) {
        if (!await restoreOwnedCareer(get, resolved, isCurrent)) return;
      } else set({ saveConflict: null });
      await get().refreshSaveSlots();
      const next = await provider.checkConflict(slotName);
      if (next && isCurrent()) set({ saveConflict: { slot, conflict: next } });
    });
  },

  // Keep the opening menu and cold save inspection independent of the weekly simulation.
  scheduleActivity: (...args) => weekActions().scheduleActivity(...args),
  unscheduleActivity: (...args) => weekActions().unscheduleActivity(...args),
  setWeeklyIntent: (...args) => weekActions().setWeeklyIntent(...args),
  setDelegationPolicy: (...args) => weekActions().setDelegationPolicy(...args),
  requestWeekAdvance: (...args) => weekActions().requestWeekAdvance(...args),
  resolveSeasonEvent: (...args) => weekActions().resolveSeasonEvent(...args),
  advanceWeek: () => weekActions().advanceWeek(),
  autoSchedule: (...args) => weekActions().autoSchedule(...args),
  batchAdvance: (...args) => weekActions().batchAdvance(...args),
  delegateScouting: (...args) => weekActions().delegateScouting(...args),
  resolveLeadershipResponsibility: (...args) => weekActions().resolveLeadershipResponsibility(...args),
  startWeekSimulation: (...args) => weekActions().startWeekSimulation(...args),
  continueToNextDecision: () => weekActions().continueToNextDecision(),
  deferWeekDecision: (...args) => weekActions().deferWeekDecision(...args),
  setPersonalVisit: (...args) => weekActions().setPersonalVisit(...args),
  chooseSimulationInteraction: (...args) => weekActions().chooseSimulationInteraction(...args),
  resolveTouchlineEncounter: (...args) => weekActions().resolveTouchlineEncounter(...args),
  fastTrackFamilyPitch: (...args) => weekActions().fastTrackFamilyPitch(...args),
  counterPitchClub: (...args) => weekActions().counterPitchClub(...args),
  useScoutingEquipmentTool: (...args) => weekActions().useScoutingEquipmentTool(...args),
  advanceDay: () => weekActions().advanceDay(),
  fastForwardWeek: () => weekActions().fastForwardWeek(),
  advanceWeekAsync: () => weekActions().advanceWeekAsync(),
  scheduleMatch: (...args) => matchActions().scheduleMatch(...args),
  startMatch: (...args) => matchActions().startMatch(...args),
  advancePhase: () => matchActions().advancePhase(),
  chooseMatchVantage: (...args) => matchActions().chooseMatchVantage(...args),
  interpretMatchMark: (...args) => matchActions().interpretMatchMark(...args),
  markMatchAccount: (...args) => matchActions().markMatchAccount(...args),
  undoMatchMark: (...args) => matchActions().undoMatchMark(...args),
  setFocus: (...args) => matchActions().setFocus(...args),
  endMatch: () => matchActions().endMatch(),
  // Observation session & insight actions (extracted to actions/observationActions.ts)
  ...createObservationActionFactory(get, set, getObservationRuntime),
  fileRoutineVisit: () => fileRoutineVisit(get, createDurableGameplaySetter(get, set)),

  // Report actions (extracted to actions/reportActions.ts)
  ...createReportActions(get, set),
  ...createPlacementAdviceActions(get, createDurableGameplaySetter(get, set)),

  // Progression actions (extracted to actions/progressionActions.ts)
  ...createProgressionActions(get, createDurableGameplaySetter(get, set)),

  // Finance actions (extracted to actions/financeActions.ts)
  ...createFinanceActions(get, createDurableGameplaySetter(get, set)),

  // Helpers

  getPendingMatches: (personalOnly = false) => {
    const { gameState } = get();
    if (!gameState) return [];
    // Collect unique fixture IDs from attendMatch activities in this week's
    // schedule that have not yet been played interactively.
    const pendingIds: string[] = [];
    for (const activity of gameState.schedule.activities) {
      if (
        activity?.type === "attendMatch" &&
        (personalOnly ? activity.attendPersonally === true : activity.attendPersonally !== false) &&
        activity.targetId &&
        !gameState.playedFixtures.includes(activity.targetId) &&
        getAttendableFixture(gameState, activity.targetId) &&
        !pendingIds.includes(activity.targetId)
      ) {
        pendingIds.push(activity.targetId);
      }
    }
    return pendingIds;
  },

  getPlayer: (id) => {
    const { gameState } = get();
    return gameState ? resolvePlayerEntity(gameState, id)?.player : undefined;
  },
  getClub: (id) => get().gameState?.clubs[id],
  getLeague: (id) => get().gameState?.leagues[id],
  getFixture: (id) => get().gameState?.fixtures[id],

  getUpcomingFixtures: (week, count) => {
    const { gameState } = get();
    if (!gameState) return [];
    return Object.values(gameState.fixtures)
      .filter(
        (f) =>
          isFixtureInSeason(f, gameState.currentSeason) &&
          f.week >= week &&
          !f.played,
      )
      .sort((a, b) => a.week - b.week)
      .slice(0, count);
  },

  getPlayerObservations: (playerId) => {
    const { gameState } = get();
    if (!gameState) return [];
    const relatedIds = new Set(getResolvedPlayerIds(gameState, playerId));
    return Object.values(gameState.observations).filter(
      (o) => relatedIds.has(o.playerId)
    );
  },

  getPlayerReports: (playerId) => {
    const { gameState } = get();
    if (!gameState) return [];
    const relatedIds = new Set(getResolvedPlayerIds(gameState, playerId));
    return Object.values(gameState.reports).filter(
      (r) => relatedIds.has(r.playerId)
    );
  },

  getScoutedPlayers: () => {
    const { gameState } = get();
    if (!gameState) return [];
    const observedIds = new Set(
      Object.values(gameState.observations).map((o) => o.playerId)
    );
    return Array.from(observedIds)
      .map((id) => gameState.players[id])
      .filter((p): p is Player => !!p);
  },

  getLeagueStandings: (leagueId) => {
    const { gameState } = get();
    if (!gameState) return [];
    const league = gameState.leagues[leagueId];
    if (!league) return [];

    const standings: Record<string, Omit<ClubStanding, "zone">> = {};
    for (const clubId of league.clubIds) {
      const club = gameState.clubs[clubId];
      standings[clubId] = {
        clubId,
        clubName: club?.name || "Unknown",
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDifference: 0,
        points: 0,
      };
    }

    for (const fixture of Object.values(gameState.fixtures)) {
      if (fixture.leagueId !== leagueId || !fixture.played) continue;
      if (!isFixtureInSeason(fixture, gameState.currentSeason)) continue;
      const home = standings[fixture.homeClubId];
      const away = standings[fixture.awayClubId];
      if (!home || !away || fixture.homeGoals === undefined || fixture.awayGoals === undefined) continue;

      home.played++;
      away.played++;
      home.goalsFor += fixture.homeGoals;
      home.goalsAgainst += fixture.awayGoals;
      away.goalsFor += fixture.awayGoals;
      away.goalsAgainst += fixture.homeGoals;

      if (fixture.homeGoals > fixture.awayGoals) {
        home.won++;
        home.points += 3;
        away.lost++;
      } else if (fixture.homeGoals < fixture.awayGoals) {
        away.won++;
        away.points += 3;
        home.lost++;
      } else {
        home.drawn++;
        away.drawn++;
        home.points += 1;
        away.points += 1;
      }

      home.goalDifference = home.goalsFor - home.goalsAgainst;
      away.goalDifference = away.goalsFor - away.goalsAgainst;
    }

    const sorted = Object.values(standings).sort(
      (a, b) => b.points - a.points || b.goalDifference - a.goalDifference || b.goalsFor - a.goalsFor
    );

    // Determine if paired tiers exist in the same country for zone classification
    const hasLowerTier = Object.values(gameState.leagues).some(
      (l) => l.country === league.country && l.tier === league.tier + 1,
    );
    const hasUpperTier = Object.values(gameState.leagues).some(
      (l) => l.country === league.country && l.tier === league.tier - 1,
    );
    const hasCompetitionResults = sorted.some((entry) => entry.played > 0);

    // Classify each row's relegation/promotion zone
    return sorted.map((entry, index) => ({
      ...entry,
      zone: hasCompetitionResults
        ? classifyStandingZone(
            index,
            sorted.length,
            league.tier,
            hasLowerTier,
            hasUpperTier,
          )
        : "normal",
    }));
  },

  getNPCScout: (id) => get().gameState?.npcScouts[id],

  getNPCReports: () => {
    const { gameState } = get();
    if (!gameState) return [];
    return Object.values(gameState.npcReports);
  },

  getTerritory: (id) => get().gameState?.territories[id],

  getActiveNarrativeEvents: () => {
    const { gameState } = get();
    if (!gameState) return [];
    return gameState.narrativeEvents.filter((e) => !e.acknowledged);
  },

  getRivalScouts: () => {
    const { gameState } = get();
    if (!gameState) return [];
    return Object.values(gameState.rivalScouts);
  },

  getActiveSeasonEvents: () => {
    const { gameState } = get();
    if (!gameState) return [];
    return getActiveSeasonEvents(gameState.seasonEvents, gameState.currentWeek);
  },

  getDiscoveryRecords: () => {
    const { gameState } = get();
    if (!gameState) return [];
    return gameState.discoveryRecords;
  },

  getPerformanceHistory: () => {
    const { gameState } = get();
    if (!gameState) return [];
    return gameState.performanceHistory;
  },

  getAvailableCalendarActivities: (fixtureScope) => {
    const { gameState } = get();
    if (!gameState) return [];
    const completeMatchList = fixtureScope === "planner";
    const { fixtures, currentSeason, currentWeek } = gameState;
    const weekFixtures = gameState.scout.primarySpecialization === "youth" ? []
      : getWeekFixtureIds(fixtures, currentSeason, currentWeek)
        .map(id => fixtures[id])
        .filter(fixture => !fixture.played && (!completeMatchList || getAttendableFixture(gameState, fixture.id)));
    const basicActivities = getAvailableActivities(
      gameState.scout,
      currentWeek,
      completeMatchList ? weekFixtures : weekFixtures.slice(0, SUGGESTED_MATCH_LIMIT),
      Object.values(gameState.contacts),
      gameState.subRegions,
      gameState.observations,
      gameState.unsignedYouth,
      gameState.players,
      {
        activeLoans: gameState.activeLoans,
        loanRecommendations: gameState.loanRecommendations,
        transferWindow: gameState.transferWindow,
      },
      gameState.youthTournaments,
      gameState.reports,
      {
        currentSeason: gameState.currentSeason,
        consequenceState: gameState.consequenceState,
        hasPlacementRecipient: playerId => Boolean(getPlacementPitchOptions(gameState, playerId)?.clubs.length),
        alumniRecords: gameState.alumniRecords,
      },
    );
    if (!basicActivities.some(activity => activity.type !== "rest")) return basicActivities;
    const ordinary = addTerritoryOpportunities(gameState, basicActivities, ACTIVITY_SLOT_COSTS);
    const referrals = availableStaffReferrals(gameState);
    if (referrals.size) ordinary.push({
      type: "followUpSession", slots: ACTIVITY_SLOT_COSTS.followUpSession, staffReferralWatch: true,
      description: "Watch a player recommended by your staff",
      targetPool: Array.from(referrals.values(), ({ player }) => ({
        id: player.id, name: `${player.firstName} ${player.lastName}`, age: player.age, position: player.position,
      })),
    });
    const reservedTargets = new Set(gameState.finances?.ordinaryFixtureBookings
      ?.filter(booking => booking.mode !== "coAttend").map(booking => booking.eventId));
    if (completeMatchList) {
      for (const activity of gameState.schedule.activities) {
        if (activity?.type === "attendMatch" && activity.targetId) reservedTargets.add(activity.targetId);
      }
    }
    const eligibleActivities = () => ordinary.filter(activity => activity.type !== "schoolMatch" || activity.targetId || hasSchoolMatchEntrants(gameState))
      .filter(activity => !activity.targetId || !reservedTargets.has(activity.targetId))
      // Match venue snapshots are needed only for displayed cards and committed bookings.
      .map(activity => completeMatchList && activity.type === "attendMatch" ? activity : withActivityGround(gameState, activity));
    if (gameState.scout.careerPath !== "club") return eligibleActivities();
    for (const brief of Object.values(gameState.youthRecruitmentBriefs)) {
      const choice = brief.employerChoice;
      if ((choice?.kind !== "trial" && choice?.kind !== "observe") || !choice.playerId || !isLiveEmployerVacancy(gameState, brief)) continue;
      const youth = Object.values(gameState.unsignedYouth).find(y => y.player.id === choice.playerId);
      if (!youth || youth.placed || youth.retired) continue;
      if (choice.kind === "trial") ordinary.push({
        type: "academyTrialDay", slots: ACTIVITY_SLOT_COSTS.academyTrialDay, targetId: youth.player.id,
        employerTrialBriefId: brief.id, description: `Academy trial: ${youth.player.firstName} ${youth.player.lastName}`,
      });
      else if (!ordinary.some(item => item.type === "followUpSession" && item.targetPool?.some(target => target.id === youth.player.id))) ordinary.push({
        type: "followUpSession", slots: ACTIVITY_SLOT_COSTS.followUpSession, targetId: youth.player.id,
        description: `Watch ${youth.player.firstName} ${youth.player.lastName} for the academy brief`,
      });
    }
    return eligibleActivities();
  },

  submitToLeaderboard: async () => {
    const { gameState } = get();
    if (!gameState) return null;
    const entry = createLeaderboardEntry(
      gameState.scout,
      gameState,
      gameState.currentSeason,
    );
    await submitLeaderboardEntry(entry);
    return entry;
  },

  // ==========================================================================
  // New Game+ / Legacy Mode (F19)
  // ==========================================================================

  retireLegacyCareer: () => {
    const { gameState } = get();
    if (!gameState) return null;

    const retiredState = markCareerVoluntarilyRetired(gameState);
    if (!retiredState) return null;

    const existingProfile = readLegacyProfile();
    const updatedProfile = generateLegacyProfileEngine(
      retiredState,
      existingProfile,
    );
    writeLegacyProfile(updatedProfile);
    set({ gameState: retiredState, weekSimulation: null });
    return updatedProfile;
  },

  completeLegacyCareer: () => {
    const { gameState } = get();
    if (!gameState) return null;

    if (!hasRepresentedCareerCompletionState(gameState)) {
      return readLegacyProfile() ?? null;
    }

    // Read existing profile from localStorage (may be undefined for first career)
    const existingProfile = readLegacyProfile();

    // Generate updated legacy profile
    const updatedProfile = generateLegacyProfileEngine(gameState, existingProfile);

    // Persist only when this completion adds something new.
    if (!existingProfile || updatedProfile !== existingProfile) {
      writeLegacyProfile(updatedProfile);
    }

    return updatedProfile;
  },

  startNewGamePlus: async (config, selectedPerkIds) => {
    if (newGameStartInFlight) return;
    // Read legacy profile from localStorage
    const profile = readLegacyProfile();
    if (!profile) {
      // Fallback: start a regular new game if no profile exists
      await get().startNewGame(config);
      return;
    }

    // Apply legacy perks to config
    const perkResult = applyLegacyPerksEngine(config, profile, selectedPerkIds);
    const appliedPerkCount = (perkResult.config.legacyUnlockIds ?? [])
      .filter((id) => id.startsWith("legacy-perk:"))
      .length;
    const signatureSummary = getLatestCareerSignatureSummary(profile);

    // Start the game with perk-only carryover using the existing startNewGame flow.
    await get().startNewGame(perkResult.config);

    // Now apply post-generation bonuses that can't be expressed in NewGameConfig
    const { gameState } = get();
    if (!gameState) return;

    let updatedState = { ...gameState };
    let updatedScout = { ...updatedState.scout };

    // Apply reputation bonus
    if (perkResult.reputationBonus > 0) {
      updatedScout = recordReputationChange(updatedScout, { ...careerDate(updatedState),
        id: "legacy-standing", label: "Professional standing carried into a new career",
      }, perkResult.reputationBonus);
    }

    // Apply fatigue reduction
    if (perkResult.fatigueReduction > 0) {
      updatedScout.fatigue = Math.max(
        0,
        updatedScout.fatigue - perkResult.fatigueReduction,
      );
    }

    // Apply skill bonuses (clamped to 1-20 range)
    for (const [skill, bonus] of Object.entries(perkResult.skillBonuses)) {
      const key = skill as keyof typeof updatedScout.skills;
      if (key in updatedScout.skills) {
        updatedScout.skills = {
          ...updatedScout.skills,
          [key]: Math.min(20, updatedScout.skills[key] + bonus),
        };
      }
    }

    updatedState = { ...updatedState, scout: updatedScout };

    // Apply budget bonus
    if (perkResult.budgetBonusPercent > 0 && updatedState.finances) {
      const bonusAmount = Math.round(
        updatedState.finances.balance * (perkResult.budgetBonusPercent / 100),
      );
      updatedState = {
        ...updatedState,
        finances: applyBalanceTransaction(
          updatedState.finances,
          bonusAmount,
          updatedState.currentWeek,
          updatedState.currentSeason,
          "Legacy career starting budget bonus",
          undefined,
          undefined,
          "opening",
        ),
      };
    }

    // Apply regional knowledge retention
    if (perkResult.knowledgeRetainPercent > 0 && profile.completedCareers.length > 0) {
      // Boost all regional knowledge familiarity by the retain percentage
      const retainFactor = perkResult.knowledgeRetainPercent / 100;
      const updatedKnowledge = { ...updatedState.regionalKnowledge };
      for (const [key, knowledge] of Object.entries(updatedKnowledge)) {
        updatedKnowledge[key] = {
          ...knowledge,
          knowledgeLevel: Math.min(
            100,
            knowledge.knowledgeLevel + Math.round(25 * retainFactor),
          ),
        };
      }
      updatedState = { ...updatedState, regionalKnowledge: updatedKnowledge };
    }

    // Apply extra contacts via generateContactForType
    if (perkResult.extraContacts > 0) {
      const contactRng = createRNG(`${config.worldSeed}-legacy-contacts`);
      const contactTypes: Array<"agent" | "clubStaff" | "journalist" | "scout"> = [
        "agent", "clubStaff", "journalist", "scout",
      ];
      const contactMap = { ...updatedState.contacts };
      for (let i = 0; i < perkResult.extraContacts; i++) {
        const cType = contactTypes[i % contactTypes.length];
        const newContact = generateContactForType(
          contactRng,
          cType,
          "Legacy Network",
          undefined,
        );
        contactMap[newContact.id] = newContact;
      }
      updatedState = { ...updatedState, contacts: contactMap };
    }

    // Add a welcome message noting New Game+ mode
    const ngPlusMessage = {
      id: "ng-plus-welcome",
      week: updatedState.currentWeek,
      season: updatedState.currentSeason,
      type: "event" as const,
      title: "New Game+ Active",
      body: [
        "Your legacy carries forward into this new career.",
        "",
        `Career #${profile.completedCareers.length + 1} begins with the wisdom of your past.`,
        appliedPerkCount > 0
          ? `Active perks: ${appliedPerkCount} legacy bonus${appliedPerkCount > 1 ? "es" : ""} applied.`
          : "No legacy perks selected — starting fresh on mechanics.",
        ...(signatureSummary
          ? [
              "",
              `Latest legacy identity: ${signatureSummary.signatureTitle}.`,
              signatureSummary.finalChapterTitle,
              signatureSummary.finalChapterSummary,
              "Career signatures remain narrative only; gameplay carryover comes from selected perks.",
            ]
          : []),
        "",
        "Prove yourself once more. The scouting world awaits.",
      ].join("\n"),
      read: false,
      actionRequired: false,
    };

    updatedState = {
      ...updatedState,
      inbox: [ngPlusMessage, ...updatedState.inbox],
    };

    set({ gameState: updatedState });
  },

}));
