import { isPortraitOnlyStateChange, preparePortraitWeekCommit } from "@/engine/players/portraits/gameIntegration";
import { careerAttemptIdOf } from "@/engine/career/careerAttempt";
import { careerDismissalPatch } from "./careerDismissal";
import { runWeeklyWorkerTransaction } from "@/lib/weeklySimulationWorkerClient";
import { useTutorialStore } from "@/stores/tutorialStore";
import type { GameStoreState } from "../gameStoreTypes";
import type { GetState, SetState } from "./types";
import {
  queueWeeklyAutosave,
} from "./weeklyActions";
import {
  flushGameplayAutosave,
  resetGameplayAutosaveWatermark,
  snapshotPersistedGameState,
} from "./persistGameplayAutosave";
import { applyWeeklyTutorialCommands } from "./weeklyTutorialBridge";
import { isBatchAdvanceInProgress } from "./weeklyQuickScoutActions";
import type { WeeklyWorkerInput } from "./weeklyWorkerTypes";

export type WeeklyAsyncActions = Pick<GameStoreState, "advanceWeekAsync">;
let weeklyTransactionSequence = 0;

/**
 * Coordinates the worker without granting it authority over the live store.
 * A result is committed only if the exact source state and simulation are
 * still active when it returns.
 */
export function createWeeklyAsyncActions(
  get: GetState,
  set: SetState,
): WeeklyAsyncActions {
  let activeCompletion: Promise<void> = Promise.resolve();
  return {
    advanceWeekAsync: async () => {
      if (get().isAdvancingWeek) return activeCompletion;
      const sourceState = get().gameState;
      const sourceSimulation = get().weekSimulation;
      if (!sourceState || !sourceSimulation || sourceState.finances?.agencySolvency?.status === "bankrupt") return;
      const transactionId = ++weeklyTransactionSequence;
      const ownsOperation = () => get().activeWeeklyTransactionId === transactionId;
      const sourceIsCurrent = () => {
        const current = get();
        // Desk visit bookkeeping and save receipts are owned by the live UI.
        // Any changed football field still invalidates the transaction.
        return current.gameState !== null
          && current.weekSimulation === sourceSimulation
          && isPortraitOnlyStateChange(
            { ...sourceState, lastSaved: current.gameState.lastSaved, dashboardState: current.gameState.dashboardState },
            current.gameState,
          );
      };
      const rejectStaleResult = () => {
        if (!ownsOperation()) return;
        set({
          isAdvancingWeek: false,
          activeWeeklyTransactionId: null,
          ...(get().weekSimulation === sourceSimulation ? {
            weeklyTransactionError: "Your career changed while this week was simulating. Your decisions were preserved. Retry the week to continue.",
          } : {}),
        });
      };

      const tutorial = useTutorialStore.getState();
      const input: WeeklyWorkerInput = {
        gameState: sourceState,
        weekSimulation: sourceSimulation,
        currentScreen: get().currentScreen,
        isLoaded: get().isLoaded,
        tutorial: {
          completedSequences: [...tutorial.completedSequences],
          visitedScreens: [...tutorial.visitedScreens],
          dismissedHints: [...tutorial.dismissedHints],
          discoveredFeatures: [...tutorial.discoveredFeatures],
        },
      };

      // Publish the completion signal before notifying subscribers of the lock.
      // Each invocation releases its own waiters, including after a career restore.
      let finish!: () => void;
      activeCompletion = new Promise<void>((resolve) => { finish = resolve; });
      set({
        isAdvancingWeek: true,
        activeWeeklyTransactionId: transactionId,
        weeklyTransactionError: null,
      });

      try {
        if (sourceState.difficulty === "ironman") {
          const { getLocalCareerDismissal } = await import("@/lib/db");
          const ended = await getLocalCareerDismissal(careerAttemptIdOf(sourceState));
          if (!ownsOperation()) return;
          if (!sourceIsCurrent()) {
            rejectStaleResult();
            return;
          }
          if (ended) {
            resetGameplayAutosaveWatermark();
            set({ ...careerDismissalPatch(ended), isAdvancingWeek: false, activeWeeklyTransactionId: null });
            return;
          }
        }
        if (!isBatchAdvanceInProgress()) {
          void flushGameplayAutosave(snapshotPersistedGameState(sourceState), set).catch((error) => {
            console.warn("Pre-advance checkpoint autosave failed:", error);
          });
        }
        const execution = await runWeeklyWorkerTransaction(input);
        if (!ownsOperation()) return;
        if (!sourceIsCurrent()) {
          rejectStaleResult();
          return;
        }
        const commit = execution.materializedCommit
          ?? (await import("./weeklyHeadlessTransaction")).materializeWeeklyWorkerCommit(sourceState, execution.commit);
        if (!ownsOperation()) return;
        const current = get();
        if (!sourceIsCurrent()) {
          rejectStaleResult();
          return;
        }

        if (commit.patch.careerDismissal) {
          const { persistCareerDismissal } = await import("@/lib/careerDismissalPersistence");
          const receipt = await persistCareerDismissal(commit.patch.careerDismissal);
          if (!ownsOperation()) return;
          if (!sourceIsCurrent()) {
            rejectStaleResult();
            return;
          }
          resetGameplayAutosaveWatermark();
          set({
            ...careerDismissalPatch(receipt),
            isAdvancingWeek: false,
            activeWeeklyTransactionId: null,
            lastWeeklyExecutionRoute: execution.route,
            lastWeeklyWorkerTelemetry: execution.telemetry,
          });
          return;
        }

        const committedState = commit.patch.gameState && current.gameState
          ? preparePortraitWeekCommit({
              ...commit.patch.gameState,
              ...(current.gameState.lastSaved !== sourceState.lastSaved ? { lastSaved: current.gameState.lastSaved } : {}),
              ...(current.gameState.dashboardState !== sourceState.dashboardState ? { dashboardState: current.gameState.dashboardState } : {}),
            }, current.gameState)
          : commit.patch.gameState;
        set({
          ...commit.patch,
          ...(Object.prototype.hasOwnProperty.call(commit.patch, "gameState") ? { gameState: committedState } : {}),
          isAdvancingWeek: false,
          activeWeeklyTransactionId: null,
          lastWeeklyExecutionRoute: execution.route,
          lastWeeklyWorkerTelemetry: execution.telemetry,
          weeklyTransactionError: null,
        });
        applyWeeklyTutorialCommands(commit.tutorialCommands);

        if (committedState && !isBatchAdvanceInProgress()) {
          queueWeeklyAutosave(committedState, set);
        }
      } catch (error) {
        if (!ownsOperation()) return;
        if (!sourceIsCurrent()) {
          rejectStaleResult();
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        set({
          isAdvancingWeek: false,
          activeWeeklyTransactionId: null,
          weeklyTransactionError: message,
        });
        console.error("Weekly simulation failed:", error);
      } finally {
        // Lock ownership is independent of whether the source snapshot is valid.
        // An obsolete invocation must never release a newer invocation's lock.
        if (ownsOperation()) {
          set({ isAdvancingWeek: false, activeWeeklyTransactionId: null });
        }
        finish();
      }
    },
  };
}
