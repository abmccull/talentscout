import { describe, expect, it } from "vitest";

import {
  addActivity,
  canAddActivity,
  canScheduleActivity,
  countOpenScheduleDays,
  createWeekSchedule,
  getActivityRepetitionXpMultiplier,
  getScheduledActivityInstances,
  isForcedRestRequired,
  removeActivity,
} from "@/engine/core/calendar";
import {
  addGameWeeksWithSeasonLength,
  formatRelativeGameDate,
  gameDateOrdinal,
  gameWeeksBetweenWithSeasonLength,
  getSeasonEndWindow,
  isGameDateAtOrAfter,
} from "@/engine/core/gameDate";
import {
  createDaySchedule,
  getCurrentTransferWindow,
  initializeTransferWindows,
  isDeadlineDayPressure,
  isTransferWindowOpen,
} from "@/engine/core/transferWindow";
import type { Activity, Scout } from "@/engine/core/types";
import { RNG, createRNG, samplePoisson } from "@/engine/rng";
import { abilityToStars, starsToAbility } from "@/engine/scout/starRating";

function rest(description = "Rest"): Activity {
  return { type: "rest", slots: 1, description };
}

function study(): Activity {
  return { type: "study", slots: 1, description: "Study" };
}

function trip(): Activity {
  return { type: "travel", slots: 3, description: "Travel" };
}

function scout(fatigue = 0): Pick<Scout, "fatigue"> {
  return { fatigue };
}

