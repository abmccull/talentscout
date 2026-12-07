import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { packRatingState, packSaveFileText, packSaveRecord, ratingStateSchemaVersion, serializeRatingState, unpackRatingState } from "../../electron/save-rating-codec";
import { areEquivalentSaveStates, areEquivalentWorkerValues } from "@/lib/saveStateComparison";

const { packCareerTables } = createRequire(import.meta.url)("../../electron/save-career-tables.js") as {
  packCareerTables: (state: Record<string, unknown>) => Record<string, unknown>;
};

function appearances(id: string, player: string, rating: number) {
  return { [player]: { fixtureId: id, playerId: player, rating, stats: { goals: 1, cleanSheet: false, keyPasses: 0 }, source: "simulated" } };
}

describe("lossless v5 match-rating persistence", () => {
  it("accepts the JSON form of signed zero while preserving strict worker comparisons", () => {
    const generated = { personalityProfile: { bigMatchModifier: -0 } };
    const decoded = JSON.parse(JSON.stringify(generated));
    expect(areEquivalentSaveStates(generated, decoded)).toBe(true);
    expect(areEquivalentWorkerValues(generated, decoded)).toBe(false);
    expect(areEquivalentSaveStates({ rating: NaN }, { rating: null })).toBe(false);
  });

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

describe("large-career table dictionaries", () => {
  it("restores every ordered key, literal token, original match appearance and divergent fixture after a portable save", () => {
    const literal = { first: "@0", second: "@@quoted", third: ["*0", "**", ["**", "@"]], fourth: -9 };
    const names = ["__proto__", ...Array.from({ length: 90 }, (_, i) => "Academy prospect number " + i)];
    const players = Object.fromEntries(names.map((name, i) => [name, {
      firstName: "Repeated first name", lastName: name, scoutingReport: literal, season: i,
      observations: Object.fromEntries([["__proto__", "a shown note"], ["constructor", false]]),
    }]));
    const matchRatings = Object.fromEntries(names.map((name, i) =>
      [name, appearances(name, names[(i+1)%names.length], i / 4)]));
    const fixtures = Object.fromEntries(names.map((name, i) => [name, {
      playerRatings: i ? matchRatings[name] : { independent: { alternate: "@1" } },
    }]));
    const original = { players, matchRatings, fixtures, finances: { transactions: [{ referenceId: "immutable" }] } };
    const legacy = packRatingState(original) as Record<string, unknown>;
    expect(ratingStateSchemaVersion(legacy)).toBe(6);
    expect(serializeRatingState(original)).toEqual({ text: JSON.stringify(legacy), schemaVersion: 6 });
    const packed = packCareerTables(legacy);
    expect(ratingStateSchemaVersion(packed)).toBe(7);
    expect(packRatingState(packed)).toBe(packed);
    expect(serializeRatingState(packed).schemaVersion).toBe(7);
    const file = JSON.parse(packSaveFileText(JSON.stringify({ schemaVersion: 6, state: packed })));
    expect(file.schemaVersion).toBe(7);
    expect(JSON.stringify(unpackRatingState(file.state))).toBe(JSON.stringify(original));
    expect(packSaveRecord(file)).toBe(file);
  });

  it("rejects malformed and ambiguous schema and string references before producing a state", () => {
    const table = (schemas: unknown, strings: unknown, data: unknown) =>
      ({ players: ["TSCT1", schemas, strings, data], matchRatings: {}, fixtures: {} });
    for (const malformed of [
      table([["a", "a"]], [], ["*0", 1, 2]), table([["a"]], [], ["*01", 3]),
      table([["a"]], [], ["*0"]), table([["a"]], [], ["*0", "@0"]),
      table([], ["word", "word"], {}), table([], [], ["**", 23]), table([], [], ["*not-a-token"]),
      table([], [], []), table([], [], { data: "@00" }),
    ]) expect(() => unpackRatingState(malformed)).toThrow(/compressed career table/);
  });

  it("charges dictionary expansion across both career tables and the nested fixture mirror", () => {
    const text = "x".repeat(1024 * 1024);
    const rows = (length: number) => Object.fromEntries(Array.from({ length }, (_, i) => [String(i), ["*0", "@0"]]));
    const players = ["TSCT1", [["record"]], [text], rows(50)];
    const ratings = ["TSCT1", [["record"]], [text], rows(40)];
    expect(() => unpackRatingState({ players, matchRatings: ratings, fixtures: {} })).toThrow();
    const rating = ["TSMR1", ["first"], [[text]], { one: [[0, 0, 2]] }];
    const nearLimit = ["TSCT1", [["record"]], [text], rows(126)];
    expect(() => unpackRatingState({ players: nearLimit, matchRatings: rating, fixtures: { one: { playerRatings: "TSMR1" } } })).toThrow();
  });
});
