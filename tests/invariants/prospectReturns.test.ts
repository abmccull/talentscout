import { readFileSync } from "node:fs";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { describe, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { acknowledgeProspectReturn, positionWhenPassing, recordReturningProspectCall, returningProspect, snapshotProspectPass } from "@/engine/reports/prospectReturns";

function career(): GameState {
  return {
    currentSeason: 2, currentWeek: 3, scout: { id: "owner" }, watchlist: [], watchlistTags: {},
    reports: { original: { id: "original", playerId: "winger", scoutId: "owner", submittedWeek: 21,
      submittedSeason: 1, recommendedAction: "pass", summary: "Could not beat the full-back on the outside." } },
    players: { winger: { id: "winger", firstName: "Lee", lastName: "Field", clubId: "town", position: "RW" } },
    clubs: { town: { id: "town", leagueId: "local", name: "Town FC" } }, leagues: { local: { coverageTier: "full" } },
    playerMovementHistory: [{ id: "registration", type: "youthSigning", playerId: "winger", season: 2, week: 2, toClubId: "town" }],
    unsignedYouth: {}, fixtures: {}, observations: {}, reflectionJournal: {}, inbox: [],
  } as unknown as GameState;
}

describe("returning prospects", () => {
  it("brings a real signing back to the scout's own original pass, then remembers their decision after reload", () => {
    const state = career();
    expect(returningProspect(state)).toMatchObject({ playerId: "winger", signal: { id: "registration", week: 2 },
      pass: { id: "original", at: { season: 1, week: 21 }, note: "Could not beat the full-back on the outside." } });
    state.reports.original.decisionReceipt = {
      action: "pass", summary: state.reports.original.summary,
    } as NonNullable<typeof state.reports.original.decisionReceipt>;
    state.reports.original.recommendedAction = "inviteForTrial";
    expect(returningProspect(state)?.pass.id).toBe("original");
    expect(acknowledgeProspectReturn(state, "winger", "wrong", "stand")).toBe(state);
    const next = acknowledgeProspectReturn(state, "winger", "registration", "stand");
    expect(returningProspect(JSON.parse(JSON.stringify(next)))).toBeUndefined();
    expect(next.reports.original).toBe(state.reports.original);
    const released = { ...next, currentWeek: 6, players: { winger: { ...next.players.winger, clubId: "" } },
      playerMovementHistory: [...next.playerMovementHistory, { id: "released", type: "release" as const, season: 2, week: 5, playerId: "winger", fromClubId: "town" }] };
    expect(returningProspect(released)?.signal.id).toBe("released");
  });

  it("round-trips the optional book through the normal save reader and accepts existing careers", () => {
    const legacy = JSON.parse(readFileSync(new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8")).state;
    expect(migrateSaveState(legacy).prospectPassBook).toBeUndefined();
    const state = acknowledgeProspectReturn(career(), "winger", "registration", "stand");
    const book = state.prospectPassBook;
    expect(migrateSaveState({ ...legacy, prospectPassBook: book }).prospectPassBook).toEqual(book);
    expect(() => migrateSaveState({ ...legacy, prospectPassBook: { winger: { handled: { week: 1, season: 2 } } } })).toThrow("invalid prospect pass book");
  });

  it("ignores stale, future, unknown, already reconsidered and inaccessible cases", () => {
    const state = career();
    const report = state.reports.original;
    const cases: Partial<GameState>[] = [
      { currentWeek: 9 }, { currentSeason: 1, currentWeek: 24 }, { retiredPlayerIds: ["winger"] }, { reports: {} },
      { reports: { original: { ...report, scoutId: "anotherScout" } } },
      { reports: { original: report, yes: { ...report, id: "yes", submittedSeason: 2, submittedWeek: 3, recommendedAction: "monitor" as const } } },
      { leagues: { local: { ...state.leagues.local, coverageTier: "contactOnly" as const } } },
      { players: { winger: { ...state.players.winger, clubId: "other" } } },
    ];
    for (const overrides of cases) expect(returningProspect({ ...state, ...overrides })).toBeUndefined();
  });

  it("dates a quick pass and freezes the original private note even if the scout later edits it", () => {
    const state = career();
    state.reports = {};
    state.watchlistTags = { winger: "passedForNow" };
    state.watchlistNotes = { winger: "Too isolated on the right." };
    state.currentSeason = 1;
    state.currentWeek = 21;
    const previous = snapshotProspectPass(state, "winger");
    const next = { ...previous, currentSeason: 2, currentWeek: 3, watchlistNotes: { winger: "Unrelated later note." } };
    expect(returningProspect(next)?.pass).toMatchObject({ note: "Too isolated on the right.", at: { season: 1, week: 21 } });
    expect(returningProspect({ ...next, prospectPassBook: undefined })).toBeUndefined();
    const noNote = snapshotProspectPass({ ...state, watchlistNotes: {} }, "winger");
    expect(returningProspect({ ...noNote, currentSeason: 2, currentWeek: 3 })?.pass.note).toContain("passed for now");
  });

  it("distinguishes the position on a new team sheet from the one the scout saw", () => {
    const state = career();
    state.playerMovementHistory = [];
    state.reports.original.evidenceObservationIds = ["old-watch"];
    state.observations = { "old-watch": { id: "old-watch", playerId: "winger", scoutId: "owner", matchId: "old", week: 21, season: 1 } } as unknown as GameState["observations"];
    state.players.winger.recentMatchRatings = [{ fixtureId: "new", week: 2, season: 2, rating: 6.6 }];
    state.fixtures = { new: { id: "new", played: true, homeClubId: "town" } } as unknown as GameState["fixtures"];
    state.matchRatings = {
      old: { winger: { fixturePosition: "RW", minutesPlayed: 69 } },
      new: { winger: { fixtureSide: "home", fixturePosition: "RB", minutesPlayed: 81, started: true } },
    } as unknown as GameState["matchRatings"];
    expect(returningProspect(state)?.signal).toMatchObject({ id: "new", description: "Town FC started him at RB. Your earlier record had him at RW." });
    const date = { season: 2, week: 2 };
    expect(recordReturningProspectCall(state, date)).toBe(state);
    state.contacts = { coach: { id: "coach", name: "A. Ross", organization: "Town FC", relationship: 40, type: "clubStaff" } } as unknown as GameState["contacts"];
    const called = recordReturningProspectCall(state, date);
    expect(called.inbox.at(-1)?.title).toBe("A. Ross called about Lee Field");
    expect(recordReturningProspectCall({ ...called, inbox: [] }, date).inbox).toEqual([]);
    state.matchRatings.old.winger.fixturePosition = "RB";
    expect(returningProspect(state)).toBeUndefined();
    state.matchRatings.old.winger.fixturePosition = "RW";
    state.matchRatings.new.winger.started = false;
    expect(returningProspect(state)).toBeUndefined();
  });

  it("requires delivered news for a still-unsigned player and never exposes a rival's hidden pursuit", () => {
    const state = career();
    state.unsignedYouth = { academyId: { id: "academyId", player: state.players.winger, placed: false, retired: false } } as unknown as GameState["unsignedYouth"];
    state.players = {};
    state.playerMovementHistory = [];
    expect(snapshotProspectPass(state, "winger").prospectPassBook?.winger.passed?.position).toBe("RW");
    expect(positionWhenPassing(state, state.unsignedYouth.academyId.player, state.reports.original)).toBe("RW");
    state.rivalActivities = [{ playerId: "winger", type: "targetAcquired", rivalId: "r", week: 2, season: 2 }];
    expect(returningProspect(state)).toBeUndefined();
    state.inbox.push({ id: "rival-youth-pressure-r-academyId-contested-s2w2", type: "warning", title: "Prospect now contested",
      body: "A rival is watching Lee.", relatedId: "winger", relatedEntityType: "player", week: 2, season: 2, read: false, actionRequired: false });
    expect(returningProspect(state)?.signal.description).toBe("A rival is watching Lee.");
    state.unsignedYouth.academyId.placed = true;
    expect(returningProspect(state)).toBeUndefined();
  });
});
