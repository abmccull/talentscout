import type { Fixture, GameDate } from "./types";
import { getFixtureSeason, isFixtureInSeason, normalizeFixtureSeasons } from "../world/fixtures";

export type { GameDate } from "./types";
export type SeasonWeek = GameDate;

export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** Sort key for an in-game event. Unlike elapsed weeks, it does not depend on retained fixtures. */
export function gameDateOrdinal({ season, week }: GameDate): number {
  return season * 1000 + week;
}

/**
 * Backward-compatible fallback for pure helpers that pre-date fixture-derived
 * calendars. Live game paths should pass a season length or fixture map.
 */
export const LEGACY_SEASON_LENGTH_WEEKS = 38;

/**
 * Precomputed fixture calendar for consumers that compare many dates against
 * the same immutable game-state fixture map.
 */
export interface GameCalendarIndex {
  readonly seasonLengths: ReadonlyMap<number, number>;
  readonly unscopedSeasonLength: number;
  readonly maxSeasonLength: number;
}

interface IndexedFixtureCalendar extends GameCalendarIndex {
  idsBySeasonAndWeek: Map<number, Map<number, string[]>>;
  legacyIdsByWeek: Map<number, string[]>;
  needsNormalization: boolean;
}

const fixtureCalendars = new WeakMap<Record<string, Fixture>, IndexedFixtureCalendar>();

function getFixtureCalendar(fixtures: Record<string, Fixture>): IndexedFixtureCalendar {
  const cached = fixtureCalendars.get(fixtures);
  if (cached) return cached;
  const seasonLengths = new Map<number, number>();
  const idsBySeasonAndWeek = new Map<number, Map<number, string[]>>();
  const legacyIdsByWeek = new Map<number, string[]>();
  let needsNormalization = false;
  let unscopedSeasonLength = LEGACY_SEASON_LENGTH_WEEKS;
  let maxSeasonLength = LEGACY_SEASON_LENGTH_WEEKS;

  for (const [id, fixture] of Object.entries(fixtures)) {
    const fixtureSeason = getFixtureSeason(fixture);
    if (fixtureSeason === undefined || fixture.season !== fixtureSeason) needsNormalization = true;
    if (!Number.isFinite(fixture.week)) continue;
    const fixtureWeek = Math.max(LEGACY_SEASON_LENGTH_WEEKS, fixture.week);
    if (fixtureSeason === undefined) {
      unscopedSeasonLength = Math.max(unscopedSeasonLength, fixtureWeek);
      const bucket = legacyIdsByWeek.get(fixture.week) ?? [];
      bucket.push(id);
      legacyIdsByWeek.set(fixture.week, bucket);
    } else {
      const season = idsBySeasonAndWeek.get(fixtureSeason) ?? new Map<number, string[]>();
      const bucket = season.get(fixture.week) ?? [];
      bucket.push(id);
      season.set(fixture.week, bucket);
      idsBySeasonAndWeek.set(fixtureSeason, season);
      seasonLengths.set(
        fixtureSeason,
        Math.max(seasonLengths.get(fixtureSeason) ?? LEGACY_SEASON_LENGTH_WEEKS, fixtureWeek),
      );
    }
    maxSeasonLength = Math.max(maxSeasonLength, fixtureWeek);
  }

  const calendar = { seasonLengths, unscopedSeasonLength, maxSeasonLength, idsBySeasonAndWeek, legacyIdsByWeek, needsNormalization };
  fixtureCalendars.set(fixtures, calendar);
  return calendar;
}

export function createGameCalendarIndex(fixtures: Record<string, Fixture>): GameCalendarIndex {
  return getFixtureCalendar(fixtures);
}

export function getWeekFixtureIds(fixtures: Record<string, Fixture>, season: number, week: number): readonly string[] {
  const calendar = getFixtureCalendar(fixtures);
  if (calendar.legacyIdsByWeek.has(week)) {
    // Preserve RNG iteration order when unscoped and dated fixtures interleave.
    return Object.keys(fixtures).filter(id => fixtures[id].week === week && isFixtureInSeason(fixtures[id], season));
  }
  return calendar.idsBySeasonAndWeek.get(season)?.get(week) ?? [];
}

