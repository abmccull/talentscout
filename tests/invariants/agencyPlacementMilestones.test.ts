import { describe, expect, it } from "vitest";
import type { ClubFinancialObligation, FinancialRecord, GameState, PlayerMovementEvent } from "@/engine/core/types";
import type { AgencyPlacementAgreement, AgencyPlacementClause } from "@/engine/core/types/agencyPlacement";
import type { SimulatedFixture, TickResult } from "@/engine/core/weekly/types";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";
import { settleAgencyPlacementWeek } from "@/engine/finance/agencyPlacementMilestones";
import { settleTriggeredClubObligations, settleWeeklyClubObligations } from "@/engine/finance/clubEconomics";
import { createEmptyWorldHistory, recordCompletedSeasonWorldHistory, type ClubSeasonHistory } from "@/engine/world/worldHistory";
import { compactArchivedSeasonSnapshots, readArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import { compactArchivedClubProfiles } from "@/engine/world/worldHistoryClubProfiles";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld } from "@/engine/world/playerLifecycle";
import { simulateAbstractCompetitionWeek } from "@/engine/world/abstractCompetition";
import { compactLongCareerHistory } from "@/engine/world/saveRetention";
import { applyRelegationResult, processRelegationPromotionIncludingFixtures } from "@/engine/world/relegation";
import { createRNG } from "@/engine/rng";

const host = "abstract-a", away = "abstract-b", player = host + "-10";
type Week = Pick<TickResult, "fixturesPlayed" | "endOfSeasonTriggered" | "relegationResult">;
const ordinary: Week = { fixturesPlayed: [], endOfSeasonTriggered: false };
function term(kind: AgencyPlacementClause["kind"], threshold = 1): AgencyPlacementClause {
  return {
    id: kind, kind, threshold, windowSeasons: 2, amount: 100, progress: 0, status: "contingent", evidenceIds: [],
    ...(kind === "firstResale" ? { rate: .10, cap: 10000, amount: 10000 } : {})
  };
}
function career(clauses: AgencyPlacementClause[]) {
  const agreement: AgencyPlacementAgreement = {
    id: "signed", quoteId: "quote", sourceId: "instruction", clubId: host,
    playerId: player, choice: "upside", quoted: { season: 3, week: 1 }, pathway: "firstTeam", signed: { season: 3, week: 1 },
    movementId: "registration", label: "Test agreement", clauses
  };
  const finances = {
    careerPath: "independent", balance: 1500, transactions: [], clientRelationships: [],
    agencyPlacementAgreements: [agreement]
  } as unknown as FinancialRecord;
  const s = minimalGameState({
    ...buildAbstractCompetitionHarness(), currentWeek: 2, currentSeason: 3,
    finances, fixtures: {}, matchRatings: {}, inbox: [], playerMovementHistory: [],
    freeAgentPool: { agents: [], lastRefreshSeason: 3, totalReleasedThisSeason: 0, totalSignedThisSeason: 0, totalRetiredThisSeason: 0 }
  });
  s.clubs[host].scoutingBudget = 100000;
  s.clubs[away].weeklyWageBudget = 1_000_000;
  return s;
}
function match(id: string, week: number, minutes = 90, goals = 0): SimulatedFixture {
  return {
    id, played: true, season: 3, week, homeClubId: host, awayClubId: away, leagueId: "league-abstract",
    simulationDetail: "abstract", homeGoals: goals, awayGoals: 0, attendance: 800, weather: "clear",
    playerRatings: {
      [player]: {
        fixtureId: id, playerId: player, fixtureSide: "home", started: minutes === 90,
        minutesPlayed: minutes, stats: { goals }, rating: 7.5, eventCount: 2, source: "simulated"
      }
    }
  };
}
function withSheet(state: GameState, f: SimulatedFixture) {
  return { ...state, fixtures: { ...state.fixtures, [f.id]: f }, matchRatings: { ...state.matchRatings, [f.id]: f.playerRatings! } };
}
function clause(state: GameState, id: string) { return state.finances!.agencyPlacementAgreements![0].clauses.find(c => c.id === id)!; }

