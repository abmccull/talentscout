import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { migrateSaveRecord, migrateSaveState } from "@/lib/db";

const goldenV5Path = fileURLToPath(
  new URL("../fixtures/saves/v5-save-record.json", import.meta.url),
);

describe("career chronology persistence", () => {
  it("preserves earned tier dates and incomplete lower-tier history", () => {
    const record = JSON.parse(readFileSync(goldenV5Path, "utf8")) as unknown;
    const state = migrateSaveRecord(record).state;
    state.currentSeason = 13;
    state.scout.careerTier = 4;
    state.careerChronology = {
      version: 1, startedSeason: 1, lastAgedSeason: 13, completedSeasons: 12, peakTier: 5,
      tierReachedAt: { 5: { season: 10, week: 4 } },
    };
    const loaded = migrateSaveState(state);
    expect(loaded.careerChronology).toEqual(state.careerChronology);
    expect(migrateSaveState(loaded)).toEqual(loaded);
  });
});
