/**
 * Transfer Window — daily mode for the TalentScout engine.
 *
 * During transfer windows the game shifts from weekly ticks to a higher-
 * frequency daily mode: 3 activity slots per day instead of 1 slot per
 * day-in-week. This creates deadline pressure and lets clubs make rapid
 * signings in the final hours of the window.
 *
 * All functions are pure — no side effects, no mutation, no I/O.
 *
 * Window schedule (per season):
 *   Summer: weeks 1–8   (pre-season; heavy activity)
 *   Winter: weeks 20–23 (mid-season; shorter, more urgent)
 */

import type { RNG } from "@/engine/rng";
import type {
  GameState,
  TransferWindowState,
  TransferWindowType,
  DaySchedule,
  Activity,
  InboxMessage,
} from "@/engine/core/types";

// =============================================================================
// PUBLIC RESULT TYPES
// =============================================================================

/**
 * Result of processing a single day during a transfer window.
 * Analogous to TickResult but scoped to one day instead of one week.
 */
export interface DailyTickResult {
  /** Active request already issued on the career clock. */
  urgentAssessment?: GameState["urgentAssessment"];
  /** Inbox messages generated today (deadline reminders, window news, etc.) */
  messages: InboxMessage[];
}

// =============================================================================
// CONSTANTS
// =============================================================================

/** Number of activity slots per day during a transfer window. */
const DAILY_SLOTS = 3;

/**
 * The final week of a window is considered "deadline day" territory.
 * Pressure mechanics (UI hints, increased urgency) activate here.
 */
const DEADLINE_DAY_FINAL_WEEK_OFFSET = 0;

/** Summer window: starts at week 1, closes after week 8 (inclusive). */
const SUMMER_OPEN_WEEK = 1;
const SUMMER_CLOSE_WEEK = 8;

/** Winter window: starts at week 20, closes after week 23 (inclusive). */
const WINTER_OPEN_WEEK = 20;
const WINTER_CLOSE_WEEK = 23;

// =============================================================================
// ID GENERATION
// =============================================================================

/**
 * Generate a short unique ID for game entities.
 * Mirrors the generateId helper used in gameLoop.ts — deterministic via RNG.
 */
function generateId(prefix: string, rng: RNG): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 12; i++) {
    id += chars[rng.nextInt(0, chars.length - 1)];
  }
  return `${prefix}_${id}`;
}

// =============================================================================
// 1. initializeTransferWindows
// =============================================================================

/**
 * Create the two standard transfer windows for a given season.
 *
 * Every season has exactly two windows:
 *   - Summer (weeks 1–8):  pre-season; heavy recruitment activity.
 *   - Winter (weeks 20–23): mid-season; shorter window, higher urgency.
 *
 * Both windows start as open=false; callers use isTransferWindowOpen() to
 * check activation based on the current game week.
 *
 * @param season  The season year (used for documentation; not stored in state).
 * @returns       Array of two TransferWindowState objects [summer, winter].
 */
export function initializeTransferWindows(season: number): TransferWindowState[] {
  // season parameter is accepted for API consistency (callers may want to
  // pass it for logging / future date-based mechanics).
  void season;

  const summer: TransferWindowState = {
    type: "summer" as TransferWindowType,
    isOpen: false,
    openWeek: SUMMER_OPEN_WEEK,
    closeWeek: SUMMER_CLOSE_WEEK,
    urgentRequestCount: 0,
  };

  const winter: TransferWindowState = {
    type: "winter" as TransferWindowType,
    isOpen: false,
    openWeek: WINTER_OPEN_WEEK,
    closeWeek: WINTER_CLOSE_WEEK,
    urgentRequestCount: 0,
  };

  return [summer, winter];
}

// =============================================================================
// 2. isTransferWindowOpen
// =============================================================================

/**
 * Return true if any transfer window is currently open for the given week.
 *
 * A window is "open" when currentWeek is within [window.openWeek, window.closeWeek]
 * inclusive. The window's isOpen flag in state is informational; this function
 * is the authoritative check based on week numbers.
 *
 * @param windows      All transfer windows for the current season.
 * @param currentWeek  The week to check.
 */
export function isTransferWindowOpen(
  windows: TransferWindowState[],
  currentWeek: number,
): boolean {
  return windows.some(
    (w) => currentWeek >= w.openWeek && currentWeek <= w.closeWeek,
  );
}

// =============================================================================
// 3. getCurrentTransferWindow
// =============================================================================

/**
 * Return the active transfer window for the given week, or undefined if no
 * window is open.
 *
 * When multiple windows overlap (should not happen in normal season config but
 * is handled defensively), the first matching window is returned.
 *
 * @param windows      All transfer windows for the current season.
 * @param currentWeek  The week to check.
 */