describe("weekly agency placement milestones", () => {
  it("skips world history for settled deals and skips football sheets for ordinary team-clause weeks", () => {
    const state = career([{ ...term("registration"), progress: 1, status: "paid", earnedAmount: 100, paidAmount: 100 }]);
    const unavailable = ["fixtures", "matchRatings", "clubs", "players", "leagues", "worldHistory", "playerMovementHistory"];
    const guarded = (s: GameState, fields: string[]) => new Proxy(s, {
      get(target, key, receiver) {
        if (fields.includes(String(key))) throw Error("Unexpected world access: " + String(key));
        return Reflect.get(target, key, receiver);
      }
    });
    const closed = guarded(state, unavailable);
    for (let season = 3; season <= 6; season++) {
      for (let week = 1; week <= 46; week++) {
        state.currentSeason = season;
        state.currentWeek = week;
        expect(settleAgencyPlacementWeek(closed, closed, { ...ordinary, endOfSeasonTriggered: week === 46 })).toBe(closed);
      }
    }
    const teamOnly = guarded(career([term("promotion"), term("survival")]), ["fixtures", "matchRatings", "leagues"]);
    expect(settleAgencyPlacementWeek(teamOnly, teamOnly, ordinary)).toBe(teamOnly);
  });

  it("merges manual and simulated official sheets, pays named performances once, and keeps an untouched save unchanged", () => {
    const attended = match("manually-finished", 2, 24, 1);
    attended.simulationDetail = "full";
    attended.playerRatings![player].source = "attended";
    const before = withSheet(career([term("debut"), term("goals", 2), term("minutes", 100), term("starts"), term("appearances", 2)]), attended);
    const sim = match("other-game", 2, 90, 1);
    const tick = { ...ordinary, fixturesPlayed: [attended, sim] };
    const result = settleAgencyPlacementWeek(before, before, tick);
    expect(result.finances!.balance).toBe(2000);
    expect(clause(result, "appearances").evidenceIds).toEqual([attended.id, sim.id]);
    expect(clause(result, "goals").lastEvidence).toMatchObject({ sourceId: sim.id, date: { season: 3, week: 2 } });
    expect(clause(result, "starts").evidenceIds).toEqual([sim.id]);
    expect(clause(before, "debut").status).toBe("contingent");
    expect(settleAgencyPlacementWeek(before, JSON.parse(JSON.stringify(result)), tick)).toEqual(result);
  });

  it("rejects signing-week, wrong shirt, unknown minutes, mismatched identity, future or negative match results", () => {
    const s = career([term("goals"), term("debut")]);
    const fixtures = ["same", "loan", "no-minutes", "identity", "future", "bench", "score"].map(id => match(id, 2, 90, 2));
    fixtures[0].week = 1;
    fixtures[1].playerRatings![player].fixtureSide = "away";
    fixtures[2].playerRatings![player].minutesPlayed = undefined;
    fixtures[3].playerRatings![player].playerId = "someone-else";
    fixtures[4].week = 3;
    fixtures[5].playerRatings![player].minutesPlayed = 0;
    fixtures[6].homeGoals = 0;
    const result = settleAgencyPlacementWeek(s, s, { ...ordinary, fixturesPlayed: fixtures });
    expect(clause(result, "goals").evidenceIds).toEqual([]);
    expect(clause(result, "debut").evidenceIds).toEqual(["score"]);
  });

  it.each([10, 20])("only pays the %i appearance promise once that many distinct fixtures were played", required => {
    let s = career([term("appearances", required)]);
    for (let i = 1; i <= required; i++) {
      s = { ...s, currentWeek: i + 1 };
      s = settleAgencyPlacementWeek(s, s, { ...ordinary, fixturesPlayed: [match("game-" + i, i + 1, 7)] });
      expect(clause(s, "appearances").status).toBe(i === required ? "paid" : "contingent");
    }
    expect(clause(s, "appearances").evidenceIds).toHaveLength(required);
  });

  it("does not resurrect a released player’s contract after the host re-signs him", () => {
    let s = career([term("goals"), term("firstResale")]);
    s.playerMovementHistory = [
      { id: "release", type: "release", playerId: player, fromClubId: host, season: 3, week: 2 },
      { id: "again", type: "freeAgentSigning", playerId: player, toClubId: host, season: 3, week: 3 }
    ];
    s.currentWeek = 4;
    s = settleAgencyPlacementWeek(s, s, { ...ordinary, fixturesPlayed: [match("now", 4, 90, 2)] });
    expect(clause(s, "goals").status).toBe("expired");
    expect(clause(s, "firstResale").status).toBe("expired");
    expect(s.finances!.balance).toBe(1500);
  });

  it("uses the actual abstract lineup and requires that the named player played for the paying club", () => {
    const s = career([term("debut")]);
    const world = simulateAbstractCompetitionWeek({ ...s, worldSeed: "signed-appearance", season: 3, week: 2 });
    const homeMatch = world.fixturesPlayed.find(f => f.homeClubId === host || f.awayClubId === host)!;
    const expected = Object.values(homeMatch.playerRatings).find(r => r.fixtureSide === (homeMatch.homeClubId === host ? "home" : "away") && r.minutesPlayed! > 0)!;
    s.finances!.agencyPlacementAgreements![0].playerId = expected.playerId;
    const settled = settleAgencyPlacementWeek(s, s, { ...ordinary, fixturesPlayed: world.fixturesPlayed });
    expect(clause(settled, "debut")).toMatchObject({ status: "paid", evidenceIds: [homeMatch.id] });
  });
  it("counts an ordered immediate resale only after the recorded signing, but never attributes the same week's minutes", () => {
    const s = career([term("debut"), term("firstResale")]); s.currentWeek = 1;
    const signed: PlayerMovementEvent = { id: "registration", playerId: player, type: "youthSigning", toClubId: host, season: 3, week: 1 };
    const sold: PlayerMovementEvent = { id: "sold", playerId: player, type: "permanentTransfer", fromClubId: host, toClubId: away, fee: 1000, season: 3, week: 1 };
    const tick = { ...ordinary, fixturesPlayed: [match("unsequenced", 1)] };
    expect(clause(settleAgencyPlacementWeek(s, { ...s, playerMovementHistory: [sold, signed] }, tick), "firstResale").status).toBe("contingent");
    expect(clause(settleAgencyPlacementWeek(s, { ...s, playerMovementHistory: [sold] }, tick), "firstResale").status).toBe("contingent");
    const result = settleAgencyPlacementWeek(s, { ...s, playerMovementHistory: [signed, sold] }, tick);
    expect(clause(result, "firstResale")).toMatchObject({ paidAmount: 100, saleClosed: true });
    expect(clause(result, "debut").status).toBe("expired");
  });
  it.each(["retirement", "footballExit"] as const)("expires the unearned right at an actual %s", type => {
    const s = career([term("debut"), term("firstResale")]);
    const resolution = resolvePlayerMovements(getLifecycleWorld(s), [{ type, playerId: player }], 2, 3);
    expect(resolution.applied[0]?.type).toBe(type);
    const result = settleAgencyPlacementWeek(s, withLifecycleWorld(s, resolution.state), ordinary);
    expect(clause(result, "debut").status).toBe("expired");
    expect(clause(result, "firstResale").status).toBe("expired");
  });
  it.each(["return", "buyOption"] as const)("distinguishes a real loan %s from paid loan fees and away appearances", resolution => {
    const s = career([term("debut"), term("firstResale")]);
    const open = resolvePlayerMovements(getLifecycleWorld(s), [{
      type: "loanStart", playerId: player, deal: {
        id: "loan", playerId: player, parentClubId: host, loanClubId: away, startWeek: 2, startSeason: 3, endWeek: 3, endSeason: 3,
        loanFee: 4000, wageContribution: 50, buyOptionFee: 10000, recallClause: true, status: "active"
      }
    }], 2, 3);
    expect(open.applied[0]?.type).toBe("loanStart");
    const sheet = match("loan-minute", 2);
    sheet.playerRatings![player].fixtureSide = "away";
    const loaned = settleAgencyPlacementWeek(s, withLifecycleWorld(s, open.state), { ...ordinary, fixturesPlayed: [sheet] });
    expect(loaned.finances!.balance).toBe(1500);
    const next = { ...loaned, currentWeek: 3 };
    const exit = resolvePlayerMovements(getLifecycleWorld(next), [{ type: "loanEnd", playerId: player, dealId: "loan", resolution }], 3, 3);
    const result = settleAgencyPlacementWeek(next, withLifecycleWorld(next, exit.state), ordinary);
    if (resolution === "buyOption") {
      expect(exit.applied[0]?.type).toBe("loanBuyOption");
      expect(clause(result, "firstResale")).toMatchObject({ status: "paid", paidAmount: 1000, saleClosed: true });
      expect(clause(result, "debut").status).toBe("expired");
    } else {
      expect(exit.applied[0]?.type).toBe("loanReturn");
      const nextWeek = { ...result, currentWeek: 4 };
      const played = settleAgencyPlacementWeek(nextWeek, nextWeek, { ...ordinary, fixturesPlayed: [match("after-return", 4)] });
      expect(clause(played, "debut").status).toBe("paid");
      expect(clause(played, "firstResale").status).toBe("contingent");
    }
  });
  it("closes a free permanent exit with no recoverable proceeds and no payment", () => {
    const s = career([term("firstResale")]);
    const out = resolvePlayerMovements(getLifecycleWorld(s), [{
      type: "permanentTransfer", playerId: player,
      fromClubId: host, toClubId: away, fee: 0
    }], 2, 3);
    expect(out.applied[0]?.type).toBe("permanentTransfer");
    const result = settleAgencyPlacementWeek(s, withLifecycleWorld(s, out.state), ordinary);
    expect(clause(result, "firstResale").status).toBe("expired");
    expect(result.finances!.balance).toBe(1500);
  });
  it("processes the last eligible match before expiration and preserves unpaid entitlement", () => {
    const s = career([term("debut"), term("starts")]);
    s.currentSeason = 4; s.currentWeek = 46; s.clubs[host].budget = 10;
    const final = { ...match("last", 46, 7), season: 4 };
    const after = { ...s, currentSeason: 5, currentWeek: 1, fixtures: {}, matchRatings: {} };
    const next = settleAgencyPlacementWeek(withSheet(s, final), after, { ...ordinary, endOfSeasonTriggered: true });
    expect(clause(next, "debut").status).toBe("earned");
    expect(clause(next, "starts").status).toBe("expired");
    expect(next.finances!.balance).toBe(1500);
    const recovered = { ...next, clubs: { ...next.clubs, [host]: { ...next.clubs[host], budget: 100000 } } };
    expect(settleAgencyPlacementWeek(recovered, recovered, ordinary).finances!.balance).toBe(1600);
  });

  it.each(["promotion", "survival"] as const)("requires meaningful host minutes and an applied season-end %s, even after raw sheet compaction", kind => {
    let s = career([{ ...term(kind), contributionMinutes: 135 }]);
    s.currentWeek = 6;
    s = withSheet(s, match("early", 2, 90));
    const closing = match("final", 6, 45);
    const changes = kind === "promotion" ? host : away;
    const movement = {
      clubId: changes, clubName: changes, fromLeagueId: "league-abstract", toLeagueId: "league-full",
      type: kind === "promotion" ? "promoted" as const : "relegated" as const, reputationChange: 3, budgetMultiplier: 1
    };
    const resolution = { season: 3, events: [movement], flaggedPlayerIds: [], messages: [] };
    const history = {
      clubId: host, leagueId: "league-abstract", leagueMovement: kind === "promotion" ? "promoted" : "stayed",
      standing: { played: 6 }
    } as ClubSeasonHistory;
    const after = {
      ...s, currentSeason: 4, currentWeek: 1, fixtures: {}, matchRatings: {},
      clubs: { ...s.clubs, [changes]: { ...s.clubs[changes], leagueId: "league-full", lastLeagueTransitionSeason: 3 } },
      worldHistory: { ...createEmptyWorldHistory(), seasons: [{ season: 3, recordedAfterTotalWeeks: 46, leagues: [], clubs: [history], players: [] }] }
    };
    const tick = { ...ordinary, endOfSeasonTriggered: true, relegationResult: resolution, fixturesPlayed: [closing] };
    expect(clause(settleAgencyPlacementWeek(s, after, tick), kind)).toMatchObject({ status: "paid", lastEvidence: { label: expect.stringContaining("135") } });
    expect(clause(settleAgencyPlacementWeek(s, after, { ...tick, fixturesPlayed: [match("cameo", 6, 1)] }), kind).status).toBe("contingent");
    expect(clause(settleAgencyPlacementWeek(s, after, { ...tick, relegationResult: { ...resolution, events: [] } }), kind).status).toBe("contingent");
  });

  it("pays an actual final-table promotion from a completed abstract league and archived season", () => {
    let s = career([term("promotion")]);
    s.leagues["league-abstract"].tier = 2;
    s.leagues["league-full"].coverageTier = "abstract";
    s.retiredPlayers = {}; s.retiredPlayerIds = []; s.totalWeeksPlayed = 45;
    let final: SimulatedFixture[] = [];
    for (let week = 1; week <= 6; week++) {
      s = { ...s, currentWeek: week };
      const world = simulateAbstractCompetitionWeek({ ...s, worldSeed: "placement-final", season: 3, week, seasonLength: 6 });
      if (week === 6) final = world.fixturesPlayed;
      else for (const f of world.fixturesPlayed) s = withSheet(s, f);
    }
    const division = processRelegationPromotionIncludingFixtures(s, final, createRNG("relegation"));
    const promoted = division.events.find(e => e.type === "promoted")!.clubId;
    const all = final.reduce(withSheet, s);
    const history = compactArchivedSeasonSnapshots(compactArchivedClubProfiles(
      recordCompletedSeasonWorldHistory(undefined, all, 3, division),
    ));
    const finished = history.seasons[0];
    expect(finished.clubs.some(Array.isArray)).toBe(true);
    const named = finished.players.map(readArchivedPlayerSeason)
      .find(p => p.registeredClubId === promoted && (p.performance?.minutesPlayed ?? 0) >= 250)!;
    expect(named).toBeDefined();
    s.finances!.agencyPlacementAgreements![0] = { ...s.finances!.agencyPlacementAgreements![0], clubId: promoted, playerId: named.playerId };
    const actual = applyRelegationResult(all, division);
    const settled = settleAgencyPlacementWeek(s, { ...all, ...actual, currentWeek: 1, currentSeason: 4, worldHistory: history, fixtures: {}, matchRatings: {} },
      { fixturesPlayed: final, endOfSeasonTriggered: true, relegationResult: division });
    expect(clause(settled, "promotion")).toMatchObject({ status: "paid", lastEvidence: { label: expect.stringContaining("qualifying league minutes") } });
  });

  it("pays only first-sale net cash and separately realized buyer installments; reload and reacquisition cannot repeat either", () => {
    const s = career([term("firstResale")]);
    const sale: PlayerMovementEvent = {
      id: "first-sale", type: "permanentTransfer", fromClubId: host, toClubId: away,
      fee: 10000, playerId: player, week: 2, season: 3, financialSettlements: [{ type: "sellOnClause", amount: 2000, creditorClubId: "prior", obligationId: "prior-right" }]
    };
    const due: ClubFinancialObligation = {
      id: "first-sale-bonus", type: "appearanceBonus", playerId: player, creditorClubId: host,
      amount: 1000, appearanceThreshold: 1, appearancesRecorded: 0, createdSeason: 3, createdWeek: 2, status: "active"
    };
    let result = settleAgencyPlacementWeek(s, { ...s, playerMovementHistory: [sale], clubs: { ...s.clubs, [away]: { ...s.clubs[away], financialObligations: [due] } } }, ordinary);
    expect(clause(result, "firstResale")).toMatchObject({ saleMovementId: sale.id, saleProceeds: 8000, paidAmount: 800 });
    const opening = { ...result, currentWeek: 3, clubs: { ...result.clubs, [away]: { ...result.clubs[away], budget: 600 } } };
    const { clubs } = settleTriggeredClubObligations(opening.clubs,
      [{ homeClubId: away, awayClubId: "abstract-c", playerRatings: match("buyer-start", 3).playerRatings }], 3, 3);
    result = settleAgencyPlacementWeek(opening, { ...opening, clubs }, ordinary);
    expect(clause(result, "firstResale")).toMatchObject({ saleProceeds: 8600, paidAmount: 860 });
    const final = { ...result, currentWeek: 4, clubs: { ...result.clubs, [away]: { ...result.clubs[away], budget: 10000 } } };
    const paid = settleWeeklyClubObligations(final.clubs, 4, 3);
    result = settleAgencyPlacementWeek(final, { ...final, clubs: paid.clubs }, ordinary);
    expect(clause(result, "firstResale")).toMatchObject({ saleProceeds: 8634, paidAmount: 863 });
    const replay = settleAgencyPlacementWeek(final, JSON.parse(JSON.stringify(result)), ordinary);
    expect(replay.finances).toEqual(result.finances);
    const reacquired = {
      ...replay, currentWeek: 6, playerMovementHistory: [sale, { ...sale, id: "the-return", fromClubId: away, toClubId: host, week: 5 },
        { ...sale, id: "resold", fee: 100000, week: 6 }]
    };
    expect(settleAgencyPlacementWeek(reacquired, reacquired, ordinary).finances!.balance).toBe(result.finances!.balance);
  });
  it("retains the bound sale through annual compaction and reload, then closes after its actual later receipt", () => {
    const s = career([term("firstResale")]);
    const first = resolvePlayerMovements(getLifecycleWorld(s), [{
      type: "permanentTransfer", playerId: player, fromClubId: host,
      toClubId: away, fee: 1000, wage: 1000, addOns: [{ type: "sellOnClause", value: 10, trigger: "Future sale" }]
    }], 2, 3);
    expect(first.applied[0]?.type).toBe("permanentTransfer");
    const signed = settleAgencyPlacementWeek(s, withLifecycleWorld(s, first.state), ordinary);
    expect(clause(signed, "firstResale")).toMatchObject({ paidAmount: 100, saleMovementId: first.applied[0].id });
    let muchLater = { ...signed, retiredPlayers: {}, retiredPlayerIds: [], totalWeeksPlayed: 46 } as GameState;
    const background = { ...first.applied[0], id: "other-sale", playerId: away + "-4" };
    muchLater.playerMovementHistory = [...muchLater.playerMovementHistory, background];
    for (let season = 3; season < 7; season++) {
      const archive = recordCompletedSeasonWorldHistory(muchLater.worldHistory, muchLater, season);
      const nextSeason = compactLongCareerHistory({ ...muchLater, currentSeason: season + 1, currentWeek: 1, worldHistory: archive });
      muchLater = JSON.parse(JSON.stringify(nextSeason)) as GameState;
      expect(muchLater.playerMovementHistory).toContainEqual(first.applied[0]);
      expect(clause(muchLater, "firstResale")).toMatchObject({ saleMovementId: first.applied[0].id, paidAmount: 100 });
    }
    expect(muchLater.playerMovementHistory.some(move => move.id === background.id)).toBe(false);
    muchLater.currentWeek = 5;
    const buyer = "abstract-c";
    muchLater.clubs[buyer] = { ...muchLater.clubs[buyer], weeklyWageBudget: 1_000_000 };
    const second = resolvePlayerMovements(getLifecycleWorld(muchLater), [{
      type: "permanentTransfer", playerId: player,
      fromClubId: away, toClubId: buyer, fee: 20000, wage: 1000
    }], 5, muchLater.currentSeason);
    expect(second.applied[0]?.financialSettlements).toMatchObject([{ creditorClubId: host, amount: 2000 }]);
    const result = settleAgencyPlacementWeek(muchLater, withLifecycleWorld(muchLater, second.state), ordinary);
    expect(clause(result, "firstResale")).toMatchObject({ saleProceeds: 3000, paidAmount: 300, saleClosed: true });
    const reloaded = JSON.parse(JSON.stringify(compactLongCareerHistory(result))) as GameState;
    expect(settleAgencyPlacementWeek(muchLater, reloaded, ordinary)).toBe(reloaded);
  });
});