function calendarWithPlayedAdditions(
  calendar: IndexedFixtureCalendar,
  added: readonly Fixture[],
  season: number,
): IndexedFixtureCalendar | undefined {
  if (added.length === 0) return calendar;
  const week = added[0].week;
  // Weekly simulation can materialize new abstract fixtures. Those IDs append
  // in encounter order. Unusual dates or numeric object keys need a fresh scan.
  if (!Number.isFinite(week) || added.some(f => f.week !== week || f.season !== season || /^\d+$/.test(f.id))) return undefined;
  const currentSeason = calendar.idsBySeasonAndWeek.get(season);
  const nextSeason = new Map(currentSeason);
  nextSeason.set(week, [...(nextSeason.get(week) ?? []), ...added.map(f => f.id)]);
  const idsBySeasonAndWeek = new Map(calendar.idsBySeasonAndWeek);
  idsBySeasonAndWeek.set(season, nextSeason);
  const seasonLengths = new Map(calendar.seasonLengths);
  seasonLengths.set(season, Math.max(seasonLengths.get(season) ?? LEGACY_SEASON_LENGTH_WEEKS, week));
  return { ...calendar, idsBySeasonAndWeek, seasonLengths, maxSeasonLength: Math.max(calendar.maxSeasonLength, week) };
}

export function applyFixtureResults(
  fixtures: Record<string, Fixture>,
  played: readonly Fixture[],
  season: number,
): Record<string, Fixture> {
  const calendar = getFixtureCalendar(fixtures);
  const normalized = calendar.needsNormalization ? normalizeFixtureSeasons(fixtures, season) : fixtures;
  if (played.length === 0) return normalized;
  const next = { ...normalized };
  let canExtend = normalized === fixtures;
  const additions: Fixture[] = [];
  for (const result of played) {
    const previous = next[result.id];
    if (!previous) additions.push(result);
    else if (previous.week !== result.week || previous.season !== result.season) canExtend = false;
    next[result.id] = result;
  }
  if (canExtend) {
    const updatedCalendar = calendarWithPlayedAdditions(calendar, additions, season);
    if (updatedCalendar) fixtureCalendars.set(next, updatedCalendar);
  }
  return next;
}

export function getSeasonLengthFromCalendar(
  calendar: GameCalendarIndex,
  season?: number,
): number {
  if (season === undefined) return calendar.maxSeasonLength;
  return Math.max(
    calendar.unscopedSeasonLength,
    calendar.seasonLengths.get(season) ?? LEGACY_SEASON_LENGTH_WEEKS,
  );
}

/** Return the authoritative fixture-derived length for a season. */
export function getSeasonLength(
  fixtures: Record<string, Fixture>,
  season?: number,
): number {
  return getSeasonLengthFromCalendar(getFixtureCalendar(fixtures), season);
}

/** True once the active fixture-derived final week has been reached. */
export function isGameSeasonComplete(
  fixtures: Record<string, Fixture>,
  current: SeasonWeek,
): boolean {
  return current.week >= getSeasonLength(fixtures, current.season);
}

function assertSeasonLength(seasonLength: number): void {
  if (!Number.isInteger(seasonLength) || seasonLength < 1) {
    throw new RangeError("seasonLength must be a positive integer");
  }
}

/** Normalize any integer week into the inclusive 1..seasonLength range. */
export function normalizeGameWeek(
  week: number,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): number {
  assertSeasonLength(seasonLength);
  if (!Number.isInteger(week)) {
    throw new RangeError("week must be an integer");
  }
  return ((week - 1) % seasonLength + seasonLength) % seasonLength + 1;
}

/** Add weeks using an explicit, stable season length. */
export function addGameWeeksWithSeasonLength(
  start: SeasonWeek,
  weeks: number,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): SeasonWeek {
  if (!Number.isInteger(weeks) || weeks < 0) {
    throw new RangeError("weeks must be a non-negative integer");
  }
  assertSeasonLength(seasonLength);
  const absoluteWeek = start.week - 1 + weeks;
  return {
    season: start.season + Math.floor(absoluteWeek / seasonLength),
    week: (absoluteWeek % seasonLength) + 1,
  };
}

/** Elapsed weeks between two dates on an explicit-length calendar. */
export function gameWeeksBetweenWithSeasonLength(
  start: SeasonWeek,
  end: SeasonWeek,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): number {
  assertSeasonLength(seasonLength);
  return (end.season - start.season) * seasonLength + (end.week - start.week);
}

/**
 * Elapsed game weeks across fixture-derived season boundaries.
 *
 * Unlike `gameWeeksBetweenWithSeasonLength`, this helper remains correct when
 * persisted seasons have different competition lengths. Live game-state paths
 * should prefer this overload and reserve the fixed-length helper for legacy
 * records that do not carry fixture context.
 */
