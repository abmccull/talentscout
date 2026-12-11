import type { GameScreen } from "@/stores/gameStoreCore";
import { getYouthEarlyAccessWorkspaceParent } from "@/stores/gameScreenScope";

export type AndroidBackAction =
  | { type: "dismissOverlay" }
  | { type: "closeSidebar" }
  | { type: "navigate"; target: GameScreen }
  | { type: "confirmExit" };

export interface AndroidBackContext {
  currentScreen: GameScreen;
  hasActiveCareer: boolean;
  hasOpenDialog: boolean;
  hasOpenSidebar: boolean;
}

const ROOT_EXIT_SCREENS = new Set<GameScreen>([
  "mainMenu",
  "dashboard",
]);

const SUBSCREEN_FALLBACK_PARENTS: Partial<Record<GameScreen, GameScreen>> = {
  newGame: "mainMenu",
  scenarioSelect: "mainMenu",
  hallOfFame: "mainMenu",
  leaderboard: "mainMenu",
  playerProfile: "youthScouting",
  reportWriter: "reportHistory",
  inbox: "dashboard",
  settings: "dashboard",
  handbook: "dashboard",
  network: "career",
  rivals: "career",
  finances: "career",
  agency: "career",
  equipment: "career",
  training: "career",
  performance: "career",
  alumniDashboard: "career",
  discoveries: "youthScouting",
  fixtureBrowser: "calendar",
  negotiation: "youthScouting",
  seasonAwards: "dashboard",
};

/**
 * Deterministic Android back-button priority order:
 * 1. Dismiss any open modal dialog / bottom sheet / overlay.
 * 2. Close the mobile navigation drawer if open.
 * 3. Navigate up from a subscreen to its parent workspace (or Desk).
 * 4. Confirm exit when already at a top-level root (Main Menu or Desk).
 */
export function resolveAndroidBackAction(
  context: AndroidBackContext,
): AndroidBackAction {
  if (context.hasOpenDialog) {
    return { type: "dismissOverlay" };
  }
  if (context.hasOpenSidebar) {
    return { type: "closeSidebar" };
  }
  if (ROOT_EXIT_SCREENS.has(context.currentScreen)) {
    return { type: "confirmExit" };
  }
  // Never abruptly leave an in-progress live observation or week simulation
  // without confirming or letting the screen handle it.
  if (
    context.currentScreen === "observation"
    || context.currentScreen === "weekSimulation"
  ) {
    return { type: "dismissOverlay" };
  }

  if (!context.hasActiveCareer) {
    return { type: "navigate", target: "mainMenu" };
  }

  const explicitParent = SUBSCREEN_FALLBACK_PARENTS[context.currentScreen];
  if (explicitParent && explicitParent !== context.currentScreen) {
    return { type: "navigate", target: explicitParent };
  }

  const youthParent = getYouthEarlyAccessWorkspaceParent(context.currentScreen);
  if (youthParent && youthParent !== context.currentScreen) {
    return { type: "navigate", target: youthParent };
  }

  return { type: "navigate", target: "dashboard" };
}
