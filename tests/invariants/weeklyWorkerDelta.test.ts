import { describe, expect, it, vi } from "vitest";
import type { GameState } from "@/engine/core/types";
import {
  compactWeeklyWorkerCommit,
  materializeWeeklyWorkerCommit,
} from "@/stores/actions/weeklyHeadlessTransaction";

describe("weekly worker state delta", () => {
  it("sends only amended obligations for a mature club and preserves the complete local ledger", () => {
    const obligations = Array.from({ length: 100 }, (_, index) => ({ id: String(index), amount: 1000 }));
    const revised = obligations.map((row, index) => index === 45 ? { ...row, amount: 700 } : row);
    const base = { clubs: { first: { financialObligations: obligations, budget: 50 } } } as unknown as GameState;
    const next = { clubs: { first: { financialObligations: revised, budget: 49 } } } as unknown as GameState;
    const compact = compactWeeklyWorkerCommit(base, { patch: { gameState: next }, tutorialCommands: [] }, 0);
    expect(JSON.stringify(compact.gameState).length).toBeLessThan(700);
    expect(materializeWeeklyWorkerCommit(base, structuredClone(compact)).patch.gameState).toStrictEqual(next);
  });

  it("retains field presence and record iteration order without serializing gameplay commits", () => {
    const source = { players: { a: { id: "a" }, b: { id: "b" } }, currentWeek: 1 } as unknown as GameState;
    const next = { ...source, players: { b: source.players.b, a: { ...source.players.a, note: undefined } }, currentWeek: 2 };
    const stringify = vi.spyOn(JSON, "stringify");
    let commit;
    try {
      commit = compactWeeklyWorkerCommit(source, { patch: { gameState: next }, tutorialCommands: [] }, 1);
      expect(stringify).not.toHaveBeenCalled();
    } finally {
      stringify.mockRestore();
    }
    expect(commit.metrics.responseBytes).toBe(0);
    expect(commit.metrics.payloadHotspots).toBeUndefined();
    const restored = materializeWeeklyWorkerCommit(source, structuredClone(commit)).patch.gameState!;
    expect(Object.keys(restored.players)).toEqual(["b", "a"]);
    expect(Object.hasOwn(restored.players.a, "note")).toBe(true);
    expect(restored).toStrictEqual(next);
  });
  it("returns only changed top-level branches and materializes the exact next state", () => {
    const stablePlayers = { player: { id: "player" } };
    const stableHistory = [{ season: 1 }];
    const source = {
      seed: "delta",
      currentSeason: 1,
      currentWeek: 8,
      players: stablePlayers,
      performanceHistory: stableHistory,
      obsoleteTransientField: true,
    } as unknown as GameState;
    const next = {
      ...source,
      currentWeek: 9,
      inbox: [{ id: "message" }],
    } as unknown as GameState;
    delete (next as unknown as Record<string, unknown>).obsoleteTransientField;

    const compact = compactWeeklyWorkerCommit(source, {
      patch: {
        gameState: next,
        currentScreen: "calendar",
      },
      tutorialCommands: [],
    }, 7, true);
    const materialized = materializeWeeklyWorkerCommit(source, compact);

    expect(compact.gameState).toEqual({
      kind: "delta",
      changedFields: {
        currentWeek: 9,
        inbox: next.inbox,
      },
      recordDeltas: {},
      arrayDeltas: {},
      removedFields: ["obsoleteTransientField"],
    });
    expect(compact.metrics).toMatchObject({
      computeMs: 7,
      changedFieldCount: 3,
      changedEntryCount: 3,
      totalFieldCount: 6,
    });
    expect(materialized.patch).toEqual({
      currentScreen: "calendar",
      gameState: next,
    });
    expect(materialized.patch.gameState?.players).toBe(stablePlayers);
    expect(materialized.patch.gameState?.performanceHistory).toBe(stableHistory);
    expect(compact.metrics.responseBytes).toBeGreaterThan(0);
  });

  it("compacts structurally cloned arrays to changed indexes", () => {
    const source = {
      seed: "array-delta",
      currentSeason: 2,
      currentWeek: 4,
      performanceHistory: Array.from({ length: 20 }, (_, index) => ({
        season: index + 1,
        rating: 70 + index,
        narrative: `Preserved historical season ${index + 1}`,
      })),
    } as unknown as GameState;
    const next = structuredClone(source);
    next.currentWeek = 5;
    (next.performanceHistory[1] as unknown as { rating: number }).rating = 76;
    next.performanceHistory.push({
      season: 21,
      rating: 91,
      narrative: "New season",
    } as never);

    const compact = compactWeeklyWorkerCommit(source, {
      patch: { gameState: next },
      tutorialCommands: [],
    }, 2);
    const materialized = materializeWeeklyWorkerCommit(source, compact);

    expect(compact.gameState).toMatchObject({
      kind: "delta",
      arrayDeltas: {
        performanceHistory: {
          nextLength: 21,
          changedEntries: {
            1: {
              kind: "replace",
              value: {
                season: 2,
                rating: 76,
                narrative: "Preserved historical season 2",
              },
            },
            20: {
              kind: "replace",
              value: { season: 21, rating: 91, narrative: "New season" },
            },
          },
        },
      },
    });
    expect(materialized.patch.gameState).toEqual(next);
    expect(materialized.patch.gameState?.performanceHistory[0])
      .toBe(source.performanceHistory[0]);
  });

  it("omits large structurally cloned branches when their values are unchanged", () => {
    const source = {
      seed: "large-equal-delta",
      currentSeason: 4,
      currentWeek: 12,
      players: Object.fromEntries(
        Array.from({ length: 250 }, (_, index) => [
          `player-${index}`,
          {
            id: `player-${index}`,
            attributes: { pace: 8 + (index % 11), vision: 7 + (index % 12) },
            history: Array.from({ length: 4 }, (__, season) => ({ season, clubId: `club-${index % 20}` })),
          },
        ]),
      ),
      playerMovementHistory: Array.from({ length: 500 }, (_, index) => ({
        id: `movement-${index}`,
        playerId: `player-${index % 250}`,
        season: 1 + (index % 4),
      })),
    } as unknown as GameState;
    const structurallyEqual = structuredClone(source);

    const compact = compactWeeklyWorkerCommit(source, {
      patch: { gameState: structurallyEqual },
      tutorialCommands: [],
    }, 1);
    const materialized = materializeWeeklyWorkerCommit(source, compact);

    expect(compact.gameState).toEqual({
      kind: "delta",
      changedFields: {},
      recordDeltas: {},
      arrayDeltas: {},
      removedFields: [],
    });
    expect(compact.metrics).toMatchObject({
      changedFieldCount: 0,
      changedEntryCount: 0,
    });
    expect(materialized.patch.gameState?.players).toBe(source.players);
    expect(materialized.patch.gameState?.playerMovementHistory)
      .toBe(source.playerMovementHistory);
  });

  it("sends changed player fields instead of retransmitting every full player", () => {
    const players = Object.fromEntries(
      Array.from({ length: 1_200 }, (_, index) => {
        const player = {
          id: `player-${index}`,
          firstName: "Payload",
          lastName: `Player ${index}`,
          form: 0,
          attributes: Object.fromEntries(
            Array.from({ length: 30 }, (__, attribute) => [
              `attribute-${attribute}`,
              5 + ((index + attribute) % 15),
            ]),
          ),
          recentMatchRatings: Array.from({ length: 6 }, (__, rating) => ({
            fixtureId: `fixture-${rating}`,
            week: rating + 1,
            season: 1,
            rating: 6 + rating / 10,
          })),
          developmentHistory: Array.from({ length: 8 }, (__, season) => ({
            season: season + 1,
            clubId: `club-${index % 40}`,
            environment: "stable",
          })),
        };
        return [player.id, player];
      }),
    );
    const nextPlayers = Object.fromEntries(
      Object.entries(players).map(([id, player], index) => [
        id,
        {
          ...player,
          form: (index % 7) / 10,
          recentMatchRatings: [
            ...player.recentMatchRatings.slice(1),
            {
              fixtureId: `new-fixture-${index}`,
              week: 7,
              season: 1,
              rating: 7.1,
            },
          ],
        },
      ]),
    );
    const source = {
      seed: "player-field-delta",
      currentSeason: 1,
      currentWeek: 7,
      players,
    } as unknown as GameState;
    const next = {
      ...source,
      currentWeek: 8,
      players: nextPlayers,
    } as unknown as GameState;

    const compact = compactWeeklyWorkerCommit(source, {
      patch: { gameState: next },
      tutorialCommands: [],
    }, 20, true);
    const materialized = materializeWeeklyWorkerCommit(source, compact);

    expect(compact.gameState.kind).toBe("delta");
    if (compact.gameState.kind !== "delta") return;
    const playerDelta = compact.gameState.recordDeltas.players;
    expect(playerDelta).toBeDefined();
    expect(playerDelta?.changedEntries["player-1"]).toMatchObject({
      kind: "record",
      delta: {
        changedEntries: {
          form: { kind: "replace", value: 0.1 },
          recentMatchRatings: {
            kind: "array-window",
            dropFirst: 1,
            append: [{ fixtureId: "new-fixture-1" }],
          },
        },
      },
    });
    const fullPlayerPayloadBytes = new TextEncoder()
      .encode(JSON.stringify(nextPlayers)).byteLength;
    expect(compact.metrics.responseBytes).toBeLessThan(fullPlayerPayloadBytes * 0.3);
    expect(materialized.patch.gameState).toEqual(next);
  });

  it("preserves record deltas when multiple branches reuse the same large payload", () => {
    const sharedProspects = Object.fromEntries(
      Array.from({ length: 180 }, (_, index) => [
        `prospect-${index}`,
        {
          id: `prospect-${index}`,
          confidence: 50 + (index % 10),
          tags: [`role-${index % 4}`, `country-${index % 7}`],
          history: Array.from({ length: 5 }, (__, week) => ({
            week: week + 1,
            note: `Report ${index}-${week}`,
          })),
        },
      ]),
    );
    const source = {
      seed: "aliased-record-delta",
      currentSeason: 3,
      currentWeek: 18,
      scoutProspects: sharedProspects,
      rivalProspects: sharedProspects,
    } as unknown as GameState;
    const nextProspects = structuredClone(sharedProspects);
    (nextProspects["prospect-12"] as { confidence: number }).confidence = 71;
    const next = {
      ...source,
      currentWeek: 19,
      scoutProspects: nextProspects,
      rivalProspects: nextProspects,
    } as unknown as GameState;

    const compact = compactWeeklyWorkerCommit(source, {
      patch: { gameState: next },
      tutorialCommands: [],
    }, 5);
    const materialized = materializeWeeklyWorkerCommit(source, compact);

    expect(compact.gameState).toEqual({
      kind: "delta",
      changedFields: { currentWeek: 19 },
      recordDeltas: {
        scoutProspects: {
          changedEntries: {
            "prospect-12": {
              kind: "record",
              delta: {
                changedEntries: {
                  confidence: { kind: "replace", value: 71 },
                },
                removedEntries: [],
              },
            },
          },
          removedEntries: [],
        },
        rivalProspects: {
          changedEntries: {
            "prospect-12": {
              kind: "record",
              delta: {
                changedEntries: {
                  confidence: { kind: "replace", value: 71 },
                },
                removedEntries: [],
              },
            },
          },
          removedEntries: [],
        },
      },
      arrayDeltas: {},
      removedFields: [],
    });
    expect(materialized.patch.gameState).toEqual(next);
  });
});