export function gameWeeksBetween(
  fixtures: Record<string, Fixture>,
  start: SeasonWeek,
  end: SeasonWeek,
): number {
  if (start.season === end.season) return end.week - start.week;
  if (
    end.season < start.season
    || (end.season === start.season && end.week < start.week)
  ) {
    return -gameWeeksBetween(fixtures, end, start);
  }

  let elapsed = getSeasonLength(fixtures, start.season) - start.week;
  for (let season = start.season + 1; season < end.season; season++) {
    elapsed += getSeasonLength(fixtures, season);
  }
  return elapsed + end.week;
}

/**
 * Indexed form of gameWeeksBetween for batch projections. It preserves the
 * fixture-derived variable-season calendar without rescanning every fixture
 * once per report, case, contact, or decision.
 */
export function gameWeeksBetweenWithCalendar(
  calendar: GameCalendarIndex,
  start: SeasonWeek,
  end: SeasonWeek,
): number {
  if (start.season === end.season) return end.week - start.week;
  if (
    end.season < start.season
    || (end.season === start.season && end.week < start.week)
  ) {
    return -gameWeeksBetweenWithCalendar(calendar, end, start);
  }

  let elapsed = getSeasonLengthFromCalendar(calendar, start.season) - start.week;
  for (let season = start.season + 1; season < end.season; season++) {
    elapsed += getSeasonLengthFromCalendar(calendar, season);
  }
  return elapsed + end.week;
}

/** Add weeks without rescanning the fixture map for every crossed week. */
export function addGameWeeksWithCalendar(
  calendar: GameCalendarIndex,
  start: SeasonWeek,
  weeks: number,
): SeasonWeek {
  if (!Number.isInteger(weeks) || weeks < 0) {
    throw new RangeError("weeks must be a non-negative integer");
  }
  let season = start.season;
  let week = start.week;
  for (let elapsed = 0; elapsed < weeks; elapsed++) {
    week += 1;
    if (week > getSeasonLengthFromCalendar(calendar, season)) {
      season += 1;
      week = 1;
    }
  }
  return { season, week };
}

/** One-based number of career weeks played, beginning at season 1, week 1. */
export function getCareerElapsedWeeks(
  fixtures: Record<string, Fixture>,
  current: SeasonWeek,
): number {
  return Math.max(
    1,
    gameWeeksBetween(fixtures, { season: 1, week: 1 }, current) + 1,
  );
}

/** Compact player-facing age label for a persisted game date. */
export function formatRelativeGameDate(
  past: SeasonWeek,
  current: SeasonWeek,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): string {
  const weeksAgo = Math.max(
    0,
    gameWeeksBetweenWithSeasonLength(past, current, seasonLength),
  );
  if (weeksAgo === 0) return "This week";
  if (weeksAgo === 1) return "1 week ago";
  if (weeksAgo < 4) return `${weeksAgo} weeks ago`;
  return `Season ${past.season}, Week ${past.week}`;
}

/** True when current is the same game date as due or occurs later. */
export function isGameDateAtOrAfter(current: SeasonWeek, due: SeasonWeek): boolean {
  return current.season > due.season
    || (current.season === due.season && current.week >= due.week);
}

/** Inclusive final-week window for season-end offers and deadlines. */
export function getSeasonEndWindow(
  seasonLength: number,
  windowWeeks: number,
): { startWeek: number; endWeek: number } {
  assertSeasonLength(seasonLength);
  if (!Number.isInteger(windowWeeks) || windowWeeks < 1) {
    throw new RangeError("windowWeeks must be a positive integer");
  }
  return {
    startWeek: Math.max(1, seasonLength - windowWeeks + 1),
    endWeek: seasonLength,
  };
}

/** Add normalized calendar weeks across fixture-derived season boundaries. */
export function addGameWeeks(
  fixtures: Record<string, Fixture>,
  start: SeasonWeek,
  weeks: number,
): SeasonWeek {
  if (!Number.isInteger(weeks) || weeks < 0) {
    throw new RangeError("weeks must be a non-negative integer");
  }
  let season = start.season;
  let week = start.week;
  for (let elapsed = 0; elapsed < weeks; elapsed++) {
    week += 1;
    if (week > getSeasonLength(fixtures, season)) {
      season += 1;
      week = 1;
    }
  }
  return { season, week };
}
