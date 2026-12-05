import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import type { GameState, Observation, Player, UnsignedYouth } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { getLifecycleWorld, resolvePlayerMovements } from "@/engine/world/playerLifecycle";
import { createRNG } from "@/engine/rng";
import { collectKnownScoutedPlayers, compareRecentProspectSources, latestFieldVisit } from "@/components/game/queries/playerDatabaseQuery";
import { deleteSave, loadGame, migrateSaveState, saveGame } from "@/lib/db";
import { createNavigationActions } from "@/stores/actions/navigationActions";
import { createReportActions } from "@/stores/actions/reportActions";
import type { GameStoreState, SetState } from "@/stores/actions/types";
import { useGameStore } from "@/stores/gameStore";
import { projectWatchlistAlerts } from "@/stores/actions/watchlistAlerts";
import golden from "../fixtures/saves/v5-save-record.json";
import { privateRatingSources, recordPrivateRating } from "@/lib/privateProspectRatings";
import { availableReportEvidence, reportEvidenceLabel } from "@/engine/reports/bookedFieldEvidence";
import { buildInitialAssessment, getEvidenceClaimOptions, getEvidenceNextTestOptions, getEvidenceUnknownOptions } from "@/engine/scout/evidenceModel";
import type { PrivateRatingInput } from "@/types/privateProspectRating";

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
  it("distinguishes same-week rating sources using retained visible readings and keeps the original cited source", () => {
    const state: GameState = world();
    const first = state.observations.obs;
    const raw = first.attributeReadings[0];
    state.observations = Object.fromEntries([
      { ...first, id: "interview-a", context: "followUpSession" as const },
      { ...first, id: "interview-b", context: "followUpSession" as const, attributeReadings: [
        { ...raw, attribute: "professionalism" as const, rangeLow: 19, rangeHigh: 20 },
        { ...raw, attribute: "firstTouch" as const },
      ] },
      { ...first, id: "school-z", context: "schoolMatch" as const },
      { ...first, id: "school-a", context: "schoolMatch" as const },
    ].map(obs => [obs.id, obs]));
    const options = privateRatingSources(state, "known");
    expect(new Set(options.map(s => s.label)).size).toBe(4);
    const labelById = Object.fromEntries(options.map(s => [s.id, s.label]));
    expect(labelById["interview-a"]).toContain("passing: 8–12");
    expect(labelById["interview-b"]).toContain("first touch: 8–12");
    expect(labelById["school-a"]).toMatch(/school match.*entry 1/);
    expect(labelById["school-z"]).toMatch(/school match.*entry 2/);
    expect(JSON.stringify(options)).not.toMatch(/professionalism|19–20/);
    const reordered = { ...state, observations: Object.fromEntries(Object.entries(state.observations).reverse()) };
    expect(Object.fromEntries(privateRatingSources(reordered, "venue-known").map(s => [s.id, s.label]))).toEqual(labelById);
    const draft: PrivateRatingInput = { decision: "hold", sourceKey: "observation:school-z",
      reason: "Review at a later match.", confidence: "low" };
    const saved = recordPrivateRating(state, "known", draft)!;
    const snapshot = saved.privateProspectRatings!.known[0];
    expect(snapshot.source).toEqual({ kind: "observation", id: "school-z", label: labelById["school-z"] });
    const oldLabel = "Scouting observation · school match · S1 W3";
    const legacy = { ...saved, privateProspectRatings: { known: [{ ...snapshot, source: { ...snapshot.source, label: oldLabel } }] } };
    expect(recordPrivateRating(legacy, "known", draft)).toBe(legacy);
    expect(legacy.privateProspectRatings.known[0].source.label).toBe(oldLabel);
  });

  it("opens the latest team sheet on the desk and sorts sourced ledger rows by calendar date across aliases", () => {
    const state: GameState = world();
    const friday = { id: "visit-fri", activityInstanceId: "fri", activityType: "schoolMatch" as const,
      groundName: "Friday Academy", season: 2, week: 1, day: 4, playerIds: ["hidden"] };
    const monday = { ...friday, id: "visit-mon", activityInstanceId: "mon", groundName: "Monday Common",
      day: 0, playerIds: ["hidden", "known"] };
    state.fieldVisitRosters = { fri: friday, mon: monday };
    state.observations.obs = { ...state.observations.obs, season: 2, week: 1, activityInstanceId: "mon" };
    state.contactIntel.signed = [{ attribute: "consistency", hint: "Shows up every week.", reliability: .5,
      playerId: "signed", recordedSeason: 1, recordedWeek: 45, sourceName: "Academy coach" }];
    const sheet = latestFieldVisit(state);
    expect(sheet).toBe(friday);
    const rows = collectKnownScoutedPlayers(state).sort(compareRecentProspectSources);
    expect(rows.slice(0, 3).map(player => player.id)).toEqual(["hidden", "known", "signed"]);
    expect(rows[0]).toMatchObject({ lastSource: { label: "Friday Academy team sheet", day: 4 }, observationCount: 0, lastSeen: null });
    expect(rows[1].lastSource).toMatchObject({ label: "Scouting observation", day: 0 });
    expect(rows[2].lastSource).toEqual({ label: "Academy coach", season: 1, week: 45 });
    state.fieldVisitRosters = { mon: monday, fri: friday };
    expect(collectKnownScoutedPlayers(state).sort(compareRecentProspectSources)).toEqual(rows);
  });

  it("keeps the scout's sourced ratings private, chronological and idempotent across save and reload", async () => {
    const state: GameState = world();
    const draft: PrivateRatingInput = { decision: "rate", current: 2, potential: 3.5, role: "boxToBox",
      confidence: "medium", sourceKey: "observation:obs", reason: "I rate his passing higher than the first look suggested." };
    expect(privateRatingSources(state, "known").map(s => s.key)).toContain(draft.sourceKey);
    const first = recordPrivateRating(state, "venue-known", draft)!;
    expect(recordPrivateRating(first, "known", draft)).toBe(first);
    expect(recordPrivateRating(state, "signed", draft)).toBeNull();
    expect(recordPrivateRating(state, "unknown", draft)).toBeNull();
    expect(recordPrivateRating(state, "known", { ...draft, current: 7 })).toBeNull();
    const revised = recordPrivateRating({ ...first, currentWeek: first.currentWeek + 1 }, "known",
      { ...draft, current: 2.5, reason: "Revised after considering the earlier source." })!;
    await saveGame(5, "private ratings", revised);
    try {
      const restored = await loadGame(5);
      expect(restored?.privateProspectRatings?.known).toEqual(revised.privateProspectRatings?.known);
      expect(restored?.privateProspectRatings?.known?.map(r => [r.revision, r.current])).toEqual([[1, 2], [2, 2.5]]);
      expect(revised.reports).toBe(state.reports);
      expect(revised.observations).toBe(state.observations);
      expect(revised.finances).toBe(state.finances);
    } finally { await deleteSave(5); }
    expect(() => migrateSaveState({ ...revised, privateProspectRatings: { known: [{ decision: "rate" }] } })).toThrow(/private prospect/);
  });

  it("permits an honestly ungraded team-sheet lead without creating report evidence", () => {
    const state: GameState = world();
    const roster = { id: "visit", activityInstanceId: "event", activityType: "schoolMatch" as const,
      groundName: "Common Ground", week: 1, season: 1, day: 3, playerIds: ["hidden"] };
    state.fieldVisitRosters = { visit: roster };
    const input: PrivateRatingInput = { decision: "hold", sourceKey: "teamSheet:visit", reason: "I only have his name.", confidence: "low" };
    expect(privateRatingSources(state, "hidden")).toEqual([expect.objectContaining({ key: input.sourceKey, canRate: false })]);
    expect(recordPrivateRating(state, "hidden", { ...input, decision: "rate", current: 1, potential: 3, role: "boxToBox" })).toBeNull();
    const saved = recordPrivateRating(state, "hidden", input)!;
    expect(saved.privateProspectRatings?.hidden?.[0]).toMatchObject({ decision: "hold", source: { kind: "teamSheet", id: "visit" } });
    expect(availableReportEvidence(saved, "hidden")).toEqual([]);
    expect(saved.unsignedYouth["venue-hidden"].discoveredBy).toEqual([]);
  });

  it("allows booked masked fieldwork to support a draft without a fabricated film, hidden attribute or duplicate witness", () => {
    const state: GameState = world();
    state.observations.obs = { ...state.observations.obs, activityInstanceId: "school-day", context: "schoolMatch" };
    const card = availableReportEvidence(state, "known")[0];
    expect(card).toMatchObject({ id: "field-reading:obs", sourceType: "bookedFieldwork", attributesHinted: ["passing"] });
    expect(reportEvidenceLabel(card)).toContain("Field assessment");
    expect(card.detail).toContain("8–12");
    expect(card.eyeTestMark).toBeUndefined();
    const unknown = getEvidenceUnknownOptions(card)[0];
    const result = buildInitialAssessment({ evidenceCardId: card.id, confidence: "tentative",
      claimOptionId: getEvidenceClaimOptions(card)[0].id, unknownOptionId: unknown.id,
      nextTestId: getEvidenceNextTestOptions(unknown)[0].id, recommendation: "monitor" }, [card], "Casey");
    expect(result.valid).toBe(true);
    expect(result.assessment?.generatedSummary).toContain("field estimate");
    expect(result.assessment?.generatedSummary).not.toMatch(/at 0 minutes|produced the passage/i);
    state.unsignedYouth["venue-known"].player.attributes.passing = 20;
    expect(availableReportEvidence(state, "venue-known")).toEqual([card]);
    state.observations.obs.sourceSessionId = "live";
    expect(availableReportEvidence(state, "known")).toEqual([]);
  });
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
