import { describe, expect, it } from "vitest";
import type { Club, GameState, MarketplaceBid, NewGameConfig, ScoutReport } from "@/engine/core/types";
import { createScout } from "@/engine/scout/creation";
import { RNG } from "@/engine/rng";
import { initializeFinances } from "@/engine/finance/expenses";
import {
  acceptBid,
  acceptExclusiveUpgrade,
  getClubScoutingBudget,
  listReport,
  withdrawListing,
} from "@/engine/finance/reportMarketplace";
import { triggerPlacementFee } from "@/engine/finance/placementFees";
import { createFinanceActions } from "@/stores/actions/financeActions";
import type { GameStoreState, GetState, SetState } from "@/stores/actions/types";
import { normalizeClubEconomics } from "@/engine/finance/clubEconomics";

const CONFIG: NewGameConfig = {
  scoutFirstName: "Market",
  scoutLastName: "Ledger",
  scoutAge: 30,
  specialization: "youth",
  difficulty: "normal",
  worldSeed: "marketplace-commercial-integrity",
  startingCountry: "england",
  selectedCountries: ["england"],
  skillAllocations: {
    technicalEye: 2,
    physicalAssessment: 1,
    psychologicalRead: 1,
    tacticalUnderstanding: 1,
    dataLiteracy: 1,
    playerJudgment: 1,
    potentialAssessment: 1,
  },
};

function bid(
  listingId: string,
  id: string,
  clubId: string,
  amount: number,
): MarketplaceBid {
  return {
    id,
    listingId,
    clubId,
    amount,
    placedWeek: 2,
    placedSeason: 1,
    expiryWeek: 4,
    expirySeason: 1,
    status: "pending",
    needMatchScore: 75,
  };
}

