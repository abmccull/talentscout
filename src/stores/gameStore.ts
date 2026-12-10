import { installAttendedMatchActions, installObservationRuntime, installWeeklyActions, useMenuGameStore } from "./gameStoreCore";
import { installPortraitRuntime } from "@/engine/players/portraits/portraitRuntime";
import { revealGamePortraits, revealLoadedGamePortraits } from "@/engine/players/portraits/gameIntegration";
import { filmPortraitAppearance } from "@/engine/observation/filmPortraitAppearance";
import { observationRuntime } from "./actions/observationRuntime";
import { createMatchActions } from "./actions/matchActions";
import { createWeeklyActions } from "./actions/weeklyActions";
import { createWeeklyAsyncActions } from "./actions/weeklyAsyncActions";

installPortraitRuntime({ revealGamePortraits, revealLoadedGamePortraits, filmPortraitAppearance });
installObservationRuntime(observationRuntime);
installWeeklyActions({
  ...createWeeklyActions(useMenuGameStore.getState, useMenuGameStore.setState),
  ...createWeeklyAsyncActions(useMenuGameStore.getState, useMenuGameStore.setState),
});
installAttendedMatchActions(createMatchActions(useMenuGameStore.getState, useMenuGameStore.setState));
export const useGameStore = useMenuGameStore;
export type { ClubStanding, GameScreen, GameStoreState, SaveConflictState, SaveSlotSummary, WeekSummary } from "./gameStoreTypes";

// Existing callers, including the opted-in test bridge, always receive the
// complete synchronous store. Normal production exports do not expose it.
if (typeof window !== "undefined" &&
    (process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ENABLE_E2E_BRIDGE === "true")) {
  (window as typeof window & { __GAME_STORE__?: typeof useGameStore }).__GAME_STORE__ = useGameStore;
}
