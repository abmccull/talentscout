import type { CareerDismissal } from "@/engine/career/careerAttempt";
import type { GameStoreState } from "../gameStoreTypes";

/** Readable career outcome without restoring a writable world. */
export function careerDismissalPatch(receipt: CareerDismissal): Partial<GameStoreState> {
  return {
    careerDismissal: receipt,
    gameState: null,
    isLoaded: false,
    currentScreen: "mainMenu",
    weekSimulation: null,
    lastWeekSummary: null,
    batchSummary: null,
    activeSession: null,
    sessionReturnScreen: null,
    lastReflectionResult: null,
    activeMatch: null,
    lastMatchResult: null,
    pendingCelebration: null,
    saveConflict: null,
    saveRecoveryNotice: null,
    weeklyTransactionError: null,
  };
}
