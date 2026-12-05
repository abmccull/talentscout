import { describe, expect, it } from "vitest";
import { packRatingState, packSaveFileText, unpackRatingState } from "../../electron/save-rating-codec";
import { areEquivalentSaveStates } from "@/lib/saveStateComparison";

function appearances(id: string, player: string, rating: number) {
  return { [player]: { fixtureId: id, playerId: player, rating, stats: { goals: 1, cleanSheet: false, keyPasses: 0 }, source: "simulated" } };
}

describe("lossless v5 match-rating persistence", () => {
  it("preserves every appearance and the original JSON order across all fixture storage forms", () => {
    const shared = appearances("shared", "ace", 7.5);
    const copied = appearances("copied", "ace", 6.2);
    const canonical = appearances("divergent", "rival", 8);
    const different = { alternate: { playerId: "historical-alias", fixtureId: "earlier", stats: { custom: 91 } } };
    const historical = appearances("historical", "ace", 7.7);
    const state = {
      fixtures: {
        shared: { id: "shared", playerRatings: shared },
        copied: { playerRatings: JSON.parse(JSON.stringify(copied)), id: "copied" },
        divergent: { playerRatings: different },
        historical: { playerRatings: historical },
        unplayed: { id: "unplayed" },
      },
      matchRatings: { shared, copied, divergent: canonical, independent: different },
      finances: { appearancesRecorded: 3, transactions: [{ kind: "appearanceBonus", amount: 100 }] },
    };
    const original = JSON.stringify(state);
    const packed = packRatingState(state);
    expect(packRatingState(packed)).toBe(packed);
    const hydrated = unpackRatingState(JSON.parse(JSON.stringify(packed))) as typeof state;
    expect(JSON.stringify(hydrated)).toEqual(original);
    expect(areEquivalentSaveStates(hydrated, state)).toBe(true);
    const edited = JSON.parse(original);
    edited.fixtures.copied.playerRatings.ace.rating = 9.1;
    expect(areEquivalentSaveStates(hydrated, edited)).toBe(false);
    expect(hydrated.fixtures.shared.playerRatings).toBe(hydrated.matchRatings.shared);
    expect(hydrated.fixtures.copied.playerRatings).toBe(hydrated.matchRatings.copied);
    expect(hydrated.fixtures.divergent.playerRatings).toEqual(different);
    expect(hydrated.fixtures.historical.playerRatings).toEqual(historical);
    expect(unpackRatingState(state)).toBe(state);
    expect(JSON.stringify(state)).toBe(original);
  });

  it("rejects missing referenced tables and invalid player indexes", () => {
    expect(() => unpackRatingState({ fixtures: { missing: { playerRatings: "TSMR1" } }, matchRatings: ["TSMR1", [], [], {}] })).toThrow();
    expect(() => unpackRatingState({ fixtures: {}, matchRatings: ["TSMR1", [], [[]], { match: [[15, 0]] }] })).toThrow();
  });

  it("bounds repeated dictionary strings during reconstruction", () => {
    const players = Array.from({ length: 150 }, (_, index) => String(index));
    const rows = players.map((_, index) => [index, 0, 1]);
    const oversized = ["TSMR1", players, [["x".repeat(1024 * 1024)]], { match: rows }];
    expect(() => unpackRatingState({ fixtures: {}, matchRatings: oversized })).toThrow();
  });

  it.each([5, 6])("writes schema %i portable files with full match evidence and leaves unrelated exports byte-identical", (schemaVersion) => {
    const table = { academy: { ...appearances("cup", "academy", 7.2).academy,
      rolePassage: { minute: 35, position: "CM", route: 0, completed: false },
      fieldworkPassage: { version: 1, problemId: "tempo", actorId: "academy", opponentId: "opposition", partnerId: "home-eight" } } };
    const state = { fixtures: { cup: { playerRatings: table } }, matchRatings: { cup: table } };
    const file = packSaveFileText(JSON.stringify({ schemaVersion, name: "Scouting career", state }));
    expect(JSON.parse(file).state.matchRatings[0]).toBe("TSMR1");
    expect(unpackRatingState(JSON.parse(file).state)).toEqual(state);
    expect(packSaveFileText(file)).toBe(file);
    const mod = '{  "name": "Country data", "players": [] }';
    expect(packSaveFileText(mod)).toBe(mod);
    expect(packSaveFileText("scouting notes")).toBe("scouting notes");
  });
});
