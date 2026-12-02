import "fake-indexeddb/auto";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { describe, expect, it, vi } from "vitest";
import { getCountryDataSync } from "@/data";
import { advanceWeek, processWeeklyTick } from "@/engine/core/gameLoop";
import type { GameState } from "@/engine/core/types";
import { compactCompletedSeasonHistory } from "@/engine/core/weeklySimulationPipeline";
import { createRNG } from "@/engine/rng";
import { refreshCulturalCalendarState } from "@/engine/world/culturalCalendarState";
import { db, deleteSave, saveGame } from "@/lib/db";
import { MAX_SAVE_LOGICAL_BYTES } from "@/lib/saveCompression";
import { processWeeklySeasonRollover } from "@/stores/actions/weeklySeasonRollover";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/stores/actions/persistGameplayAutosave", async (original) => ({
  ...(await original<typeof import("@/stores/actions/persistGameplayAutosave")>()),
  queueGameplayAutosave: vi.fn(),
}));

// England plus the automatically activated secondary countries is the audit workload.
// A separate opt-in profile exercises the larger England/Spain/Germany career.
const seed = "five-season-weekly-budget";
const countries = process.env.WEEKLY_PERFORMANCE_PROFILE === "mature-three-country"
  ? ["england", "spain", "germany"]
  : ["england"];
const output = process.env.WEEKLY_PERFORMANCE_OUTPUT;

function measuredWeek(before: GameState) {
  const { currentSeason, currentWeek } = before;
  const rng = createRNG(`${seed}-s${currentSeason}-w${currentWeek}`);
  const cpuStart = process.cpuUsage();
  const start = performance.now();
  const result = processWeeklyTick(before, rng);
  const advanced = advanceWeek(before, result);
  const coreMs = performance.now() - start;
  let state = advanced;
  let maintenanceMs = 0;
  if (result.endOfSeasonTriggered) {
    // The normal career path creates next year's real fixtures, consolidates match
    // ratings into season records, and compacts completed history in this order.
    const maintenanceStart = performance.now();
    const rolled = processWeeklySeasonRollover({
      state: advanced, beforeTick: before, sourceState: before,
      endOfSeasonTriggered: true, predictionAccuracyBonus: 0,
    }).state;
    state = compactCompletedSeasonHistory(before, {
      ...rolled, culturalCalendarState: refreshCulturalCalendarState(rolled),
    });
    maintenanceMs = performance.now() - maintenanceStart;
  }
  const cpu = process.cpuUsage(cpuStart);
  // Serialization, storage and all test observations remain outside both clocks.
  const rawRolloverBytes = result.endOfSeasonTriggered
    ? Buffer.byteLength(JSON.stringify(advanced))
    : undefined;
  const intake = {
    academy: result.endOfSeasonTriggered ? Object.keys(state.players).filter(id => !advanced.players[id]).length : 0,
    regional: (result.newUnsignedYouth ?? []).filter(youth => state.unsignedYouth[youth.id] && !before.unsignedYouth[youth.id]).length,
  };
  return {
    state, coreMs, maintenanceMs, rawRolloverBytes, intake, cpuMs: (cpu.user + cpu.system) / 1_000,
    endOfSeason: result.endOfSeasonTriggered,
    matchesPlayed: result.fixturesPlayed.length,
  };
}

async function measureStoredSave(state: GameState) {
  const rawBytes = Buffer.byteLength(JSON.stringify(state));
  const slot = 1;
  try {
    await saveGame(slot, "Benchmark", state);
    const row = await db.saves.get(slot);
    if (!row) throw new Error("The v5 journal did not write a benchmark save.");
    return { rawBytes, logicalBytes: row.logicalBytes, gzipBytes: row.compressedState.byteLength };
  } catch (error) {
    // Complete all five seasons and report every unsupported real save size.
    if (error instanceof Error && error.message.includes("exceeds the supported byte limit")) {
      return { rawBytes, logicalBytes: null, gzipBytes: null };
    }
    throw error;
  } finally {
    await deleteSave(slot);
  }
}

type StoredSize = Awaited<ReturnType<typeof measureStoredSave>>;
type SeasonBoundary = StoredSize & {
  season: number;
  matchesPlayed: number;
  players: number;
  fixtures: number;
  ratingFixtures: number;
  heapUsed: number;
  rawRolloverBytes: number;
  coreMs: number;
  maintenanceMs: number;
  cpuMs: number;
  academyIntake: number;
  regionalIntake: number;
};

