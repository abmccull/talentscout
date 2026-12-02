import { describe, expect, it } from "vitest";
import type { AlumniRecord, Fixture, GameState, PlacementFeeRecord, PlayerMatchRating } from "@/engine/core/types";
import { selectPlayerPortfolio } from "@/engine/youth/playerPortfolio";
import { compactLongCareerHistory } from "@/engine/world/saveRetention";
import { knownScoutingIds } from "@/lib/playerResolution";
import { createEmptyWorldHistory, type WorldSeasonHistory } from "@/engine/world/worldHistory";
import { simulateAbstractCompetitionWeek } from "@/engine/world/abstractCompetition";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";

const home = "abstract-a", away = "abstract-b", playerId = home + "-10";
function alumnus(id = playerId): AlumniRecord {
  return { id: "alumni-" + id, playerId: id, placedClubId: home, currentClubId: home, placedWeek: 6,
    placedSeason: 2, currentStatus: "academy", milestones: [], careerSnapshots: [], careerUpdates: [],
    seasonStats: [], becameContact: false };
}
function fee(id: string, clubId = home): PlacementFeeRecord {
  return { id: "fee-" + id + clubId, playerId: id, clubId, week: 6, season: 2, transferFee: 50000,
    earnedFee: 500, hasSellOnClause: false, sellOnPercentage: 0 };
}
function stateWith(overrides?: Partial<GameState>) {
  return minimalGameState({ ...buildAbstractCompetitionHarness(), currentSeason: 3, currentWeek: 8,
    fixtures: {}, matchRatings: {}, alumniRecords: [alumnus()], unsignedYouth: {}, ...overrides });
}
function fixture(id: string, week: number, homeClubId = home, awayClubId = away): Fixture {
  return { id, season: 3, week, homeClubId, awayClubId, played: true, leagueId: "league-abstract",
    homeGoals: 0, awayGoals: 0 };
}
function row(f: Fixture, id: string, side: "home" | "away", minutes = 90): PlayerMatchRating {
  return { fixtureId: f.id, playerId: id, fixtureSide: side, started: minutes === 90,
    minutesPlayed: minutes, stats: {}, rating: 7, source: "simulated", eventCount: 0 };
}
function placements(records: PlacementFeeRecord[]) {
  return { placementFeeRecords: records, transactions: [] } as unknown as NonNullable<GameState["finances"]>;
}

