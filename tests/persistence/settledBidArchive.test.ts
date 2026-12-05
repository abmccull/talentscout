import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import golden from "../fixtures/saves/v5-save-record.json";
import type { Club, MarketplaceBid, ReportListing, ScoutReport } from "@/engine/core/types";
import { archiveSettledBids, listingBidCount, marketplaceBidId, readListingBids } from "@/engine/finance/settledBids";
import { initializeFinances } from "@/engine/finance/expenses";
import { acceptExclusiveUpgrade, listReport, processMarketplaceBids, reportSaleReceipt } from "@/engine/finance/reportMarketplace";
import { RNG } from "@/engine/rng";
import { compactLongCareerHistory } from "@/engine/world/saveRetention";
import { reportCirculation } from "@/engine/reports/reportCirculation";
import { loadGame, migrateSaveRecord, saveGame } from "@/lib/db";

const listingId = "listing_original_report_s2w3";
const normal: MarketplaceBid = {
  id: marketplaceBidId(listingId, "club_one", 2, 3), listingId, clubId: "club_one",
  status: "accepted", amount: 800, firstCopyAmount: 800, needMatchScore: 0, placedSeason: 2,
  placedWeek: 3, expirySeason: 2, expiryWeek: 5, bidReason: "A second reading at the trial",
};
const upgrade: MarketplaceBid = {
  id: marketplaceBidId(listingId, "club_two", 2, 3, true), listingId, clubId: "club_two",
  status: "declined", amount: 100, needMatchScore: 109, isExclusiveUpgrade: true,
  placedSeason: 2, placedWeek: 3, expirySeason: 2, expiryWeek: 6,
};
const closed: ReportListing = {
  id: listingId, reportId: "report_one", price: 800, isExclusive: false, status: "expired",
  listedWeek: 3, listedSeason: 2, biddingEndsSeason: 2, biddingEndsWeek: 6, bids: [normal, upgrade],
};

it("preserves every receipt, buyer and sale restriction through a season compaction and native reload", async () => {
  const old = migrateSaveRecord(golden).state;
  const finances = { ...initializeFinances(old.scout, "independent", "normal"), reportListings: [closed] };
  const state = { ...old, finances };
  const report = { id: closed.reportId, playerId: "prospect" } as ScoutReport;
  const compact = compactLongCareerHistory(state);
  const listing = compact.finances!.reportListings[0];
  expect(listing.settledBidArchive?.version).toBe(1);
  expect(listing.bids).toEqual([]);
  expect(listingBidCount(listing)).toBe(2);
  expect(readListingBids(listing)).toStrictEqual(closed.bids);
  expect(archiveSettledBids(listing)).toBe(listing);
  expect(compactLongCareerHistory(compact).finances).toBe(compact.finances);
  await saveGame(2, "Closed auction receipts", compact);
  const loaded = (await loadGame(2))!;
  expect(readListingBids(loaded.finances!.reportListings[0])).toStrictEqual(closed.bids);
  expect(reportCirculation(loaded, report)).toEqual(reportCirculation(state, report));
  expect(listReport(loaded.finances!, report.id, 800, false, undefined, 7, 2)).toBe(loaded.finances);
  expect(listReport(loaded.finances!, report.id, 800, true, undefined, 7, 2)).toBe(loaded.finances);
  expect(migrateSaveRecord({ ...golden, state }).state.finances!.reportListings[0].bids).toStrictEqual(closed.bids);
});

it("keeps live bids, unknown terms, mismatched IDs and explicit legacy values in their original form", () => {
  for (const listing of [
    { ...closed, status: "active" as const },
    { ...closed, bids: [{ ...normal, status: "pending" as const }] },
    { ...closed, bids: [{ ...normal, listingId: "original-source" }] },
    { ...closed, bids: [{ ...normal, id: "historic-receipt" }] },
    { ...closed, bids: [{ ...normal, originalCurrency: "EUR" }] },
    { ...closed, bids: [{ ...normal, bidReason: undefined }] },
  ]) expect(archiveSettledBids(listing)).toBe(listing);
  const explicit = { ...normal, bidReason: "", firstCopyAmount: 0, isExclusiveUpgrade: false };
  expect(readListingBids(archiveSettledBids({ ...closed, bids: [explicit] }))).toStrictEqual([explicit]);
});

