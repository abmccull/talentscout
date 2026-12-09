import { describe, expect, it } from "vitest";
import {
  archivedClubSeasonId,
  archivedPlayerSeasonId,
  compactArchivedSeasonSnapshots,
  isValidArchivedSeasonSnapshots,
  packArchivedClubSeason,
  packArchivedPlayerSeason,
  readArchivedClubSeason,
  readArchivedPlayerSeason,
} from "@/engine/world/archivedSeasonSnapshots";
import type { ClubSeasonHistory, PlayerSeasonHistory, WorldHistoryState } from "@/engine/world/worldHistory";

const club: ClubSeasonHistory = {
  clubId: "alpha",
  leagueId: "upper",
  standing: {
    position: 20, tableSize: 20, played: 38, won: 5, drawn: 9, lost: 24,
    goalsFor: 27, goalsAgainst: 64, goalDifference: -37, points: 24,
  },
  leagueMovement: "relegated",
  nextLeagueId: "lower",
  reputation: 63,
  budget: 450_000,
  scoutingPhilosophy: "marketSmart",
  profileIndex: 0,
  doctrineValues: [1, "valueTrader", [21, 26], "balanced", "medium", "local", 45, 55, 35, 70, 40, 60, "resale"],
};

const player: PlayerSeasonHistory = {
  playerId: "player",
  firstName: "Avery",
  lastName: "Player",
  nationality: "English",
  age: 19,
  position: "CM",
  currentAbility: 100,
  marketValue: 450_000,
  registeredClubId: "alpha",
  contractClubId: "beta",
  loanParentClubId: "beta",
  status: "onLoan",
  movementEventIds: ["loan-start", "loan-return"],
};

function worldHistory(): WorldHistoryState {
  return {
    version: 1,
    latestRecordedSeason: 1,
    clubProfiles: [{ manager: {
      managerId: "manager-alpha", managerName: "A. Manager", scoutingPreference: "balanced",
      reportInfluence: 0.65, preferredFormation: "4-3-3",
    } }],
    seasons: [{ season: 1, recordedAfterTotalWeeks: 46, leagues: [], clubs: [club], players: [player] }],
  };
}

describe("archived season snapshot codec", () => {
  it("round-trips canonical club facts and standings byte for byte through JSON", () => {
    const packed = packArchivedClubSeason(club);
    expect(Array.isArray(packed)).toBe(true);
    expect(packArchivedClubSeason(packed)).toBe(packed);
    const stored = JSON.parse(JSON.stringify(packed)) as typeof packed;
    expect(archivedClubSeasonId(stored)).toBe(club.clubId);
    expect(JSON.stringify(readArchivedClubSeason(stored))).toBe(JSON.stringify(club));
  });

  it("packs snapshots whose object keys were reordered in a legacy JSONB slot", () => {
    const reordered = <T extends object>(record: T) =>
      Object.fromEntries(Object.entries(record).reverse()) as T;
    const history = worldHistory();
    const performance = {
      appearances: 1, starts: 0, minutesPlayed: 0, appearancesWithoutMinutes: 0,
      averageRating: 6.3, goals: 0, assists: 0, cleanSheets: 0,
    };
    history.seasons[0].clubs = [reordered({ ...club, standing: reordered(club.standing!) })];
    history.seasons[0].players = [reordered({ ...player, performance: reordered(performance) })];
    const { clubs, players } = compactArchivedSeasonSnapshots(history).seasons[0];
    expect(Array.isArray(clubs[0])).toBe(true);
    expect(Array.isArray(players[0])).toBe(true);
    expect(JSON.stringify(readArchivedClubSeason(clubs[0]))).toBe(JSON.stringify(club));
    expect(JSON.stringify(readArchivedPlayerSeason(players[0]))).toBe(JSON.stringify({ ...player, performance }));
  });

  it("distinguishes missing, incomplete, and measured zero minutes in player history", () => {
    const incomplete = { appearances: 1, starts: 0, appearancesWithoutMinutes: 1, averageRating: 6.3, goals: 0, assists: 0, cleanSheets: 0 };
    const measured = { appearances: 1, starts: 0, minutesPlayed: 0, appearancesWithoutMinutes: 0, averageRating: 6.3, goals: 0, assists: 0, cleanSheets: 0 };
    for (const row of [player, { ...player, performance: incomplete }, { ...player, performance: measured }]) {
      const packed = packArchivedPlayerSeason(row);
      expect(Array.isArray(packed)).toBe(true);
      expect(packArchivedPlayerSeason(packed)).toBe(packed);
      const stored = JSON.parse(JSON.stringify(packed)) as typeof packed;
      expect(archivedPlayerSeasonId(stored)).toBe(row.playerId);
      expect(JSON.stringify(readArchivedPlayerSeason(stored))).toBe(JSON.stringify(row));
    }
  });

  it("keeps legacy extra keys and explicit nulls inline", () => {
    const customClub = { ...club, archivedNote: "First scouting director" };
    const customPlayer = { ...player, firstName: null } as unknown as PlayerSeasonHistory;
    expect(packArchivedClubSeason(customClub)).toBe(customClub);
    expect(packArchivedPlayerSeason(customPlayer)).toBe(customPlayer);
  });

  it("compacts mixed histories idempotently and rejects damaged packed rows and references", () => {
    const history = worldHistory();
    const customClub = { ...club, clubId: "beta", archivedNote: "Legacy fact" };
    history.seasons[0].clubs.push(customClub);
    const compacted = compactArchivedSeasonSnapshots(history);
    const restored = JSON.parse(JSON.stringify(compacted)) as WorldHistoryState;
    expect(restored.seasons[0].clubs[0]).toEqual(packArchivedClubSeason(club));
    expect(restored.seasons[0].clubs[1]).toEqual(customClub);
    expect(restored.seasons[0].players[0]).toEqual(packArchivedPlayerSeason(player));
    expect(compactArchivedSeasonSnapshots(restored)).toBe(restored);
    expect(isValidArchivedSeasonSnapshots(restored)).toBe(true);
    expect(isValidArchivedSeasonSnapshots({ ...restored, clubProfiles: [] })).toBe(false);
    expect(isValidArchivedSeasonSnapshots({ ...restored, seasons: [{ ...restored.seasons[0], players: [[1, "player"]] }] })).toBe(false);
  });
});
