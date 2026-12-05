import { describe, expect, it } from "vitest";
import type { AlumniRecord, FinancialRecord, GameState, Player } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance/expenses";
import { processSellOnClauses, triggerPlacementFee } from "@/engine/finance/placementFees";
import { estimateResaleProceeds, selectPlayerPortfolioEarnings } from "@/engine/finance/playerPortfolioEarnings";
import { RNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";

const scout = createScout({
  scoutFirstName: "Rae", scoutLastName: "Dale", scoutAge: 29, specialization: "youth",
  difficulty: "normal", worldSeed: "portfolio-earnings-test", startingCountry: "england",
  selectedCountries: ["england"], skillAllocations: {
    technicalEye: 2, physicalAssessment: 1, psychologicalRead: 1, tacticalUnderstanding: 1,
    dataLiteracy: 1, playerJudgment: 1, potentialAssessment: 1,
  },
}, new RNG("portfolio-earnings-test"));

const playerId = "prospect-a";
const firstClub = "club-east";
const nextClub = "club-west";
const bank = () => initializeFinances(scout, "independent", "normal");

function person(clubId: string, overrides: Partial<Player> = {}): Player {
  return { id: playerId, firstName: "Leo", lastName: "Hart", clubId, contractExpiry: 5, ...overrides } as Player;
}

function career(finances: FinancialRecord, players: Player[] = [person(firstClub)]): GameState {
  return {
    scout, currentSeason: 2, currentWeek: 8, finances, players: Object.fromEntries(players.map(p => [p.id, p])),
    clubs: { [firstClub]: { id: firstClub, name: "East" }, [nextClub]: { id: nextClub, name: "West" } },
    retiredPlayers: {}, unsignedYouth: {}, alumniRecords: [], placementReports: {}, playerMovementHistory: [],
  } as unknown as GameState;
}

function placed(finances = bank(), clubId = firstClub, week = 4, fee = 1_200, rate = 0.003) {
  const reference = `youth-placement:move:s1w${week}:${playerId}:${clubId}:placementFee`;
  return triggerPlacementFee(finances, fee, playerId, clubId, 0, rate, week, 1, reference);
}

function sold(finances: FinancialRecord) {
  return processSellOnClauses(finances, [{
    playerId, fromClubId: firstClub, toClubId: nextClub, fee: 168_900,
  }], 11, 1);
}

function alumni(placedClubId: string, currentClubId: string): AlumniRecord {
  return {
    id: "old-alumni", playerId, placedClubId, currentClubId, placedWeek: 4, placedSeason: 1,
    currentStatus: "transferred", milestones: [], careerUpdates: [], seasonStats: [], careerSnapshots: [],
    becameContact: false,
  };
}

function portfolioPlayer(state: GameState) {
  const found = selectPlayerPortfolioEarnings(state).players.find(row => row.playerId === playerId);
  expect(found).toBeDefined();
  return found!;
}

describe("player portfolio earnings", () => {
  it("shows the recorded placement fee and keeps the welcome bonus in the agency account", () => {
    const paid = placed();
    const result = selectPlayerPortfolioEarnings(career(paid));
    expect(result.unallocatedWelcomeBonus).toBe(300);
    expect(result.unallocatedSellOnReceipts).toBe(0);
    expect(result.players).toHaveLength(1);
    expect(result.players[0]).toMatchObject({
      playerId, placementFees: 1_200, sellOnReceipts: 0, totalEarned: 1_200,
      placements: [{
        recordId: paid.placementFeeRecords[0].id, week: 4, season: 1, clubId: firstClub,
        placementFee: 1_200, sellOnReceipts: 0, sellOnRate: 0.003, sellOnCap: 2_400, sellOnStatus: "conditional",
      }],
    });
  });

  it("links a former club's resale to its own placement and preserves the new club's separate clause", () => {
    const paid = placed(sold(placed()), nextClub, 12, 800, 0.005);
    const row = portfolioPlayer(career(paid, [person(nextClub)]));
    expect(row).toMatchObject({ placementFees: 2_000, sellOnReceipts: 507, totalEarned: 2_507 });
    expect(row.placements).toHaveLength(2);
    expect(row.placements.find(p => p.clubId === firstClub)).toMatchObject({
      recordId: paid.placementFeeRecords[0].id, placementFee: 1_200, sellOnReceipts: 507, sellOnStatus: "away",
    });
    expect(row.placements.find(p => p.clubId === nextClub)).toMatchObject({
      recordId: paid.placementFeeRecords[1].id, placementFee: 800, sellOnReceipts: 0, sellOnStatus: "conditional",
    });
  });

  it("retains the first sale receipt and restores the original clause when that club reacquires the player", () => {
    const state = career(sold(placed()));
    state.playerMovementHistory = [
      { id: "sale", type: "permanentTransfer", playerId, season: 1, week: 11, fromClubId: firstClub, toClubId: nextClub },
      { id: "return", type: "permanentTransfer", playerId, season: 2, week: 5, fromClubId: nextClub, toClubId: firstClub },
    ];
    const row = portfolioPlayer(state);
    expect(row.totalEarned).toBe(1_707);
    expect(row.placements[0]).toMatchObject({ sellOnReceipts: 507, sellOnStatus: "conditional" });
    expect(estimateResaleProceeds(row.placements[0], 200_000)).toBe(600);
  });

  it.each([
    { contractClubId: firstClub, loanParentClubId: firstClub },
    { loanParentClubId: firstClub },
  ])("uses the loan parent or contractual owner while the player is registered elsewhere", ownership => {
    const row = portfolioPlayer(career(placed(), [person(nextClub, { ...ownership, onLoan: true })]));
    expect(row.placements[0].sellOnStatus).toBe("conditional");
  });

  it("reads the active loan contract when an old player record only names the playing club", () => {
    const state = career(placed(), [person(nextClub)]);
    state.activeLoans = [{
      id: "old-loan", playerId, parentClubId: firstClub, loanClubId: nextClub, status: "active",
      startSeason: 2, startWeek: 1, endSeason: 2, endWeek: 30, loanFee: 0, wageContribution: 50, recallClause: true,
    }];
    expect(portfolioPlayer(state).placements[0].sellOnStatus).toBe("conditional");
  });

  it("suspends the estimate when the former placing club only borrows a player owned by another club", () => {
    const row = portfolioPlayer(career(placed(), [
      person(firstClub, { contractClubId: nextClub, loanParentClubId: nextClub, onLoan: true }),
    ]));
    expect(row.placements[0].sellOnStatus).toBe("away");
    expect(estimateResaleProceeds(row.placements[0], 1_000_000)).toBe(0);
  });

  it("separates a retired player from an old file with no verifiable current contract", () => {
    const oldSave = career(placed(), []);
    expect(portfolioPlayer(oldSave).placements[0].sellOnStatus).toBe("unverified");
    const retired: GameState = { ...oldSave, retiredPlayers: { [playerId]: person(firstClub) } };
    expect(portfolioPlayer(retired).placements[0].sellOnStatus).toBe("ended");
  });

  it("distinguishes a recorded football exit from a released player who can sign again", () => {
    const state = career(placed(), []);
    state.playerMovementHistory = [{ id: "exit", type: "footballExit", playerId, season: 2, week: 4 }];
    expect(portfolioPlayer(state).placements[0].sellOnStatus).toBe("ended");
    const released = career(placed(), [person("")]);
    released.playerMovementHistory = [{ id: "release", type: "release", playerId, season: 2, week: 4, fromClubId: firstClub }];
    expect(portfolioPlayer(released).placements[0].sellOnStatus).toBe("away");
  });

  it("retains a displaced alumnus's historical earnings after the live contract moves on", () => {
    const state = career(placed(), [person(nextClub)]);
    state.alumniRecords = [alumni(firstClub, firstClub)];
    const row = portfolioPlayer(state);
    expect(row.totalEarned).toBe(1_200);
    expect(row.placements[0].sellOnStatus).toBe("away");
  });

  it("deduplicates copied sell-on and placement references on an imported ledger", () => {
    const settled = sold(placed());
    const duplicate: FinancialRecord = {
      ...settled,
      placementFeeRecords: [...settled.placementFeeRecords, { ...settled.placementFeeRecords[0] }],
      transactions: [...settled.transactions, ...settled.transactions.map(t => ({ ...t }))],
    };
    const result = selectPlayerPortfolioEarnings(career(duplicate, [person(nextClub)]));
    expect(result.unallocatedWelcomeBonus).toBe(300);
    expect(result.players[0]).toMatchObject({ placementFees: 1_200, sellOnReceipts: 507, totalEarned: 1_707 });
    expect(result.players[0].placements).toHaveLength(1);
    expect(result.unallocatedSellOnReceipts).toBe(0);
  });

  it("leaves historical sell-on cash unallocated when its source receipt did not survive", () => {
    const settled = sold(placed());
    const oldSave = { ...settled, sellOnRevenue: 867 };
    const result = selectPlayerPortfolioEarnings(career(oldSave, [person(nextClub)]));
    expect(result.players[0].sellOnReceipts).toBe(507);
    expect(result.unallocatedSellOnReceipts).toBe(360);
  });

  it("keeps the fee and the originally contracted rate after the player ages out and the receipt is pruned", () => {
    const paid = placed();
    const cleared = { ...paid, transactions: [] };
    const row = portfolioPlayer(career(cleared, [person(firstClub, { age: 26 })]));
    expect(row).toMatchObject({ placementFees: 1_200, totalEarned: 1_200 });
    expect(row.placements[0]).toMatchObject({ sellOnStatus: "conditional", sellOnRate: 0.003 });
    expect(estimateResaleProceeds(row.placements[0], 100_000)).toBe(300);
  });

  it("shows zero earnings for an alumnus with no paid placement and excludes an unrelated private prospect", () => {
    const state = career(bank(), [person(nextClub), person(firstClub, { id: "private-prospect" })]);
    state.alumniRecords = [alumni(firstClub, nextClub)];
    state.privateProspectRatings = { "private-prospect": [{
      revision: 1, season: 1, week: 5, scoutId: scout.id, decision: "hold", confidence: "low",
      source: { kind: "teamSheet", id: "school-visit", label: "Wednesday school match" },
      reason: "Follow up before approaching a club.",
    }] };
    const result = selectPlayerPortfolioEarnings(state);
    expect(result.players).toHaveLength(1);
    expect(result.players[0]).toMatchObject({ playerId, placementFees: 0, sellOnReceipts: 0, totalEarned: 0, placements: [] });
  });

  it("requires the entire record, player and seller identity when two placement references share a prefix", () => {
    const shorter = triggerPlacementFee(bank(), 700, "candidate", firstClub, 0, 0.01, 4, 1, "move:42");
    const both = triggerPlacementFee(shorter, 900, "candidate-b", nextClub, 0, 0.02, 6, 1, "move:42:extra");
    const settled = processSellOnClauses(both, [{
      playerId: "candidate-b", fromClubId: nextClub, toClubId: firstClub, fee: 10_000,
    }], 9, 1);
    const wrongSeller = {
      season: 1, week: 10, amount: 90, description: "Sell-on clause payment",
      referenceId: "sell-on:pf_move:42:extra:candidate-b:other-club:buyer:s1w10",
    };
    const snapshot = career({ ...settled, transactions: [...settled.transactions, wrongSeller], sellOnRevenue: 290 });
    const result = selectPlayerPortfolioEarnings(snapshot);
    const byPlayer = new Map(result.players.map(row => [row.playerId, row]));
    expect(byPlayer.get("candidate")?.sellOnReceipts).toBe(0);
    expect(byPlayer.get("candidate-b")?.sellOnReceipts).toBe(200);
    expect(result.unallocatedSellOnReceipts).toBe(90);
  });

  it.each([NaN, Infinity, -0.01, 0, 1.01])("cannot forecast from a malformed stored sell-on rate (%s)", rate => {
    const paid = placed();
    const corrupt = { ...paid, placementFeeRecords: [{ ...paid.placementFeeRecords[0], sellOnPercentage: rate }] };
    const row = portfolioPlayer(career(corrupt));
    expect(row.placementFees).toBe(1_200);
    expect(row.placements[0].sellOnStatus).toBe("unverified");
    expect(estimateResaleProceeds(row.placements[0], 500_000)).toBe(0);
  });

  it("keeps an orphaned receipt even when a migrated aggregate is zero", () => {
    const paid = placed();
    const orphan = {
      week: 17, season: 1, amount: 400, description: "Sell-on clause payment",
      referenceId: "sell-on:pf_missing:other-player:other-club:buyer:s1w17",
    };
    const result = selectPlayerPortfolioEarnings(career({
      ...paid, sellOnRevenue: 0, transactions: [...paid.transactions, orphan, { ...orphan }],
    }));
    expect(result.players[0].sellOnReceipts).toBe(0);
    expect(result.unallocatedSellOnReceipts).toBe(400);
  });

  it("estimates a rounded, capped conditional amount without changing saved or earned cash", () => {
    const state = career(placed(bank(), firstClub, 4, 350, 0.003));
    const saved = structuredClone(state);
    const row = portfolioPlayer(state);
    const placement = row.placements[0];
    expect(placement.sellOnCap).toBe(1_000);
    expect(estimateResaleProceeds(placement, 168_900)).toBe(507);
    expect(estimateResaleProceeds(placement, 20_000_000)).toBe(1_000);
    for (const invalid of [NaN, Infinity, -Infinity, -10_000, 0]) {
      expect(estimateResaleProceeds(placement, invalid)).toBe(0);
    }
    expect(portfolioPlayer(state)).toEqual(row);
    expect(state).toEqual(saved);
  });

  it("pays no hypothetical return on a placement with no sell-on clause", () => {
    const row = portfolioPlayer(career(placed(bank(), firstClub, 4, 1_200, 0)));
    expect(row.placements[0].sellOnStatus).toBe("none");
    expect(estimateResaleProceeds(row.placements[0], 5_000_000)).toBe(0);
  });
});
