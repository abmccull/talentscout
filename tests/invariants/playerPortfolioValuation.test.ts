import { describe, expect, it } from "vitest";
import type { PlayerMovementEvent } from "@/engine/core/types";
import { getPlayerPortfolioValuation } from "@/engine/reports/playerPortfolioValuation";
import { packArchivedMovement } from "@/engine/world/archivedMovements";
import type { StoredMovementSummary } from "@/engine/world/archivedMovements";
import type { WorldSeasonHistory } from "@/engine/world/worldHistory";

type Source = Parameters<typeof getPlayerPortfolioValuation>[0];
type FiledQuote = Source["reports"][string];
const playerId = "prospect";
const quote = (id: string, fields: Partial<FiledQuote> = {}): FiledQuote => ({
  id, scoutId: "scout", playerId, submittedSeason: 1, submittedWeek: 4, estimatedValue: 60_000, ...fields,
});
const move = (id: string, fields: Partial<PlayerMovementEvent> = {}): PlayerMovementEvent => ({
  id, playerId, type: "permanentTransfer", week: 1, season: 2, ...fields,
});
const archive = (season: number, rows: StoredMovementSummary[]): WorldSeasonHistory => ({
  season, recordedAfterTotalWeeks: 52, leagues: [], clubs: [], players: [], playerMovementSummaries: rows,
});
function source(fields: Partial<Source> = {}): Source {
  return { currentSeason: 2, currentWeek: 8, scout: { id: "scout" }, reports: {},
    clubs: { academy: { name: "Academy" }, harbor: { name: "Harbor City" } }, ...fields };
}

