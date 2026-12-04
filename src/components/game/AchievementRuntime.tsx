"use client";

import { useEffect } from "react";
import { useAchievementStore } from "@/stores/achievementStore";
import { useGameStore } from "@/stores/gameStore";

/**
 * Evaluate unlocks on every active career screen. The ordinary workspace
 * presents queued notices independently when the scout returns to the desk.
 */
export function AchievementRuntime() {
  const gameState = useGameStore((state) => state.gameState);
  const checkAndUnlock = useAchievementStore((state) => state.checkAndUnlock);

  useEffect(() => {
    if (gameState) {
      checkAndUnlock(gameState);
    }
  }, [checkAndUnlock, gameState]);

  return null;
}