it("resolves the actual exclusive payment date and amount after retention and reload", async () => {
  const state = migrateSaveRecord(golden).state;
  const finances = initializeFinances(state.scout, "independent", "normal");
  const offered = { ...finances, reportListings: [{ ...closed, status: "active" as const,
    bids: [{ ...normal, status: "pending" as const }, { ...upgrade, status: "pending" as const }] }] };
  const sold = acceptExclusiveUpgrade(offered, listingId, upgrade.id, 4, 2);
  expect(sold.reportListings[0]).toMatchObject({ status: "sold", isExclusive: true });
  const compact = compactLongCareerHistory({ ...state, finances: sold });
  await saveGame(3, "Paid exclusive upgrade", compact);
  const loaded = (await loadGame(3))!.finances!;
  expect(readListingBids(loaded.reportListings[0], "accepted")).toStrictEqual([
    { ...upgrade, status: "accepted" },
  ]);
  expect(reportSaleReceipt(loaded, listingId, upgrade.clubId)).toStrictEqual(
    reportSaleReceipt(sold, listingId, upgrade.clubId));
  expect(reportSaleReceipt(loaded, listingId, upgrade.clubId)).toMatchObject({ season: 2, week: 4, amount: upgrade.amount });
  expect(reportSaleReceipt(loaded, listingId, normal.clubId)).toBeUndefined();
  expect(listReport(loaded, closed.reportId, 500, false, undefined, 5, 2)).toBe(loaded);
});

it("keeps the first-bid guarantee spent when every previous offer expired without payment", () => {
  const state = migrateSaveRecord(golden).state;
  const finances = initializeFinances(state.scout, "independent", "normal");
  const open = listReport(finances, "fresh", 500, false, undefined, 1, 3);
  const historical = { ...closed, bids: [{ ...normal, status: "expired" as const }] };
  const club = { id: "near", name: "Near", shortName: "Near", leagueId: "league", reputation: 50,
    budget: 1000000, scoutingBudget: 10000, managerId: "manager", youthAcademyRating: 50,
    playerIds: [], scoutingPhilosophy: "academyFirst" } satisfies Club;
  const report = { id: "fresh", playerId: "unknown", submittedSeason: 3, submittedWeek: 1,
    qualityScore: 75, conviction: "recommend" } as ScoutReport;
  function newBids(history: ReportListing[]) {
    const rng = new RNG("first-bid-after-retention");
    rng.chance = () => false;
    const { finances: next } = processMarketplaceBids(rng, { ...open, reportListings: [...history, ...open.reportListings] },
      { near: club }, { fresh: report }, {}, state.scout, 2, 3);
    return next.reportListings.at(-1)!.bids;
  }
  expect(newBids([])).toHaveLength(1);
  expect(newBids([historical])).toHaveLength(0);
  expect(newBids([archiveSettledBids(historical)])).toHaveLength(0);
});

it("rejects future, invalid or ambiguous persisted archives", () => {
  const state = migrateSaveRecord(golden).state;
  const packed = archiveSettledBids(closed);
  const read = (overrides: object) => migrateSaveRecord({ ...golden, state: { ...state,
    finances: { ...initializeFinances(state.scout, "independent", "normal"), reportListings: [{ ...packed, ...overrides }] } } });
  expect(() => read({ settledBidArchive: { version: 2, rows: [] } })).toThrow(/newer/);
  expect(() => read({ settledBidArchive: { version: 1, rows: [["club", 800]] } })).toThrow(/archived report bids/);
  expect(() => read({ bids: [normal] })).toThrow(/archived report bids/);
  expect(() => migrateSaveRecord({ ...golden, state: { ...state,
    finances: { ...state.finances, reportListings: { invalid: true } } } })).toThrow(/expected array reportListings/);
});