describe("weekly simulation performance budget", () => {
  it("advances five complete seasons with bounded ordinary weeks, rollovers and save growth", async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Alex", scoutLastName: "Vale", scoutAge: 24, nationality: "English",
      specialization: "youth", difficulty: "normal", worldSeed: seed,
      selectedCountries: countries, startingCountry: "england", openingMode: "desk",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    });
    let state = useGameStore.getState().gameState!;
    expect(state.countries.filter(country => !getCountryDataSync(country))).toEqual([]);
    useGameStore.setState({ gameState: null });
    const initial = { players: Object.keys(state.players).length, clubs: Object.keys(state.clubs).length };
    const ordinary: number[] = [];
    let ordinaryCpuMs = 0;
    const rolloversMs: number[] = [];
    const boundaries: SeasonBoundary[] = [];
    const monthly: (StoredSize & { season: number; week: number })[] = [];
    let fixturesPlayed = 0;
    let playerWeeks = 0;
    let matchesThisSeason = 0;
    let regionalIntakeThisSeason = 0;
    let scheduledMatches = Object.keys(state.fixtures).length;

    function summary() {
      return {
        seed, countries, initial, playerWeeks, fixturesPlayed, ordinaryWeeks: ordinary.length,
        meanOrdinaryMs: ordinary.reduce((sum, ms) => sum + ms, 0) / ordinary.length,
        meanOrdinaryCpuMs: ordinaryCpuMs / ordinary.length,
        rolloversMs, boundaries, monthly,
        heapMeasurement: typeof globalThis.gc === "function" ? "after-gc" : "uncollected",
      };
    }
    function reportProgress() {
      if (output) writeFileSync(`${output}.progress.json`, JSON.stringify(summary(), null, 2) + "\n");
    }
    while (boundaries.length < 5) {
      const { currentSeason: season, currentWeek: week } = state;
      playerWeeks += Object.keys(state.players).length;
      const measured = measuredWeek(state);
      state = measured.state;
      fixturesPlayed += measured.matchesPlayed;
      matchesThisSeason += measured.matchesPlayed;
      regionalIntakeThisSeason += measured.intake.regional;
      if (measured.endOfSeason) {
        rolloversMs.push(measured.coreMs + measured.maintenanceMs);
        const stored = await measureStoredSave(state);
        globalThis.gc?.();
        boundaries.push({
          season, ...stored, matchesPlayed: matchesThisSeason,
          players: Object.keys(state.players).length,
          fixtures: Object.keys(state.fixtures).length, ratingFixtures: Object.keys(state.matchRatings).length,
          heapUsed: process.memoryUsage().heapUsed,
          rawRolloverBytes: measured.rawRolloverBytes!,
          coreMs: measured.coreMs, maintenanceMs: measured.maintenanceMs, cpuMs: measured.cpuMs,
          academyIntake: measured.intake.academy, regionalIntake: regionalIntakeThisSeason,
        });
        reportProgress();
        expect(matchesThisSeason).toBeGreaterThanOrEqual(scheduledMatches);
        expect(state.currentSeason).toBe(season + 1);
        expect(state.currentWeek).toBe(1);
        expect(measured.intake.academy).toBeGreaterThan(0);
        expect(regionalIntakeThisSeason).toBeGreaterThan(0);
        expect(measured.intake.regional).toBe(0);
        regionalIntakeThisSeason = 0;
        expect(Object.keys(state.matchRatings)).toHaveLength(0);
        expect(Object.values(state.players).every(player => (player.recentMatchRatings?.length ?? 0) <= 6)).toBe(true);
        scheduledMatches = Object.values(state.fixtures).filter(fixture => fixture.season === state.currentSeason).length;
        expect(scheduledMatches).toBeGreaterThan(0);
        matchesThisSeason = 0;
      } else {
        ordinary.push(measured.coreMs);
        ordinaryCpuMs += measured.cpuMs;
        expect(state.currentSeason).toBe(season);
        expect(state.currentWeek).toBe(week + 1);
        if (week % 4 === 0) {
          monthly.push({ season, week, ...await measureStoredSave(state) });
          globalThis.gc?.();
          reportProgress();
        }
      }
    }
    const totals = summary();
    if (output) writeFileSync(output, JSON.stringify(totals, null, 2) + "\n");
    console.info(JSON.stringify({
      initial, playerWeeks, fixturesPlayed, meanOrdinaryMs: totals.meanOrdinaryMs, rolloversMs, boundaries,
    }));
    expect.soft(totals.meanOrdinaryMs, "mean ordinary tick in milliseconds").toBeLessThan(250);
    expect.soft(Math.max(...rolloversMs), "slowest full rollover in milliseconds").toBeLessThan(1_500);
    const unsupported = [...monthly, ...boundaries]
      .filter(save => save.gzipBytes === null || (save.logicalBytes ?? Infinity) >= MAX_SAVE_LOGICAL_BYTES)
      .map(save => ({ season: save.season, week: "week" in save ? save.week : "rollover", rawBytes: save.rawBytes }));
    expect.soft(unsupported, "v5 saves that could not fit").toEqual([]);
    // Five years of fixed-size competition must not retain another complete
    // world's worth of data beyond the established first-year career.
    const first = boundaries[0];
    expect.soft(Math.max(...boundaries.map(row => row.logicalBytes ?? Infinity))).toBeLessThan((first.logicalBytes ?? 0) * 2);
    if (globalThis.gc) {
      expect.soft(Math.max(...boundaries.map(row => row.heapUsed))).toBeLessThan(first.heapUsed * 2);
    }
  }, 1_800_000);
});
