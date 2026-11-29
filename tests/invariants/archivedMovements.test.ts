import { describe, expect, it } from "vitest";
import type { Player } from "@/engine/core/types";
import { collectAnalysisSubjects } from "@/engine/observation/analysisMetrics";
import {
  packArchivedMovement, readArchivedMovement, readArchivedMovements, type StoredMovementSummary,
} from "@/engine/world/archivedMovements";
import type { PlayerMovementArchiveSummary } from "@/engine/world/worldHistoryTypes";

const season = 12;
const playerId = "academy_club_s1_player_1";
const move: PlayerMovementArchiveSummary = {
  id: `move_12_6_0_${playerId}_permanentTransfer`, playerId, type: "permanentTransfer", week: 6,
};

describe("archived movement representation", () => {
  it("recovers every optional field combination, including a zero fee and an index of zero", () => {
    for (let mask = 0; mask < 16; mask++) {
      const original = { ...move, ...(mask & 1 ? { fromClubId: "home" } : {}),
        ...(mask & 2 ? { toClubId: "away" } : {}), ...(mask & 4 ? { contractClubId: "parent" } : {}),
        ...(mask & 8 ? { fee: 0 } : {}) };
      const packed = packArchivedMovement(season, original);
      expect(Array.isArray(packed)).toBe(true);
      expect(packArchivedMovement(season, packed)).toBe(packed);
      const loaded = JSON.parse(JSON.stringify(packed));
      const expanded = readArchivedMovement(season, loaded)!;
      expect(expanded).toStrictEqual(original);
      expect(packArchivedMovement(season, expanded)).toStrictEqual(packed);
    }
  });

  it("preserves custom IDs, foreign fields and damaged records without inventing source facts", () => {
    const custom = { ...move, clubStory: "Local academy promise" };
    const mod = { ...move, type: "communityGrant" } as unknown as PlayerMovementArchiveSummary;
    const unsupported = [2, 0, playerId, "permanentTransfer", 6] as unknown as StoredMovementSummary;
    const damaged = { ...move, fee: null } as unknown as PlayerMovementArchiveSummary;
    for (const row of [custom, mod, damaged, unsupported, { ...move, id: "legacy-international-move" },
      { ...move, id: move.id.replace("_0_", "_00_") }]) {
      expect(packArchivedMovement(season, row)).toBe(row);
    }
    expect(readArchivedMovement(season, damaged)).toBeUndefined();
    expect(readArchivedMovement(season, unsupported)).toBeUndefined();
    expect([...readArchivedMovements({ season, playerMovementSummaries: [custom, unsupported, mod] })]).toStrictEqual([custom, mod]);
  });

  it("preserves the most recent archived fee across legacy and packed rows", () => {
    const latest = { ...move, id: `move_12_8_2_${playerId}_permanentTransfer`, week: 8, fee: 17_500 };
    const archive = { season, recordedAfterTotalWeeks: 552, clubs: [], leagues: [], players: [],
      playerMovementSummaries: [packArchivedMovement(season, latest), { ...move, id: "legacy", fee: 30_000 }] };
    const subjects = collectAnalysisSubjects({
      currentSeason: 13, fixtures: {}, matchRatings: {},
      worldHistory: { version: 1, latestRecordedSeason: season, seasons: [archive] },
    }, { [playerId]: { id: playerId } as Player });
    expect(subjects[playerId].lastFee).toEqual({ season, week: 8, amount: 17_500 });
  });
});