export function getCurrentTransferWindow(
  windows: TransferWindowState[],
  currentWeek: number,
): TransferWindowState | undefined {
  return windows.find(
    (w) => currentWeek >= w.openWeek && currentWeek <= w.closeWeek,
  );
}

// =============================================================================
// 4. createDaySchedule
// =============================================================================

/**
 * Create an empty daily schedule for use during transfer windows.
 *
 * Transfer window days have 3 activity slots (vs. the weekly schedule's
 * 1 slot per day). All slots start as null (unscheduled).
 *
 * @param week    The week this day belongs to.
 * @param season  The current season.
 * @param day     Day number within the week (1–7, Monday = 1).
 * @returns       A fresh DaySchedule with DAILY_SLOTS null slots.
 */
export function createDaySchedule(
  week: number,
  season: number,
  day: number,
): DaySchedule {
  return {
    week,
    season,
    day,
    slots: Array<Activity | null>(DAILY_SLOTS).fill(null),
  };
}

// =============================================================================
// 6. isDeadlineDayPressure
// =============================================================================

/**
 * Return true when the current week is in the final week of the transfer window.
 *
 * "Deadline day pressure" is active whenever currentWeek >= window.closeWeek.
 * During this period the UI should surface urgency cues and the engine may
 * increase the probability of urgent assessment requests.
 *
 * @param window       The active transfer window.
 * @param currentWeek  The current game week.
 */
export function isDeadlineDayPressure(
  window: TransferWindowState,
  currentWeek: number,
): boolean {
  return currentWeek >= window.closeWeek - DEADLINE_DAY_FINAL_WEEK_OFFSET;
}

// =============================================================================
// INTERNAL HELPERS
// =============================================================================

/**
 * Build an inbox message ID using the same pattern as gameLoop.ts.
 */
function makeMessageId(prefix: string, rng: RNG): string {
  return generateId(`msg_${prefix}`, rng);
}

/**
 * Generate a deadline-day pressure inbox message.
 * Reminds the scout that the window closes at the end of this week.
 */
function buildDeadlineDayMessage(
  window: TransferWindowState,
  state: GameState,
  rng: RNG,
): InboxMessage {
  const windowLabel = window.type === "summer" ? "Summer" : "Winter";

  return {
    id: makeMessageId("deadline_day", rng),
    week: state.currentWeek,
    season: state.currentSeason,
    type: "event",
    title: `${windowLabel} Transfer Window closing — deadline day`,
    body: `The ${windowLabel} Transfer Window closes at the end of week ${window.closeWeek}. Any pending reports or urgent assessments must be submitted before the deadline. Clubs are making final decisions now.`,
    read: false,
    actionRequired: false,
    relatedId: undefined,
  };
}

// =============================================================================
// 7. processDailyTick
// =============================================================================

export function processDailyTick(
  state: GameState,
  rng: RNG,
  _day: number,
): DailyTickResult {
  const messages: InboxMessage[] = [];


  // Determine if we are inside an active transfer window
  const windows = state.seasonEvents
    .filter(
      (e) =>
        e.type === "summerTransferWindow" || e.type === "winterTransferWindow",
    )
    .map((e): TransferWindowState => ({
      type: e.type === "summerTransferWindow" ? "summer" : "winter",
      isOpen: state.currentWeek >= e.startWeek && state.currentWeek <= e.endWeek,
      openWeek: e.startWeek,
      closeWeek: e.endWeek,
      urgentRequestCount: state.transferWindow?.urgentRequestCount ?? 0,
    }));

  // Also honour the dedicated transferWindow field if populated
  const activeWindow =
    state.transferWindow ??
    (windows.length > 0
      ? getCurrentTransferWindow(windows, state.currentWeek)
      : undefined);

  // Deadline-day pressure message: fire once when entering the final week of
  // the window. We detect "day 1 of the final week" by checking if this day
  // is the first day of week closeWeek.
  if (
    activeWindow &&
    isDeadlineDayPressure(activeWindow, state.currentWeek) &&
    state.currentWeek === activeWindow.closeWeek &&
    (state.dailySchedule?.day ?? 1) === 1
  ) {
    messages.push(buildDeadlineDayMessage(activeWindow, state, rng));
  }

  const request = state.urgentAssessment;
  const urgentAssessment = request?.status === "open" && request.ownerId === state.scout.id &&
    request.season === state.currentSeason && state.currentWeek >= request.week && state.currentWeek <= request.dueWeek
    ? request : undefined;
  return { urgentAssessment, messages };
}
