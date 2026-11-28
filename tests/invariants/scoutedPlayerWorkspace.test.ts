import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import type { GameState, Observation, Player, UnsignedYouth } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { getLifecycleWorld, resolvePlayerMovements } from "@/engine/world/playerLifecycle";
import { createRNG } from "@/engine/rng";
import { collectKnownScoutedPlayers } from "@/components/game/queries/playerDatabaseQuery";
import { deleteSave, loadGame, migrateSaveState, saveGame } from "@/lib/db";
import { createNavigationActions } from "@/stores/actions/navigationActions";
import { createReportActions } from "@/stores/actions/reportActions";
import type { GameStoreState, SetState } from "@/stores/actions/types";
import { useGameStore } from "@/stores/gameStore";
import { projectWatchlistAlerts } from "@/stores/actions/watchlistAlerts";
import golden from "../fixtures/saves/v5-save-record.json";

vi.mock("@/stores/actions/persistGameplayAutosave", () => ({
  queueGameplayAutosave: vi.fn(), snapshotPersistedGameState: (state: GameState) => state,
}));

function person(id: string, clubId = ""): Player {
  return { ...generatePlayer(createRNG(id), {
    position: "CM", ageRange: [17, 17], abilityRange: [50, 50], nationality: "English", clubId,
  }), id };
}

function youth(player: Player, discoveredBy: string[] = []): UnsignedYouth {
  return { id: `venue-${player.id}`, player, discoveredBy, visibility: 0, buzzLevel: 0,
    regionId: "north", country: "england", venueAppearances: [], generatedSeason: 1, placed: false, retired: false };
}

function world() {
  const state = migrateSaveState(golden.state);
  const known = youth(person("known"), [state.scout.id]);
  const placed = { ...youth(person("placed")), placed: true, placedClubId: "club" };
  const hidden = youth(person("hidden"));
  const signed = person("signed", "club");
  const retired = person("retired");
  const obs: Observation = { id: "obs", scoutId: state.scout.id, playerId: known.id, context: "liveMatch",
    season: 1, week: 3, attributeReadings: [{ attribute: "passing", perceivedValue: 10, confidence: 0.6,
      observationCount: 2, rangeLow: 8, rangeHigh: 12 }], flaggedMoments: [], notes: ["Weighted the return pass."],
    inferredRoleFit: [{ role: "anchorMan", suitability: 0.6 }] };
  return { ...state, scout: { ...state.scout, homeCountry: "england" }, openingCase: undefined,
    unsignedYouth: { [known.id]: known, [placed.id]: placed, [hidden.id]: hidden },
    players: { signed, unknown: person("unknown") }, retiredPlayers: { retired }, observations: { obs },
    reports: {}, reflectionJournal: {}, scoutingCases: {}, contactIntel: {}, discoveryRecords: [], alumniRecords: [],
    watchlist: [known.id, known.player.id, placed.id, signed.id, retired.id], inbox: [],
  } satisfies GameState;
}