describe("marketplace and placement commercial integrity", () => {
  it.each([0, 1, 125, 749])("uses the actual remaining procurement balance of %i", (budget) => {
    expect(getClubScoutingBudget({ budget: 1_000_000, scoutingBudget: budget } as Club)).toBe(budget);
  });

  it("restricts exclusive listings and upgrade settlement after a direct academy disclosure", () => {
    const scout = createScout(CONFIG, new RNG("direct-disclosure"));
    const report = { id: "under-review", playerId: "young-player", scoutId: scout.id, submittedWeek: 1, submittedSeason: 1 } as ScoutReport;
    const buyer = { id: "other", reputation: 56, scoutingBudget: 2_000, budget: 900_000, playerIds: [] } as unknown as Club;
    const disclosed = { id: "delivered", reportId: report.id, clubId: "recipient", channel: "directPlacement", status: "resolved" };
    let store = { gameState: { scout, currentWeek: 2, currentSeason: 1, finances: initializeFinances(scout, "independent", "normal"),
      clubs: { other: buyer, recipient: { ...buyer, id: "recipient" } }, fixtures: {}, reports: { [report.id]: report }, scoutingCases: {},
      reportDeliveries: { delivered: disclosed }, inbox: [] } } as unknown as GameStoreState;
    const get: GetState = () => store;
    const set: SetState = partial => { store = { ...store, ...(typeof partial === "function" ? partial(store) : partial) }; };
    const actions = createFinanceActions(get, set);
    actions.listReportForSale(report.id, 500, true, buyer.id);
    expect(store.gameState!.finances!.reportListings).toHaveLength(0);
    actions.listReportForSale(report.id, 500, true);
    expect(store.gameState!.finances!.reportListings[0].targetClubId).toBe("recipient");
    const current = store.gameState!;
    const listing = current.finances!.reportListings[0];
    const invalidBid = { ...bid(listing.id, "upgrade-to-other", buyer.id, 1200), isExclusiveUpgrade: true };
    const finances = { ...current.finances!, reportListings: [{ ...listing, targetClubId: undefined, isExclusive: false, bids: [invalidBid] }] };
    store = { ...store, gameState: { ...current, finances } };
    actions.acceptExclusiveUpgradeBid(invalidBid.id);
    expect(store.gameState!.finances).toBe(finances);
    expect(store.gameState!.clubs[buyer.id].scoutingBudget).toBe(2000);
  });

  it("blocks a second purchase after exhausting the club budget, including after normalization", () => {
    const scout = createScout(CONFIG, new RNG("budget-scout"));
    const opened = initializeFinances(scout, "independent", "normal");
    const first = listReport(opened, "report-1", 500, false, undefined, 1, 1);
    const both = listReport(first, "report-2", 500, false, undefined, 1, 1);
    const finances = {
      ...both,
      reportListings: both.reportListings.map((listing, index) => ({
        ...listing, bids: [bid(listing.id, `budget-bid-${index}`, "club-1", 500)],
      })),
    };
    const buyer = {
      id: "club-1", name: "Buyer", budget: 1_000_000, scoutingBudget: 500,
      reputation: 60, playerIds: [], academyPlayerIds: [], scoutingPhilosophy: "academyFirst",
    } as unknown as Club;
    const reports = Object.fromEntries(["report-1", "report-2"].map((id) => [id, {
      id, scoutId: scout.id, playerId: "player-1", submittedWeek: 1, submittedSeason: 1,
    } as ScoutReport]));
    let store = {
      gameState: { scout, finances, clubs: { "club-1": buyer }, reports, inbox: [], currentWeek: 2, currentSeason: 1 },
    } as unknown as GameStoreState;
    const get: GetState = () => store;
    const set: SetState = (partial) => {
      store = { ...store, ...(typeof partial === "function" ? partial(store) : partial) };
    };
    const actions = createFinanceActions(get, set);
    actions.acceptMarketplaceBid("budget-bid-0");
    expect(store.gameState?.clubs["club-1"].scoutingBudget).toBe(0);
    expect(store.gameState?.finances?.reportSalesRevenue).toBe(500);
    const loaded = JSON.parse(JSON.stringify(store.gameState)) as GameState;
    loaded.clubs["club-1"] = normalizeClubEconomics(loaded.clubs["club-1"], {});
    store = { ...store, gameState: loaded };
    actions.acceptMarketplaceBid("budget-bid-1");
    expect(store.gameState?.clubs["club-1"].scoutingBudget).toBe(0);
    expect(store.gameState?.finances?.reportSalesRevenue).toBe(500);
    expect(store.gameState?.finances?.reportListings[1].bids[0].status).toBe("pending");
  });

  it("allows three discounted copies on the original listing and an independent sale for a revised report", () => {
    const scout = createScout(CONFIG, new RNG("commercial-copies"));
    const opened = initializeFinances(scout, "independent", "normal");
    const listed = listReport(opened, "report-1", 500, false, undefined, 1, 1);
    const listing = listed.reportListings[0];
    const bids = ["one", "two", "three", "four"].map(id => bid(listing.id, id, id, 500));
    const upgrade = { ...bid(listing.id, "upgrade", "upgrade-buyer", 1500), isExclusiveUpgrade: true };
    const offered = { ...listed, reportListings: [{ ...listing, bids: [...bids, upgrade] }] };
    const exclusive = acceptExclusiveUpgrade(offered, listing.id, upgrade.id, 2, 1);
    expect(exclusive.reportListings[0]).toMatchObject({ isExclusive: true, status: "sold" });
    expect(exclusive.reportSalesRevenue).toBe(1500);

    const first = acceptBid(offered, listing.id, "one", 2, 1);
    expect(first.reportListings[0].bids[1].amount).toBe(325);
    expect(first.reportListings[0].bids.at(-1)?.status).toBe("declined");
    const stale = { ...first, reportListings: [{ ...first.reportListings[0], bids: [...first.reportListings[0].bids, { ...upgrade, id: "stale" }] }] };
    expect(acceptExclusiveUpgrade(stale, listing.id, "stale", 2, 1)).toBe(stale);
    expect(acceptBid(stale, listing.id, "stale", 2, 1)).toBe(stale);
    const second = acceptBid(first, listing.id, "two", 2, 1);
    expect(second.reportListings[0].bids[2].amount).toBe(200);
    const third = acceptBid(second, listing.id, "three", 2, 1);
    expect(third.reportSalesRevenue).toBe(500 + 325 + 200);
    expect(third.reportListings[0]).toMatchObject({ status: "sold", isExclusive: false });
    expect(third.reportListings[0].bids[3].status).toBe("declined");
    expect(acceptBid(third, listing.id, "four", 2, 1)).toBe(third);
    expect(listReport(third, "report-1", 500, true, undefined, 2, 1)).toBe(third);
    const withdrawn = withdrawListing(first, listing.id);
    expect(listReport(withdrawn, "report-1", 500, false, undefined, 2, 1)).toBe(withdrawn);

    const revised = listReport(third, "report-1-revision-2", 500, false, undefined, 3, 1);
    const revision = revised.reportListings.at(-1)!;
    const withRevisionBid = { ...revised, reportListings: revised.reportListings.map(item => item === revision
      ? { ...item, bids: [bid(item.id, "revision-buyer", "one", 600)] } : item) };
    expect(acceptBid(withRevisionBid, revision.id, "revision-buyer", 3, 1).reportSalesRevenue)
      .toBe(third.reportSalesRevenue + 600);
  });

  it("debits each buyer the actual copy price, reprices pending inbox offers and records matching delivery receipts", () => {
    const scout = createScout(CONFIG, new RNG("store-copy-prices"));
    const first = listReport(initializeFinances(scout, "independent", "normal"), "report-1", 1_000, false, undefined, 1, 1);
    const listing = first.reportListings[0];
    const bids = ["one", "two", "three", "four"].map(clubId => bid(listing.id, clubId, clubId, 1_000));
    let store = { gameState: {
      scout, finances: { ...first, reportListings: [{ ...listing, bids }] },
      clubs: Object.fromEntries(bids.map(bid => [bid.clubId, { id: bid.clubId, name: bid.clubId, scoutingBudget: 1_000 }])),
      reports: { "report-1": { id: "report-1", scoutId: scout.id, playerId: "one-player", submittedWeek: 1, submittedSeason: 1 } },
      inbox: bids.map(bid => ({ type: "marketplaceBid", relatedId: bid.id, actionRequired: true })),
      currentWeek: 2, currentSeason: 1,
    } } as unknown as GameStoreState;
    const set: SetState = partial => { store = { ...store, ...(typeof partial === "function" ? partial(store) : partial) }; };
    const actions = createFinanceActions(() => store, set);
    actions.acceptMarketplaceBid("one");
    expect(store.gameState?.inbox.find(message => message.relatedId === "two")?.body).toContain("£650");
    actions.acceptMarketplaceBid("two");
    actions.acceptMarketplaceBid("three");
    actions.acceptMarketplaceBid("four");
    expect(Object.values(store.gameState!.clubs).map(club => club.scoutingBudget)).toEqual([0, 350, 600, 1_000]);
    expect(Object.values(store.gameState!.reportDeliveries!).map(delivery => delivery.price)).toEqual([1_000, 650, 400]);
    expect(store.gameState!.finances!.reportSalesRevenue).toBe(2_050);
    expect(store.gameState!.inbox.find(message => message.relatedId === "four")?.actionRequired).toBe(false);
  });

  it("pays each buyer once and connects the first-report welcome bonus", () => {
    const scout = createScout(CONFIG, new RNG("marketplace-scout"));
    const opened = initializeFinances(scout, "independent", "normal");
    const listed = listReport(opened, "report-1", 500, false, undefined, 1, 1);
    const duplicate = listReport(listed, "report-1", 500, false, undefined, 1, 1);
    expect(duplicate).toBe(listed);

    const listingId = listed.reportListings[0].id;
    const firstBid = bid(listingId, "bid-1", "club-1", 500);
    const withBid = {
      ...listed,
      reportListings: [{ ...listed.reportListings[0], bids: [firstBid] }],
    };
    const sold = acceptBid(withBid, listingId, firstBid.id, 2, 1);

    expect(sold.balance - opened.balance).toBe(750);
    expect(sold.reportSalesRevenue).toBe(500);
    expect(sold.bonusRevenue).toBe(250);
    expect(sold.starterBonus.firstReportBonusUsed).toBe(true);
    expect(sold.transactions.filter((transaction) =>
      transaction.referenceId === `marketplace:${listingId}:buyer:club-1`
    )).toHaveLength(1);
    expect(sold.transactions.filter((transaction) =>
      transaction.referenceId?.startsWith("welcome:first-report:")
    )).toHaveLength(1);
    expect(acceptBid(sold, listingId, firstBid.id, 2, 1)).toBe(sold);

    const duplicateBuyerBid = bid(listingId, "bid-2", "club-1", 800);
    const withRepeatBuyer = {
      ...sold,
      reportListings: sold.reportListings.map((listing) =>
        listing.id === listingId
          ? { ...listing, bids: [...listing.bids, duplicateBuyerBid] }
          : listing
      ),
    };
    expect(acceptBid(withRepeatBuyer, listingId, duplicateBuyerBid.id, 3, 1))
      .toBe(withRepeatBuyer);
  });

  it("connects the first-placement welcome bonus without inflating placement revenue", () => {
    const scout = createScout(CONFIG, new RNG("placement-scout"));
    const opened = initializeFinances(scout, "independent", "normal");
    const paid = triggerPlacementFee(
      opened,
      1_000,
      "player-1",
      "club-1",
      50_000,
      0.02,
      5,
      1,
      "placement:player-1:club-1",
    );

    expect(paid.balance - opened.balance).toBe(1_250);
    expect(paid.placementFeeRevenue).toBe(1_000);
    expect(paid.bonusRevenue).toBe(250);
    expect(paid.starterBonus.firstPlacementBonusUsed).toBe(true);
    expect(triggerPlacementFee(
      paid,
      1_000,
      "player-1",
      "club-1",
      50_000,
      0.02,
      5,
      1,
      "placement:player-1:club-1",
    )).toBe(paid);
  });
});