describe("seeded RNG core", () => {
  it("replays the same stream from the same seed and diverges across seeds", () => {
    const first = createRNG("career-seed");
    const replay = createRNG("career-seed");
    const other = createRNG("other-seed");

    const firstDraws = Array.from({ length: 8 }, () => first.next());
    const replayDraws = Array.from({ length: 8 }, () => replay.next());
    const otherDraws = Array.from({ length: 8 }, () => other.next());

    expect(replayDraws).toEqual(firstDraws);
    expect(otherDraws).not.toEqual(firstDraws);
    expect(firstDraws.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it("forks a named child stream without advancing the parent", () => {
    const parent = new RNG("parent-seed");
    const before = parent.next();
    const child = parent.fork("match-events");
    const after = parent.next();
    const sibling = new RNG("parent-seed");

    expect(sibling.next()).toBe(before);
    expect(sibling.next()).toBe(after);
    expect(child.next()).not.toBe(before);
    expect(new RNG("parent-seed").fork("match-events").next()).toBe(
      new RNG("parent-seed").fork("match-events").next(),
    );
  });

  it("keeps integer, pick, shuffle, and chance helpers inside their contracts", () => {
    const rng = createRNG("helpers");
    const values = [1, 2, 3, 4, 5];
    const shuffled = rng.shuffle(values);

    expect(rng.nextInt(3, 3)).toBe(3);
    expect(() => rng.nextInt(5, 1)).toThrow(/min/);
    expect(values).toEqual([1, 2, 3, 4, 5]);
    expect(shuffled.slice().sort((a, b) => a - b)).toEqual(values);
    expect(rng.pick(values)).toBeGreaterThanOrEqual(1);
    expect(() => rng.pick([])).toThrow(/empty/);
    expect(rng.chance(0)).toBe(false);
    expect(rng.chance(1)).toBe(true);
    expect(() => rng.chance(1.2)).toThrow(/probability/);
    expect(rng.pickWeighted([
      { item: "only", weight: 1 },
      { item: "never", weight: 0 },
    ])).toBe("only");
    expect(() => rng.pickWeighted([{ item: "bad", weight: -1 }])).toThrow(/non-negative/);
  });

  it("samples a deterministic Poisson count for a fixed seed", () => {
    const first = samplePoisson(1.4, createRNG("goals"));
    const replay = samplePoisson(1.4, createRNG("goals"));
    expect(replay).toBe(first);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(samplePoisson(0, createRNG("shutout"))).toBe(0);
  });
});

describe("star rating mapping", () => {
  it("clamps ability into the 1-200 band and snaps to half stars", () => {
    expect(abilityToStars(-10)).toBe(0.5);
    expect(abilityToStars(1)).toBe(0.5);
    expect(abilityToStars(200)).toBe(5);
    expect(abilityToStars(400)).toBe(5);
    expect(abilityToStars(100)).toBeGreaterThanOrEqual(2.5);
    expect(abilityToStars(100)).toBeLessThanOrEqual(3);
    expect(abilityToStars(50) * 2).toBe(Math.round(abilityToStars(50) * 2));
  });

  it("round-trips star midpoints back into the ability band used by reports", () => {
    expect(starsToAbility(0.5)).toBe(1);
    expect(starsToAbility(5)).toBe(200);
    expect(starsToAbility(-1)).toBe(1);
    expect(starsToAbility(9)).toBe(200);

    for (const stars of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]) {
      const ability = starsToAbility(stars);
      expect(ability).toBeGreaterThanOrEqual(1);
      expect(ability).toBeLessThanOrEqual(200);
      expect(abilityToStars(ability)).toBe(stars);
    }
  });
});

describe("weekly calendar authority", () => {
  it("places, counts, and removes multi-day bookings without mutating the original week", () => {
    const empty = createWeekSchedule(4, 2);
    expect(countOpenScheduleDays(empty)).toBe(7);
    expect(canAddActivity(empty, trip(), 5)).toBe(false);
    expect(canAddActivity(empty, trip(), 4)).toBe(true);

    const booked = addActivity(addActivity(empty, trip(), 0), study(), 3);
    expect(empty.activities.every((slot) => slot === null)).toBe(true);
    expect(countOpenScheduleDays(booked)).toBe(3);
    expect(getScheduledActivityInstances(booked)).toHaveLength(2);
    expect(booked.activities[0]?.instanceId).toBe(booked.activities[2]?.instanceId);

    const cleared = removeActivity(booked, 1);
    expect(cleared.activities.slice(0, 3).every((slot) => slot === null)).toBe(true);
    expect(cleared.activities[3]?.type).toBe("study");
    expect(() => addActivity(booked, rest(), 0)).toThrow(/Cannot add activity/);
  });

  it("rejects out-of-range, completed, and overlapping placements", () => {
    const week = addActivity(createWeekSchedule(1, 1), study(), 2);
    expect(canAddActivity(week, rest(), -1)).toBe(false);
    expect(canAddActivity(week, rest(), 7)).toBe(false);
    expect(canAddActivity(week, rest(), 2)).toBe(false);
    expect(canAddActivity({ ...week, completed: true }, rest(), 0)).toBe(false);
    expect(removeActivity(week, 99)).toBe(week);
  });

  it("forces rest at the fatigue threshold and decays repeated activity XP", () => {
    expect(isForcedRestRequired(84)).toBe(false);
    expect(isForcedRestRequired(85)).toBe(true);
    expect(canScheduleActivity(createWeekSchedule(1, 1), study(), 0, scout(85))).toBe(false);
    expect(canScheduleActivity(createWeekSchedule(1, 1), rest(), 0, scout(85))).toBe(true);
    expect(getActivityRepetitionXpMultiplier(0)).toBe(1);
    expect(getActivityRepetitionXpMultiplier(1)).toBe(0.75);
    expect(getActivityRepetitionXpMultiplier(2)).toBe(0.5);
    expect(getActivityRepetitionXpMultiplier(9)).toBe(0.35);
  });
});

describe("game calendar arithmetic", () => {
  it("orders dates, advances across season boundaries, and formats recent history", () => {
    expect(gameDateOrdinal({ season: 2, week: 3 })).toBeGreaterThan(
      gameDateOrdinal({ season: 2, week: 2 }),
    );
    expect(addGameWeeksWithSeasonLength({ season: 1, week: 38 }, 1)).toEqual({
      season: 2,
      week: 1,
    });
    expect(gameWeeksBetweenWithSeasonLength(
      { season: 1, week: 36 },
      { season: 2, week: 2 },
    )).toBe(4);
    expect(isGameDateAtOrAfter({ season: 2, week: 1 }, { season: 1, week: 38 })).toBe(true);
    expect(isGameDateAtOrAfter({ season: 1, week: 10 }, { season: 1, week: 11 })).toBe(false);
    expect(formatRelativeGameDate({ season: 1, week: 4 }, { season: 1, week: 4 })).toBe("This week");
    expect(formatRelativeGameDate({ season: 1, week: 3 }, { season: 1, week: 4 })).toBe("1 week ago");
    expect(formatRelativeGameDate({ season: 1, week: 1 }, { season: 1, week: 3 })).toBe("2 weeks ago");
    expect(formatRelativeGameDate({ season: 1, week: 1 }, { season: 1, week: 8 })).toBe(
      "Season 1, Week 1",
    );
    expect(getSeasonEndWindow(38, 4)).toEqual({ startWeek: 35, endWeek: 38 });
    expect(() => addGameWeeksWithSeasonLength({ season: 1, week: 1 }, -1)).toThrow(/non-negative/);
  });
});

describe("transfer window calendar", () => {
  it("opens summer and winter windows on the configured inclusive weeks", () => {
    const windows = initializeTransferWindows(3);
    expect(windows.map((window) => window.type)).toEqual(["summer", "winter"]);
    expect(isTransferWindowOpen(windows, 1)).toBe(true);
    expect(isTransferWindowOpen(windows, 8)).toBe(true);
    expect(isTransferWindowOpen(windows, 9)).toBe(false);
    expect(isTransferWindowOpen(windows, 20)).toBe(true);
    expect(isTransferWindowOpen(windows, 23)).toBe(true);
    expect(isTransferWindowOpen(windows, 24)).toBe(false);
    expect(getCurrentTransferWindow(windows, 21)?.type).toBe("winter");
    expect(getCurrentTransferWindow(windows, 12)).toBeUndefined();
  });

  it("flags deadline pressure in the closing week and builds a three-slot day", () => {
    const [summer] = initializeTransferWindows(1);
    expect(isDeadlineDayPressure(summer, 7)).toBe(false);
    expect(isDeadlineDayPressure(summer, 8)).toBe(true);
    expect(createDaySchedule(8, 1, 1)).toEqual({
      week: 8,
      season: 1,
      day: 1,
      slots: [null, null, null],
    });
  });
});