describe("scouted player workspace", () => {
  it("loads v5 careers without a shortlist board and rejects malformed imported board entries", () => {
    expect(migrateSaveState(golden.state).shadowSquad).toBeUndefined();
    for (const invalid of [{ shadowSquad: { CM: { cover: 8 } } }, { watchlistTags: { player: "unknown" } },
      { watchlistNotes: { player: { nested: "content" } } }]) {
      expect(() => migrateSaveState({ ...golden.state, ...invalid })).toThrow(/invalid watchlist|invalid shadow squad/);
    }
  });

  it("unifies all four career statuses and exposes only evidence the scout has collected", () => {
    const state = world();
    const rows = collectKnownScoutedPlayers(state);
    expect(Object.fromEntries(rows.map((row) => [row.id, row.status]))).toEqual({
      known: "Unsigned", placed: "Placed", retired: "Retired", signed: "Signed",
    });
    const candidate = rows.find((row) => row.id === "known")!;
    expect(candidate).toMatchObject({ observationCount: 1, reportCount: 0, perceived: null,
      latestNote: "Weighted the return pass.", lastSeen: { season: 1, week: 3 }, watched: true,
      roles: [{ role: "anchorMan", suitability: 0.6 }], readings: [{ attribute: "passing", rangeLow: 8, rangeHigh: 12 }] });
    const latent = state.unsignedYouth["venue-known"].player;
    latent.potentialAbility = 199;
    latent.attributes.passing = 20;
    latent.naturalRole = "sweeper";
    expect(collectKnownScoutedPlayers(state)).toEqual(rows);
  });

  it("counts a shared reflection's cards only for their subject", () => {
    const state: GameState = world();
    state.reflectionJournal = { entry: {
      id: "entry", sessionId: "session", activityType: "schoolMatch", season: 1, week: 4, createdAt: 1,
      playerIds: ["venue-known", "signed"], notes: ["Private inference about one of the two."], hypotheses: [],
      evidenceCards: [
        { id: "card-a", playerId: "venue-known" }, { id: "card-b", playerId: "signed" },
      ] as NonNullable<GameState["reflectionJournal"]>[string]["evidenceCards"],
    } };
    const rows = collectKnownScoutedPlayers(state);
    expect(rows.find((p) => p.id === "known")).toMatchObject({
      evidenceCount: 1, latestNote: "Weighted the return pass.", lastSeen: { season: 1, week: 4 },
    });
    expect(rows.find((p) => p.id === "signed")).toMatchObject({ evidenceCount: 1, latestNote: null });
  });

  it("keeps a released senior in the archive as unsigned and drops the old club", () => {
    const state = world();
    const release = resolvePlayerMovements(getLifecycleWorld(state), [{ type: "release", playerId: "signed", fromClubId: "club" }], 8, 2);
    expect(release.applied).toHaveLength(1);
    expect(collectKnownScoutedPlayers({ ...state, ...release.state }).find((p) => p.id === "signed"))
      .toMatchObject({ status: "Unsigned", clubName: "" });
  });

  it("preserves the game state on network or report actions for a retiree or retired youth alias", () => {
    const state = world();
    state.unsignedYouth["venue-known"].retired = true;
    const retired = resolvePlayerMovements(getLifecycleWorld(state), [{ type: "retirement", playerId: "signed" }], 8, 2);
    expect(retired.state.retiredPlayers.signed.clubId).toBe("club");
    const gameState = { ...state, ...retired.state, contacts: { contact: { id: "contact", name: "Academy coach",
      relationship: 80, knownPlayerIds: ["signed", "known"] } as GameState["contacts"][string] } };
    const store = { ...useGameStore.getState(), gameState, selectedPlayerId: "signed" };
    const set = vi.fn<SetState>();
    const actions = createNavigationActions(() => store, set);
    const reports = createReportActions(() => store, set);
    for (const id of ["signed", "known", "venue-known"]) {
      expect(actions.tapNetworkForPlayer(id)).toBeNull();
      reports.startReport(id);
      store.selectedPlayerId = id;
      reports.submitReport("recommend", "archived", [], []);
    }
    expect(set).not.toHaveBeenCalled();
    expect(collectKnownScoutedPlayers(gameState).filter((row) => row.status === "Retired").map((row) => row.id))
      .toEqual(expect.arrayContaining(["known", "signed"]));
  });

  it("persists tags and notes in v5 and limits pre-report comparison to three known players", async () => {
    let store: GameStoreState = { ...useGameStore.getState(), gameState: world(), comparisonPlayerIds: [], activeSession: null };
    const set: SetState = (change) => { store = { ...store, ...(typeof change === "function" ? change(store) : change) }; };
    const actions = createNavigationActions(() => store, set);
    actions.toggleComparisonPlayer("unknown");
    actions.toggleWatchlist("hidden");
    expect(store.comparisonPlayerIds).toEqual([]);
    expect(store.gameState!.watchlist).not.toContain("hidden");
    for (const id of ["venue-known", "placed", "signed", "retired"]) actions.toggleComparisonPlayer(id);
    expect(store.comparisonPlayerIds).toEqual(["known", "placed", "signed"]);
    actions.setWatchlistTag("venue-known", "readyToPitch");
    actions.setWatchlistNote("known", "  Watch the return match.  ");
    actions.setShadowSquadPlayer("CM", "cover", "signed");
    actions.setShadowSquadPlayer("CM", "firstChoice", "venue-known");
    actions.setShadowSquadPlayer("CM", "cover", "retired");
    actions.setShadowSquadPlayer("ST", "firstChoice", "known");
    expect(store.gameState!.shadowSquad).toEqual({ CM: { cover: "signed", firstChoice: "known" } });
    try {
      await saveGame(2, "Watchlist", store.gameState);
      const saved = await loadGame(2);
      expect(collectKnownScoutedPlayers(saved!).find((p) => p.id === "known")).toMatchObject({
        watched: true, tag: "readyToPitch", note: "Watch the return match.",
      });
      expect(saved).not.toHaveProperty("comparisonPlayerIds");
      expect(saved?.shadowSquad).toEqual(store.gameState!.shadowSquad);
      actions.setShadowSquadPlayer("CM", "cover", "known");
      expect(store.gameState!.shadowSquad).toEqual({ CM: { cover: "known" } });
      actions.toggleWatchlist("known");
      expect(store.gameState!.watchlist).not.toContain("venue-known");
      expect(store.gameState!.watchlist).not.toContain("known");
      expect(store.gameState!.shadowSquad).toEqual({});
      actions.clearPlayerComparison();
      expect(store.comparisonPlayerIds).toEqual([]);
    } finally { await deleteSave(2); }
  });

  it("alerts once per tracked player on a club move, new injury and strong-form transition", () => {
    const before: GameState = world();
    before.watchlist = ["venue-known", "known"];
    const previous = before.unsignedYouth["venue-known"].player;
    previous.form = 0;
    const after = structuredClone(before);
    after.currentSeason++;
    after.currentWeek = 1;
    after.clubs.club = { id: "club", name: "Brackengate" } as GameState["clubs"][string];
    after.players.known = { ...previous, clubId: "club", injured: true, injuryWeeksRemaining: 2, form: 2 };
    delete after.unsignedYouth["venue-known"];
    after.players.unknown.injured = true;
    const alerts = projectWatchlistAlerts(before, after);
    expect(alerts.map((alert) => alert.type)).toEqual(["transferUpdate", "health", "performance"]);
    for (const alert of alerts) expect(alert).toMatchObject({
      relatedId: "known", relatedEntityType: "player", season: after.currentSeason, week: 1,
    });
    after.inbox = alerts;
    expect(projectWatchlistAlerts(before, after)).toEqual([]);
    expect(projectWatchlistAlerts(after, { ...after, currentWeek: 2 })).toEqual([]);
  });
});