describe("placed player portfolio", () => {
  it("keeps an unpaid senior signing visible and preserves their identity across retirement and save compaction", () => {
    const base = stateWith({ alumniRecords: [], finances: placements([]) });
    const signed = { season: 2, week: 6 };
    base.finances!.agencyPlacementAgreements = [{
      id: "signed", quoteId: "quote", sourceId: "introduction", playerId, clubId: home, pathway: "firstTeam",
      choice: "guaranteed", label: "Guaranteed fee", quoted: signed, signed, movementId: "transfer",
      clauses: [{ id: "registration", kind: "registration", amount: 6_000, windowSeasons: 1, progress: 1,
        status: "earned", earnedAmount: 6_000, paidAmount: 0, evidenceIds: ["transfer"] }],
    }];
    expect(selectPlayerPortfolio(base)).toMatchObject([{ playerId, hasFeeRecord: false, currentClubId: home }]);
    const retired = compactLongCareerHistory({ ...base, currentSeason: 12, currentWeek: 4, players: {},
      retiredPlayers: { [playerId]: base.players[playerId] }, retiredPlayerIds: [playerId] });
    const reloaded = JSON.parse(JSON.stringify(retired)) as GameState;
    expect(knownScoutingIds(reloaded).has(playerId)).toBe(true);
    expect(selectPlayerPortfolio(reloaded)).toMatchObject([{ playerId, name: "Test " + playerId, status: "retired" }]);
  });

  it("includes senior placements, deduplicates a youth fee/alumni and repeated placements, preserves each destination", () => {
    const senior = away + "-1";
    const state = stateWith({ finances: placements([fee(playerId), fee(playerId, away), fee(senior, away)]) });
    const rows = selectPlayerPortfolio(state);
    expect(rows.map(p => p.playerId).sort()).toEqual([playerId, senior].sort());
    expect(rows.find(p => p.playerId === playerId)).toMatchObject({ name: "Test " + playerId,
      placementClubIds: [home, away], hasAlumniRecord: true, hasFeeRecord: true });
    expect(rows.find(p => p.playerId === senior)).toMatchObject({ hasAlumniRecord: false, hasFeeRecord: true,
      status: "firstTeam", currentClubName: state.clubs[away].name });
  });

  it("reads the official scorer and minutes from a normal abstract competition regardless of attending", () => {
    const state = stateWith();
    const result = simulateAbstractCompetitionWeek({ ...state, worldSeed: "portfolio", season: 3, week: 1 });
    const match = result.fixturesPlayed.find(f => f.homeClubId === home || f.awayClubId === home)!;
    const participant = Object.values(match.playerRatings).find(r => r.stats.goals)!;
    const bookedClub = participant.fixtureSide === "home" ? match.homeClubId : match.awayClubId;
    const rows = selectPlayerPortfolio({ ...state, alumniRecords: [], finances: placements([fee(participant.playerId, bookedClub)]),
      fixtures: { [match.id]: match }, matchRatings: result.matchRatingsByFixture });
    expect(rows[0].current).toEqual({ season: 3, coverage: "tracked", appearances: 1, starts: Number(participant.started),
      minutes: participant.minutesPlayed, goals: participant.stats.goals, assists: participant.stats.assists ?? 0 });
    expect(rows[0].recent[0]).toMatchObject({ fixtureId: match.id, minutes: participant.minutesPlayed });
  });

  it("separates a confirmed unused player, missing sheets and weeks without a played fixture", () => {
    const state = stateWith();
    const played = fixture("played", 3);
    const names = Array.from({length: 11}, (_, i) => "teammate-" + i);
    const sheet = Object.fromEntries(names.map(id => [id, row(played, id, "home")]));
    const p = selectPlayerPortfolio({ ...state, fixtures: { played }, matchRatings: { played: sheet } })[0];
    expect(p.current).toMatchObject({ coverage: "tracked", appearances: 0, starts: 0, minutes: 0, goals: 0 });
    expect(p.recent[0]).toMatchObject({ outcome: "unused", minutes: 0 });
    const shortSheet = { ...sheet, [names[0]]: { ...sheet[names[0]], minutesPlayed: 65 } };
    const incomplete = selectPlayerPortfolio({ ...state, fixtures: { played }, matchRatings: { played: shortSheet } })[0];
    expect(incomplete.recent[0].outcome).toBe("unknown");
    const restored = { ...shortSheet, [playerId]: row(played, playerId, "home", 25) };
    expect(selectPlayerPortfolio({ ...state, fixtures: { played }, matchRatings: { played: restored } })[0].recent[0])
      .toMatchObject({ outcome: "substitute", minutes: 25 });
    const missing = selectPlayerPortfolio({ ...state, fixtures: { played } })[0];
    expect(missing.current).toMatchObject({ coverage: "unavailable", appearances: null, minutes: null });
    expect(missing.recent[0]).toMatchObject({ outcome: "unknown", minutes: null });
    expect(selectPlayerPortfolio({ ...state, fixtures: { played: { ...played, played: false } } })[0].recent).toEqual([]);
  });

  it("uses known lower bounds with incomplete coverage and rejects invalid, future and opposing-side rows", () => {
    const matches = ["valid", "absent", "wrongSide", "wrongId", "old", "future"].map((id, i) => fixture(id, i + 1));
    const [valid, , wrongSide, wrongId, old, future] = matches;
    const state = stateWith({ currentWeek: 5, fixtures: Object.fromEntries(matches.map(f => [f.id, f])),
      matchRatings: { valid: { [playerId]: { ...row(valid, playerId, "home", 24), stats: { assists: 1 } } },
        wrongSide: { [playerId]: row(wrongSide, playerId, "away") }, wrongId: { [playerId]: row(wrongId, "other", "home") },
        old: { [playerId]: { ...row(old, playerId, "home"), minutesPlayed: undefined, started: undefined } },
        future: { [playerId]: row(future, playerId, "home") } } });
    const [p] = selectPlayerPortfolio(state);
    expect(p.current).toEqual({ season: 3, coverage: "partial", appearances: 1, starts: 0, minutes: 24, goals: 0, assists: 1 });
    expect(p.recent.map(r => r.outcome)).toEqual(["unknown", "unknown", "unknown", "unknown", "substitute"]);
  });

  it("retains an explicit legacy start with missing minutes, without assigning an unrecorded side", () => {
    const old: Fixture = { ...fixture("league-s3-w04-0012", 4), season: undefined };
    const unrelated: Fixture = { ...fixture("old-unspecified", 3), season: undefined };
    const [p] = selectPlayerPortfolio(stateWith({
      fixtures: { [old.id]: old, [unrelated.id]: unrelated },
      matchRatings: { [old.id]: { [playerId]: { ...row(old, playerId, "home"), fixtureSide: undefined,
        minutesPlayed: undefined, stats: { goals: 1 } } },
        [unrelated.id]: { [playerId]: row(unrelated, playerId, "home", 83) } },
    }));
    expect(p.current).toEqual({ season: 3, coverage: "partial", appearances: 1, starts: 1, minutes: null, goals: 1, assists: 0 });
    expect(p.recent).toMatchObject([{ fixtureId: old.id, outcome: "unknown", minutes: null }]);
  });

  it("counts the whole season across a loan and limits recent usage to the new club after arrival", () => {
    const state = stateWith();
    state.players[playerId] = { ...state.players[playerId], clubId: away, loanParentClubId: home, onLoan: true };
    const earlier = fixture("earlier", 2), arrival = fixture("arrival", 4), later = fixture("later", 5);
    const tracked = { ...state, fixtures: { earlier, arrival, later },
      matchRatings: { earlier: { [playerId]: row(earlier, playerId, "home") },
        later: { [playerId]: row(later, playerId, "away", 17) } },
      playerMovementHistory: [{ id: "loan", type: "loanStart" as const, playerId, week: 4, season: 3,
        fromClubId: home, toClubId: away }] };
    const [p] = selectPlayerPortfolio(tracked);
    expect(p).toMatchObject({ status: "loaned", loanParentName: state.clubs[home].name, currentClubId: away,
      current: { appearances: 2, starts: 1, minutes: 107 } });
    expect(p.recent.map(r => r.fixtureId)).toEqual(["later"]);
    expect(selectPlayerPortfolio(JSON.parse(JSON.stringify(tracked)))).toEqual([p]);
  });

  it("uses archived identity and sourced history after retirement and excludes old estimated career summaries", () => {
    const alumni = alumnus();
    const sample = { season: 1, clubId: home, appearances: 99, goals: 30, assists: 10, avgRating: 8 };
    alumni.seasonStats = [sample, { ...sample, source: "legacyEstimate" }, { ...sample, season: 2,
      source: "canonicalCompetition", appearances: 3 }];
    const year: WorldSeasonHistory = { season: 2, recordedAfterTotalWeeks: 46, leagues: [], clubs: [],
      players: [{ playerId, firstName: "Casey", lastName: "Reed", age: 35, position: "CM", currentAbility: 75,
        marketValue: 1, status: "retired", movementEventIds: [], performance: { appearances: 4, starts: 2, goals: 0,
          assists: 1, averageRating: 6.5, cleanSheets: 1, appearancesWithoutMinutes: 1 } }] };
    const [p] = selectPlayerPortfolio(stateWith({ alumniRecords: [alumni], players: {}, retiredPlayers: {},
      worldHistory: { ...createEmptyWorldHistory(), seasons: [year] } }));
    expect(p).toMatchObject({ status: "retired", name: "Casey Reed", currentClubId: undefined, age: undefined });
    expect(p.history).toEqual([{ season: 2, coverage: "partial", appearances: 4, starts: 2, goals: 0, assists: 1, minutes: null }]);
  });

  it("keeps recent loan-club appearances when the same club exercises a purchase option", () => {
    const state = stateWith();
    state.players[playerId] = { ...state.players[playerId], clubId: away, contractClubId: away };
    state.clubs[away].playerIds.push(playerId);
    const played = fixture("during-loan", 2);
    const [p] = selectPlayerPortfolio({ ...state, fixtures: { [played.id]: played },
      matchRatings: { [played.id]: { [playerId]: row(played, playerId, "away", 31) } },
      finances: placements([{ ...fee(playerId, away), week: 4, season: 3 }]),
      playerMovementHistory: [{ id: "purchase", playerId, type: "loanBuyOption",
        fromClubId: home, toClubId: away, week: 4, season: 3 }] });
    expect(p).toMatchObject({ status: "firstTeam", currentClubId: away,
      current: { appearances: 1, minutes: 31 }, recent: [{ fixtureId: played.id, outcome: "substitute" }] });
  });

  it("keeps a senior's confirmed dossier history outside the bounded world archive", () => {
    const state = stateWith({ alumniRecords: [], finances: placements([fee(playerId)]) });
    state.players[playerId].seasonRatings = [{ season: 2, avgRating: 7, appearances: 28, goals: 8,
      assists: 2, cleanSheets: 3 }];
    const [p] = selectPlayerPortfolio(state);
    expect(p.history).toEqual([{ season: 2, coverage: "partial", appearances: 28, starts: null, minutes: null, goals: 8, assists: 2 }]);
  });
});
