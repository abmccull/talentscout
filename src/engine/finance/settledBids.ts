import type { MarketplaceBid, ReportListing, SettledBidRow } from "../core/types/finance";

const settledStatuses = new Set(["accepted", "declined", "expired", "withdrawn"]);
const terminalListings = new Set(["sold", "expired", "withdrawn"]);
const bidFields = new Set(["id", "listingId", "clubId", "amount", "placedSeason", "placedWeek",
  "expirySeason", "expiryWeek", "status", "needMatchScore", "firstCopyAmount", "isExclusiveUpgrade", "bidReason"]);

export function marketplaceBidId(listingId: string, clubId: string, season: number, week: number, upgrade = false): string {
  return upgrade ? `bid_upgrade_${listingId}_${clubId}_${week}` : `bid_${listingId}_${clubId}_s${season}w${week}`;
}

function validRow(value: unknown): value is SettledBidRow {
  if (!Array.isArray(value) || value.length !== 11) return false;
  const [club, amount, season, week, expirySeason, expiryWeek, status, score, firstCopy, upgrade, reason] = value;
  return typeof club === "string" && club.length > 0 && Number.isFinite(amount)
    && [season, week, expirySeason, expiryWeek].every(date => Number.isSafeInteger(date) && date > 0)
    && settledStatuses.has(status) && Number.isFinite(score) && (firstCopy === null || Number.isFinite(firstCopy))
    && (upgrade === null || typeof upgrade === "boolean") && (reason === null || typeof reason === "string");
}

export function validSettledBidArchive(listing: ReportListing): boolean {
  const archive = listing.settledBidArchive;
  return archive === undefined || Boolean(archive && archive.version === 1
    && typeof listing.id === "string" && terminalListings.has(listing.status)
    && Array.isArray(listing.bids) && listing.bids.length === 0
    && Array.isArray(archive.rows) && archive.rows.length > 0 && archive.rows.every(validRow));
}

/** Keep raw legacy or extended receipts unless every original field can be reconstructed. */
export function archiveSettledBids(listing: ReportListing): ReportListing {
  if (!terminalListings.has(listing.status) || listing.settledBidArchive !== undefined || !listing.bids?.length) return listing;
  const rows: SettledBidRow[] = [];
  for (const bid of listing.bids) {
    if (!bid || bid.status === "pending" || bid.listingId !== listing.id
      || bid.id !== marketplaceBidId(listing.id, bid.clubId, bid.placedSeason, bid.placedWeek, bid.isExclusiveUpgrade)
      || Object.keys(bid).some(key => !bidFields.has(key))
      || ("firstCopyAmount" in bid && !Number.isFinite(bid.firstCopyAmount))
      || ("isExclusiveUpgrade" in bid && typeof bid.isExclusiveUpgrade !== "boolean")
      || ("bidReason" in bid && typeof bid.bidReason !== "string")) return listing;
    const row: SettledBidRow = [bid.clubId, bid.amount, bid.placedSeason, bid.placedWeek, bid.expirySeason,
      bid.expiryWeek, bid.status, bid.needMatchScore, bid.firstCopyAmount ?? null, bid.isExclusiveUpgrade ?? null, bid.bidReason ?? null];
    if (!validRow(row)) return listing;
    rows.push(row);
  }
  return { ...listing, bids: [], settledBidArchive: { version: 1, rows } };
}

export function listingBidCount(listing: ReportListing): number {
  return listing.settledBidArchive?.rows.length ?? listing.bids?.length ?? 0;
}

export function readListingBids(listing: ReportListing, withStatus?: MarketplaceBid["status"]): MarketplaceBid[] {
  if (!listing.settledBidArchive) {
    const bids = listing.bids ?? [];
    return withStatus ? bids.filter(bid => bid.status === withStatus) : bids;
  }
  const rows = listing.settledBidArchive.rows;
  return (withStatus ? rows.filter(row => row[6] === withStatus) : rows).map(([clubId, amount, placedSeason, placedWeek, expirySeason, expiryWeek,
    status, needMatchScore, firstCopyAmount, isExclusiveUpgrade, bidReason]) => ({
    id: marketplaceBidId(listing.id, clubId, placedSeason, placedWeek, isExclusiveUpgrade === true),
    listingId: listing.id, clubId, amount, placedSeason, placedWeek, expirySeason, expiryWeek, status, needMatchScore,
    ...(firstCopyAmount !== null ? { firstCopyAmount } : {}),
    ...(isExclusiveUpgrade !== null ? { isExclusiveUpgrade } : {}),
    ...(bidReason !== null ? { bidReason } : {}),
  }));
}