describe("player portfolio valuation", () => {
  it("returns dated, authored estimates in filing order, preserving old point estimates and uncertainty", () => {
    const old = quote("old", { submittedWeek: 51, estimatedValue: 95_000 });
    const latest = { ...quote("revision-2", { submittedSeason: 2, submittedWeek: 1, revision: 2,
      estimatedValue: 70_000, estimatedValueRange: [40_000, 120_000] }),
      get marketValueAtSubmission(): number { throw new Error("private report benchmark read"); } };
    const state = { ...source({ reports: {
      latest, old, first: quote("revision-1", { submittedSeason: 2, submittedWeek: 1, revision: 1 }),
      otherAuthor: quote("staff", { scoutId: "someone-else" }), otherPlayer: quote("other", { playerId: "else" }),
      future: quote("future", { submittedSeason: 2, submittedWeek: 9 }),
      undated: quote("undated", { submittedWeek: 0 }), empty: quote("none", { estimatedValue: 0 }),
    } }), get players(): never { throw new Error("world price read"); } };
    const result = getPlayerPortfolioValuation(state, playerId);
    expect(result.estimates.map(row => row.reportId)).toEqual(["revision-2", "revision-1", "old"]);
    expect(result.latestEstimate).toEqual({ reportId: "revision-2", season: 2, week: 1, midpoint: 70_000, range: [40_000, 120_000] });
    expect(result.estimates[2]).toEqual({ reportId: "old", season: 1, week: 51, midpoint: 95_000 });
  });

  it("does not invent a quote or usable bounds in thin and damaged old saves", () => {
    const damaged = quote("point", { estimatedValueRange: [75_000, 80_000] });
    const state = source({ reports: { damaged, invalid: quote("invalid", { estimatedValue: Number.NaN }) } });
    expect(getPlayerPortfolioValuation(state, playerId).latestEstimate).toEqual({
      reportId: "point", season: 1, week: 4, midpoint: 60_000,
    });
    expect(getPlayerPortfolioValuation(state, "unpriced")).toEqual({ latestEstimate: undefined, estimates: [], movements: [] });
  });

  it("joins old youth-pool filing IDs only through a retained identity mapping", () => {
    const state = source({ reports: { old: quote("old", { playerId: "youth-entry" }) },
      unsignedYouth: { "youth-entry": { player: { id: playerId } } },
      playerMovementHistory: [move("sale", { fee: 17_000 })] });
    const result = getPlayerPortfolioValuation(state, playerId);
    expect(result.latestEstimate?.reportId).toBe("old");
    expect(getPlayerPortfolioValuation(state, "youth-entry")).toEqual(result);
    expect(getPlayerPortfolioValuation({ ...state, unsignedYouth: {} }, playerId).latestEstimate).toBeUndefined();
  });

  it("follows successive clubs through compaction without counting a move twice or pricing an unknown sale", () => {
    const debut = move("move_1_4_1_prospect_youthSigning", { type: "youthSigning", season: 1, week: 4, toClubId: "academy" });
    const sale = move("move_1_10_2_prospect_permanentTransfer", { season: 1, week: 10, fromClubId: "academy", toClubId: "harbor", fee: 180_000 });
    const packed = [debut, sale].map(({ season, ...event }) => packArchivedMovement(season, event));
    expect(packed.every(Array.isArray)).toBe(true);
    const next = move("move_2_4_18_prospect_loanBuyOption", { type: "loanBuyOption", week: 4, fromClubId: "harbor", toClubId: "old-club" });
    const state = source({ worldHistory: { version: 1, latestRecordedSeason: 1, seasons: [archive(1, packed)] },
      playerMovementHistory: [next, { ...sale, fee: undefined },
        move("other", { playerId: "someone" }), move("future", { week: 9 })] });
    const { movements } = getPlayerPortfolioValuation(state, playerId);
    expect(movements).toEqual([
      { id: next.id, season: 2, week: 4, type: "loanBuyOption", fromClubId: "harbor", fromClubName: "Harbor City", toClubId: "old-club", toClubName: undefined },
      { id: sale.id, season: 1, week: 10, type: "permanentTransfer", fromClubId: "academy", fromClubName: "Academy", toClubId: "harbor", toClubName: "Harbor City", fee: 180_000 },
      { id: debut.id, season: 1, week: 4, type: "youthSigning", toClubId: "academy", toClubName: "Academy", fee: 0 },
    ]);
    const compactOnly = source({ ...state, playerMovementHistory: [next] });
    expect(getPlayerPortfolioValuation(compactOnly, playerId).movements).toEqual(movements);
  });

  it("separates a free signing with a personal bonus, a loan fee, a true zero sale and a missing fee", () => {
    const changes = [
      move("move_2_1_9_prospect_release", { type: "release", fromClubId: "academy" }),
      move("move_2_1_10_prospect_freeAgentSigning", { type: "freeAgentSigning", fee: 15_000, toClubId: "harbor" }),
      move("loan", { week: 2, type: "loanStart", fee: 1_500 }),
      move("recall", { week: 3, type: "loanRecall" }),
      move("sale", { week: 4, fee: 0 }),
      move("unknown", { week: 5 }),
      move("damaged", { week: 6, fee: -500 }),
      move("renewal", { week: 7, type: "contractRenewal", fee: 50_000 }),
    ];
    const rows = getPlayerPortfolioValuation(source({ playerMovementHistory: changes }), playerId).movements;
    expect(rows.map(row => [row.type, row.fee])).toEqual([
      ["permanentTransfer", undefined], ["permanentTransfer", undefined], ["permanentTransfer", 0],
      ["loanRecall", undefined], ["loanStart", 1_500], ["freeAgentSigning", 0], ["release", undefined],
    ]);
  });

  it("does not convert a season registration snapshot, asking price or a report benchmark into a completed sale", () => {
    const season = archive(1, []);
    season.players.push({ playerId, age: 20, position: "CM", currentAbility: 100, marketValue: 900_000,
      registeredClubId: "harbor", status: "contracted", movementEventIds: ["former-sale"] });
    const result = getPlayerPortfolioValuation(source({ worldHistory: { version: 1, latestRecordedSeason: 1, seasons: [season] } }), playerId);
    expect(result.movements).toEqual([]);
    expect(result.latestEstimate).toBeUndefined();
  });
});
