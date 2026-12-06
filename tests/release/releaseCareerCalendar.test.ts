import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { getSeasonLength } from "@/engine/core/gameDate";
import { useGameStore } from "@/stores/gameStore";
import { admitEnglandReleaseCalendar } from "./releaseCareerCalendar";
import { validateReleaseCalendarReceipt } from "../../scripts/release-calendar-receipt.mjs";

let opening: GameState;

beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Sam", scoutLastName: "Turner", scoutAge: 27, specialization: "youth", difficulty: "normal",
    worldSeed: "release-calendar-check", selectedCountries: ["england"], startingCountry: "england", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  opening = useGameStore.getState().gameState!;
});

it("checks the built-in England career against its fixture length and one elapsed week per advance", () => {
  const calendar = admitEnglandReleaseCalendar(opening, 30);
  expect(getSeasonLength(opening.fixtures, 1)).toBe(46);
  expect(calendar.receipt.maxCanonicalTicks).toBe(1380);
  const weekTwo = { ...opening, currentWeek: 2, totalWeeksPlayed: 1 };
  expect(() => calendar.assertDate(weekTwo, 1)).not.toThrow();
  expect(() => calendar.assertDate(opening, 1)).toThrow(/expected S1 W2/);
  expect(() => calendar.assertDate({ ...weekTwo, currentWeek: 3 }, 1)).toThrow(/expected S1 W2/);
  expect(() => calendar.assertDate({ ...weekTwo, totalWeeksPlayed: 2 }, 1)).toThrow();
  expect(() => calendar.assertComplete(weekTwo, 1)).toThrow(/ended after 1/);
  expect(() => admitEnglandReleaseCalendar({ ...opening, leagues: {} }, 30)).toThrow(/leagues/);
  expect(() => admitEnglandReleaseCalendar({ ...opening, fixtures: {} }, 30)).toThrow(/fixture weeks/);
});

it("rejects short careers, incomplete final weeks and mismatched release calendar receipts", () => {
  const calendarAdmission = admitEnglandReleaseCalendar(opening, 30).receipt;
  const run = { reachedSeason: 31, reachedWeek: 1, canonicalTicks: 1380, calendarWeeksSpanned: 1380, calendarAdmission };
  expect(validateReleaseCalendarReceipt(run, 30)).toEqual([]);
  for (const defect of [
    { reachedWeek: 2 }, { canonicalTicks: 1379, calendarWeeksSpanned: 1379 },
    { calendarAdmission: undefined }, { calendarAdmission: { ...calendarAdmission, weeksPerSeason: 38 } },
  ]) {
    expect(validateReleaseCalendarReceipt({ ...run, ...defect }, 30).length).toBeGreaterThan(0);
  }
});

