import { isClubBlacklisted } from "../network/clubAccess";
import { isSubmissionAccuracy } from "../scout/accuracyHistory";
import { listingBidCount, marketplaceBidId, readListingBids } from "./settledBids";
/**
 * Report Marketplace — independent scouts list reports for sale. AI clubs
 * place bids over a three-week window, and the scout decides which to accept.
 *
 * All functions are pure: (state, rng) => newState.
 */

import { economicEventPriceFactor } from "../events/economicEvents";
import type { RNG } from "../rng/index";
import type {
  FinancialRecord,
  ReportListing,
  ScoutReport,
  Scout,
  Club,
  League,
  GameState,
  ClientRelationship,
  ConvictionLevel,
  MarketTemperature,
  MarketplaceBid,
  InboxMessage,
  Specialization,
  Player,
  Position,
  UnsignedYouth,
} from "../core/types";
import { isReachableClubForScout } from "../world/clubEligibility";
import {
  ensureClientRelationship,
  recordClientDelivery,
} from "./clientRelationships";
import { applyFirstReportBonus } from "./expenses";
import { applySpecBonus } from "./specializationIncome";
import {
  addGameWeeksWithSeasonLength,
  gameWeeksBetweenWithSeasonLength,
  isGameDateAtOrAfter,
  LEGACY_SEASON_LENGTH_WEEKS,
} from "../core/gameDate";
import { getPhilosophyPreferredAgeRange } from "../world/recruitmentIdentity";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Base price ranges by conviction level */
const BASE_PRICES: Record<ConvictionLevel, [number, number]> = {
  note: [100, 200],
  recommend: [200, 350],
  strongRecommend: [300, 500],
  tablePound: [400, 650],
};

/** Institutional agency clout multiplier from hired staff and upgraded offices. */
export function agencyInstitutionalScale(
  finances: Pick<FinancialRecord, "employees" | "office" | "satelliteOffices"> | undefined,
): number {
  if (!finances) return 0;
  const activeStaff = (finances.employees ?? []).filter((e) => !e.onLeave).length;
  const officeTierRank = finances.office?.tier === "hq" ? 3
    : finances.office?.tier === "professional" ? 2
    : finances.office?.tier === "small" ? 1
    : finances.office?.tier === "coworking" ? 0.5
    : 0;
  const satellites = (finances.satelliteOffices ?? []).length;
  return Math.min(0.75, activeStaff * 0.16 + officeTierRank * 0.12 + satellites * 0.10);
}

/** Procurement ceilings for a newly offered dossier at each established agency tier. */
function reportFeeLimit(
  tier: number | undefined,
  exclusive: boolean,
  finances?: Pick<FinancialRecord, "employees" | "office" | "satelliteOffices">,
): number {
  const base = [800, 1_000, 1_250, 1_500, 1_800][Math.max(0, Math.min(4, (tier ?? 1) - 1))] ?? 800;
  const scale = agencyInstitutionalScale(finances);
  const agencyBoost = exclusive ? 1 + scale : 1 + scale * 0.65;
  return Math.round(base * (exclusive ? 2 : 1) * agencyBoost);
}

/** Maximum fallback age for legacy listings without an explicit deadline. */
const MAX_LISTING_AGE_WEEKS = 4;
const COPY_PRICE_FACTORS = [1, 0.65, 0.4] as const;

function copyPrice(firstCopyAmount: number, previousBuyers: number): number {
  return Math.round(firstCopyAmount * (COPY_PRICE_FACTORS[previousBuyers] ?? 0));
}

/** Base probability per club per listing of generating a bid */
const BASE_BID_PROBABILITY = 0.065;

/** Legacy clubs derive a ring-fenced procurement budget until saves persist one. */
export function getClubScoutingBudget(club: Club): number {
  if (Number.isFinite(club.scoutingBudget)) {
    return Math.max(0, Math.round(club.scoutingBudget!));
  }
  return Math.max(
    750,
    Math.round(Math.min(club.budget * 0.08, 50_000)),
  );
}

function saleReferencePrefix(listingId: string): string {
  return `marketplace:${listingId}:buyer:`;
}

export function reportSaleReceipt(finances: FinancialRecord, listingId: string, clubId: string) {
  const referenceId = saleReferencePrefix(listingId) + clubId;
  return finances.transactions.find(transaction => transaction.referenceId === referenceId);
}

/** A club purchases a report version, regardless of how often it is listed. */
function getPreviousReportBuyerIds(finances: FinancialRecord, reportId: string): Set<string> {
  const buyers = new Set<string>();
  for (const work of finances.clientFieldwork ?? []) {
    if (work.status === "delivered" && work.reportId === reportId) buyers.add(work.clubId);
  }
  for (const listing of finances.reportListings) {
    if (listing.reportId !== reportId) continue;
    for (const bid of readListingBids(listing, "accepted")) buyers.add(bid.clubId);
    if (listing.status === "sold" && listing.buyerClubId) buyers.add(listing.buyerClubId);
    // Older records may retain the cash receipt without the accepted bid.
    const prefix = saleReferencePrefix(listing.id);
    for (const transaction of finances.transactions) {
      if (transaction.referenceId?.startsWith(prefix)) {
        buyers.add(transaction.referenceId.slice(prefix.length));
      }
    }
  }
  return buyers;
}

/** Priority multipliers for bid amounts */
const PRIORITY_MULTIPLIERS: Record<string, number> = {
  critical: 1.3,
  high: 1.15,
  medium: 1.0,
  low: 0.85,
};

/** Positions that are "adjacent" for need matching */
const ADJACENT_POSITIONS: Record<Position, Position[]> = {
  GK: [],
  CB: ["CDM"],
  LB: ["CB", "LW"],
  RB: ["CB", "RW"],
  CDM: ["CB", "CM"],
  CM: ["CDM", "CAM"],
  CAM: ["CM", "ST", "LW", "RW"],
  LW: ["LB", "CAM"],
  RW: ["RB", "CAM"],
  ST: ["CAM"],
};

// ---------------------------------------------------------------------------
// Accuracy helper
// ---------------------------------------------------------------------------

/**
 * Compute a scout's accuracy score from their recent prediction history.
 * Same formula as performancePulse.ts: 100 - |predictedCA - actualCA| * 2,
 * averaged over the last 20 verified comparisons. Returns 50 (neutral) when no data.
 */
function computeAccuracyScore(
  accuracyHistory: Scout["accuracyHistory"],
): number {
  const recent = (accuracyHistory ?? []).filter(isSubmissionAccuracy).slice(-20);
  if (recent.length === 0) return 50;
  return (
    recent.reduce((sum, a) => {
      const diff = Math.abs(a.predictedCA - a.actualCA);
      return sum + Math.max(0, 100 - diff * 2);
    }, 0) / recent.length
  );
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

/**
 * Calculate the suggested price for a report listing.
 *
 * Formula: BASE × quality × clubTier × exclusivity × urgency × reputation × specMatch
 */
export function calculateReportPrice(
  report: ScoutReport,
  scout: Scout,
  targetClub: Club | undefined,
  isExclusive: boolean,
  marketTemperature: MarketTemperature,
): number {
  const conviction = report.conviction;
  const [low, high] = BASE_PRICES[conviction];
  const base = (low + high) / 2;

  // Quality multiplier (0.5x to 1.5x based on report quality 0-100)
  const qualityMult = 0.5 + (report.qualityScore / 100);

  // Club tier multiplier (if targeted to a specific club)
  const clubTierMult = targetClub ? 0.5 + (targetClub.reputation / 100) : 1.0;

  // Exclusivity premium
  const exclusivityMult = isExclusive ? 2.0 : 1.0;

  // Market temperature urgency
  const urgencyMult: Record<MarketTemperature, number> = {
    cold: 0.7,
    normal: 1.0,
    hot: 1.3,
    deadline: 1.8,
  };
  const marketMult = urgencyMult[marketTemperature];

  // Reputation multiplier (0.8x to 1.4x)
  const repMult = 0.8 + (scout.reputation / 100) * 0.6;

  const price = Math.round(base * qualityMult * clubTierMult * exclusivityMult * marketMult * repMult);
  return Math.min(reportFeeLimit(scout.independentTier, isExclusive),
    Math.max(50, applySpecBonus(scout.primarySpecialization, "reportSales", price)));
}

/**
 * Estimate a price range for a report before submission.
 * Uses pre-submission data (conviction, quality preview score, scout reputation,
 * market temperature) to give the player pricing guidance while writing.
 */
export function estimateReportPriceRange(
  conviction: ConvictionLevel,
  qualityPreviewScore: number,
  scoutReputation: number,
  marketTemperature: MarketTemperature,
  specialization?: Specialization,
  independentTier?: number,
): {
  nonExclusive: number;
  exclusive: number;
  low: number;
  high: number;
  marketTemperature: MarketTemperature;
} {
  const [baseLow, baseHigh] = BASE_PRICES[conviction];
  const base = (baseLow + baseHigh) / 2;

  // Quality multiplier (0.5x to 1.5x based on quality 0-100)
  const qualityMult = 0.5 + (qualityPreviewScore / 100);

  // Market temperature urgency
  const urgencyMult: Record<MarketTemperature, number> = {
    cold: 0.7,
    normal: 1.0,
    hot: 1.3,
    deadline: 1.8,
  };
  const marketMult = urgencyMult[marketTemperature];

  // Reputation multiplier (0.8x to 1.4x)
  const repMult = 0.8 + (scoutReputation / 100) * 0.6;

  const rawPrice = Math.round(base * qualityMult * marketMult * repMult);
  const nonExclusive = Math.min(reportFeeLimit(independentTier, false),
    Math.max(50, specialization ? applySpecBonus(specialization, "reportSales", rawPrice) : rawPrice));
  const exclusive = Math.max(50, Math.round(nonExclusive * 2.0));

  // Range: ±20% to show variance from actual bids
  const low = Math.max(50, Math.round(nonExclusive * 0.8));
  const high = Math.min(reportFeeLimit(independentTier, true), Math.round(exclusive * 1.2));

  return { nonExclusive, exclusive, low, high, marketTemperature };
}

// ---------------------------------------------------------------------------
// Need matching
// ---------------------------------------------------------------------------

/**
 * Score how well a report matches a club's needs (0-110).
 * Uses roster gaps and report quality as proxy for directive matching.
 */
function calculateNeedMatchScore(
  report: ScoutReport,
  player: Player | undefined,
  club: Club,
  allPlayers: Record<string, Player>,
): number {
  let score = 0;

  // 1. Quality factor (0-30 pts)
  score += Math.round((report.qualityScore / 100) * 30);

  // 2. Conviction factor (0-20 pts)
  const convictionPts: Record<ConvictionLevel, number> = {
    note: 5,
    recommend: 10,
    strongRecommend: 16,
    tablePound: 20,
  };
  score += convictionPts[report.conviction];

  if (!player) return score;

  // 3. Position need (0-35 pts) — fewer players in that position = higher need
  const rosterPlayers = club.playerIds
    .map((id) => allPlayers[id])
    .filter(Boolean);
  const positionCount = rosterPlayers.filter(
    (p) => p.position === player.position,
  ).length;

  if (positionCount <= 1) {
    score += 35; // Critical need
  } else if (positionCount === 2) {
    score += 25;
  } else if (positionCount === 3) {
    score += 15;
  } else {
    // Check adjacent positions
    const adjacent = ADJACENT_POSITIONS[player.position] ?? [];
    const adjacentCount = rosterPlayers.filter((p) =>
      adjacent.includes(p.position),
    ).length;
    score += adjacentCount <= 2 ? 10 : 5;
  }

  // 4. Age fit uses the same doctrine window as briefs and tactical fit.
  const [minimumAge, maximumAge] = getPhilosophyPreferredAgeRange(
    club.scoutingPhilosophy,
  );
  const yearsOutside = player.age < minimumAge
    ? minimumAge - player.age
    : player.age > maximumAge
      ? player.age - maximumAge
      : 0;
  score += yearsOutside === 0 ? 15 : yearsOutside <= 2 ? 10 : 5;

  // 5. Budget-appropriate (0-10 pts)
  const repTier = club.reputation > 70 ? "top" : club.reputation > 40 ? "mid" : "low";
  const playerCA = report.perceivedCAStars ?? 0;
  if (
    (repTier === "top" && playerCA >= 3.0) ||
    (repTier === "mid" && playerCA >= 2.0 && playerCA <= 4.0) ||
    (repTier === "low" && playerCA >= 1.0 && playerCA <= 3.0)
  ) {
    score += 10;
  }

  return Math.min(110, score);
}

/**
 * Derive a priority string from need match score.
 */
function derivePriority(needMatchScore: number): string {
  if (needMatchScore >= 85) return "critical";
  if (needMatchScore >= 65) return "high";
  if (needMatchScore >= 45) return "medium";
  return "low";
}

// ---------------------------------------------------------------------------
// Listing management
// ---------------------------------------------------------------------------

/**
 * Create a new report listing on the marketplace.
 */
export function listReport(
  finances: FinancialRecord,
  reportId: string,
  price: number,
  isExclusive: boolean,
  targetClubId: string | undefined,
  week: number,
  season: number,
  caseId?: string,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): FinancialRecord {
  if (!Number.isFinite(price) || price < 50 || (targetClubId && isClubBlacklisted(finances, targetClubId))) return finances;
  const hasOpenListing = finances.reportListings.some((listing) =>
    listing.reportId === reportId && listing.status === "active"
  );
  const wasSoldExclusively = finances.reportListings.some((listing) =>
    listing.reportId === reportId && listing.isExclusive && listing.status === "sold"
  );
  if (hasOpenListing || wasSoldExclusively || getPreviousReportBuyerIds(finances, reportId).size > 0) {
    return finances;
  }

  const biddingEnds = addGameWeeksWithSeasonLength(
    { week, season },
    3,
    seasonLength,
  );
  const actionSequence = (finances.actionSequence ?? 0) + 1;
  const listing: ReportListing = {
    id: `listing_${reportId}_s${season}w${week}_a${actionSequence}`,
    reportId,
    caseId,
    price,
    isExclusive,
    targetClubId,
    status: "active",
    listedWeek: week,
    listedSeason: season,
    bids: [],
    biddingEndsWeek: biddingEnds.week,
    biddingEndsSeason: biddingEnds.season,
  };

  return {
    ...finances,
    actionSequence,
    reportListings: [...finances.reportListings, listing],
  };
}

/**
 * Withdraw an active listing from the marketplace.
 * Also withdraws all pending bids.
 */
export function withdrawListing(
  finances: FinancialRecord,
  listingId: string,
): FinancialRecord {
  return {
    ...finances,
    reportListings: finances.reportListings.map((l) =>
      l.id === listingId && l.status === "active"
        ? {
            ...l,
            status: l.buyerClubId || l.bids.some(bid => bid.status === "accepted") ? "sold" as const : "withdrawn" as const,
            bids: l.bids.map((b) =>
              b.status === "pending" ? { ...b, status: "withdrawn" as const } : b,
            ),
          }
        : l,
    ),
  };
}

/**
 * Expire listings older than MAX_LISTING_AGE_WEEKS.
 * Also expires all pending bids on expired listings.
 */
export function expireOldListings(
  finances: FinancialRecord,
  currentWeek: number,
  currentSeason: number,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): FinancialRecord {
  const updated = finances.reportListings.map((listing) => {
    if (listing.status !== "active") return listing;

    // Calculate age against the canonical competition calendar, including
    // cross-season listings.
    const age = gameWeeksBetweenWithSeasonLength(
      { week: listing.listedWeek, season: listing.listedSeason },
      { week: currentWeek, season: currentSeason },
      seasonLength,
    );

    const reachedDeadline = Number.isInteger(listing.biddingEndsWeek)
      && Number.isInteger(listing.biddingEndsSeason)
      && isGameDateAtOrAfter(
        { week: currentWeek, season: currentSeason },
        { week: listing.biddingEndsWeek, season: listing.biddingEndsSeason },
      );
    if (reachedDeadline || age >= MAX_LISTING_AGE_WEEKS) {
      return {
        ...listing,
        status: listing.buyerClubId || listing.bids.some(bid => bid.status === "accepted") ? "sold" as const : "expired" as const,
        bids: listing.bids.map((b) =>
          b.status === "pending" ? { ...b, status: "expired" as const } : b,
        ),
      };
    }
    return listing;
  });

  return { ...finances, reportListings: updated };
}

// ---------------------------------------------------------------------------
// Bidding system
// ---------------------------------------------------------------------------

/**
 * Generate bids for a single listing from interested clubs.
 */
function generateBidsForListing(
  rng: RNG,
  listing: ReportListing,
  report: ScoutReport,
  clubs: Record<string, Club>,
  players: Record<string, Player>,
  scout: Scout,
  week: number,
  season: number,
  clientRelationships: ClientRelationship[],
  previousBuyerIds: ReadonlySet<string>,
  guaranteeBid: boolean = false,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
  marketContext: {
    valueMultiplier: number;
    demandMultiplier: number;
  } = { valueMultiplier: 1, demandMultiplier: 1 },
  marketTemperature: MarketTemperature = "normal",
  exclusiveAudience?: { targetClubId?: string; restriction?: string },
  finances?: Pick<FinancialRecord, "employees" | "office" | "satelliteOffices">,
): { bids: MarketplaceBid[]; inboxMessages: InboxMessage[] } {
  const newBids: MarketplaceBid[] = [];
  const messages: InboxMessage[] = [];

  const player = players[report.playerId];

  // Accuracy premium — same for all clubs on this listing (0.90x to 1.15x)
  const accuracyScore = computeAccuracyScore(scout.accuracyHistory);
  const accuracyMult = 0.85 + (accuracyScore / 100) * 0.35;

  // Determine candidate clubs
  const candidateClubs = listing.targetClubId
    ? [clubs[listing.targetClubId]].filter(Boolean) as Club[]
    : Object.values(clubs);
  const scoredCandidates = candidateClubs.filter((club) =>
    !previousBuyerIds.has(club.id) && getClubScoutingBudget(club) >= 50
  ).map((club) => ({
    club,
    needMatchScore: calculateNeedMatchScore(report, player, club, players),
  }));
  const guaranteedClubId = guaranteeBid && listing.bids.length === 0
    ? scoredCandidates.reduce<{ clubId: string | null; score: number }>(
        (best, candidate) => candidate.needMatchScore > best.score
          ? { clubId: candidate.club.id, score: candidate.needMatchScore }
          : best,
        { clubId: null, score: Number.NEGATIVE_INFINITY },
      ).clubId
    : null;

  // Listing age factor: week 1 bids are less likely
  const listingAge = gameWeeksBetweenWithSeasonLength(
    { week: listing.listedWeek, season: listing.listedSeason },
    { week, season },
    seasonLength,
  );
  const listingAgeFactor = listingAge <= 1 ? 0.7 : 1.0;

  for (const { club, needMatchScore } of scoredCandidates) {
    if (previousBuyerIds.has(club.id)) continue;
    // The onboarding guarantee is intentionally one clear decision, not an
    // inbox flood. Normal probabilistic competition resumes next week.
    if (guaranteedClubId && club.id !== guaranteedClubId) continue;

    // Skip if club already has a pending bid on this listing
    const hasPending = listing.bids.some(
      (b) => b.clubId === club.id && b.status === "pending",
    );
    if (hasPending) continue;

    const isGuaranteedFirstBid = club.id === guaranteedClubId;

    // Only bid if score > 40
    if (needMatchScore <= 40 && !isGuaranteedFirstBid) continue;

    // Bid probability
    const availableScoutingBudget = getClubScoutingBudget(club);
    // The seller can negotiate below fair value, but an inflated ask cannot
    // increase a club's valuation or hide a sensible onboarding counteroffer.
    const assessedValue = calculateReportPrice(report, scout, club, listing.isExclusive, marketTemperature);
    const negotiationBase = Math.min(listing.price, assessedValue);
    const affordability = Math.min(1, availableScoutingBudget / (negotiationBase * 5));
    const scoutRep = Math.max(0.1, scout.reputation / 100);
    const marketTemp = scout.careerPath === "independent"
      ? ({ hot: 1.3, normal: 1.0, cold: 0.7, deadline: 1.5 } as Record<MarketTemperature, number>)[marketTemperature]
      : 1.0;

    const existingRel = clientRelationships.find((cr) => cr.clubId === club.id);
    const saturationFactor = existingRel && existingRel.totalReportsDelivered >= 6
      ? 0.5
      : existingRel && existingRel.totalReportsDelivered >= 3
        ? 0.72
        : 1.0;

    const agencyScale = agencyInstitutionalScale(finances);
    const probability =
      BASE_BID_PROBABILITY *
      (needMatchScore / 110) *
      affordability *
      scoutRep *
      marketTemp *
      listingAgeFactor *
      saturationFactor *
      marketContext.demandMultiplier *
      (1 + agencyScale * 0.75);

    if (!isGuaranteedFirstBid && !rng.chance(Math.min(0.6, probability))) continue;

    // Calculate bid amount
    const priority = derivePriority(needMatchScore);
    const priorityMult = PRIORITY_MULTIPLIERS[priority] ?? 1.0;
    const needMult = 0.7 + (needMatchScore / 110) * 0.6; // 0.7-1.3
    const budgetMult = 0.8 + Math.min(0.4, (availableScoutingBudget / 50_000) * 0.4); // 0.8-1.2
    const competitionMult = 1.0 + listing.bids.filter((b) => b.status === "pending").length * 0.1;
    const noise = 1.0 + rng.gaussian(0, 0.08);

    // Repeat buyer premium — clubs with purchase history pay more (1.00x to 1.20x)
    const relationship = clientRelationships.find((cr) => cr.clubId === club.id);
    const reportsDelivered = relationship?.totalReportsDelivered ?? 0;
    const repeatBuyerMult = 1.0 + Math.min(10, reportsDelivered) * 0.03;

    let amount = Math.round(
      negotiationBase * needMult * budgetMult * priorityMult * competitionMult
      * repeatBuyerMult * accuracyMult * noise * marketContext.valueMultiplier
      * (1 + agencyScale * 0.55),
    );
    // Preserve the existing bargaining range, anchored to report quality,
    // reputation, club level and market demand rather than an arbitrary ask.
    const reservationValue = Math.min(availableScoutingBudget, reportFeeLimit(scout.independentTier, listing.isExclusive, finances),
      Math.round(assessedValue * 2.5 * (1 + agencyScale * 0.5) * marketContext.valueMultiplier));
    amount = Math.max(
      Math.round(negotiationBase * 0.6 * marketContext.valueMultiplier),
      Math.min(reservationValue, Math.round(negotiationBase * 2.5 * (1 + agencyScale * 0.5) * marketContext.valueMultiplier), amount),
    );
    amount = Math.min(reservationValue, isGuaranteedFirstBid ? Math.max(50, amount) : amount);
    if (amount < 50) continue;
    const firstCopyAmount = amount;
    amount = copyPrice(firstCopyAmount, previousBuyerIds.size);
    if (amount <= 0) continue;

    const bidDurationWeeks = rng.nextInt(2, 3);
    const bidExpiry = addGameWeeksWithSeasonLength(
      { week, season },
      bidDurationWeeks,
      seasonLength,
    );

    // Derive human-readable bid reason
    const positionCount = player
      ? club.playerIds.reduce(
          (count, pid) => count + (players[pid]?.position === player.position ? 1 : 0),
          0,
        )
      : 3;
    const positionNeed = positionCount <= 1 ? "critical" : positionCount === 2 ? "high" : "moderate";
    const reasons: string[] = [];
    reasons.push(`${positionNeed} need at ${player?.position ?? "?"}`);
    if (repeatBuyerMult > 1.0) reasons.push(`repeat buyer (${reportsDelivered} prior)`);
    if (accuracyMult > 1.05) reasons.push(`accuracy premium`);
    if (competitionMult > 1.0) reasons.push(`${listing.bids.filter((b) => b.status === "pending").length} competing bids`);
    if (marketContext.valueMultiplier > 1.01) reasons.push("strong seasonal demand");
    if (marketContext.valueMultiplier < 0.99) reasons.push("cautious seasonal market");
    if (listing.price > assessedValue) reasons.push("asking price exceeds assessed report value");
    const bidReason = reasons.join(" · ");

    const bid: MarketplaceBid = {
      id: marketplaceBidId(listing.id, club.id, season, week),
      listingId: listing.id,
      clubId: club.id,
      amount,
      firstCopyAmount,
      placedWeek: week,
      placedSeason: season,
      expiryWeek: bidExpiry.week,
      expirySeason: bidExpiry.season,
      status: "pending",
      needMatchScore,
      bidReason,
    };

    newBids.push(bid);

    // Inbox notification
    const interestLevel = needMatchScore >= 80 ? "very interested" : needMatchScore >= 60 ? "interested" : "cautiously interested";
    messages.push({
      id: `inbox_bid_${bid.id}`,
      week,
      season,
      type: "marketplaceBid",
      title: `Bid from ${club.name}`,
      body: `${club.name} has ${amount < listing.price ? "made a counteroffer" : "placed a bid"} of £${amount.toLocaleString()} on your report.\nThey have a ${positionNeed} need at ${player?.position ?? "this position"} and appear ${interestLevel}.\nThe bid expires in ${bidDurationWeeks} week${bidDurationWeeks > 1 ? "s" : ""}.`,
      read: false,
      actionRequired: true,
      relatedId: bid.id,
      relatedEntityType: "bid",
    });
  }

  // --- Exclusive upgrade bids ---
  // For non-exclusive listings with visible competition, high-need clubs
  // may offer a premium to convert the listing to exclusive.
  if (!listing.isExclusive) {
    const acceptedBids = listing.bids.filter((b) => b.status === "accepted").length;
    const pendingBids = listing.bids.filter((b) => b.status === "pending").length + newBids.length;
    const hasCompetition = acceptedBids === 0 && previousBuyerIds.size === 0 && pendingBids >= 2;

    if (hasCompetition && !exclusiveAudience?.restriction) {
      for (const club of candidateClubs) {
        if (exclusiveAudience?.targetClubId && exclusiveAudience.targetClubId !== club.id) continue;
        if (previousBuyerIds.has(club.id)) continue;
        // Skip if club already has a pending bid (including upgrade bids)
        const hasPending = [...listing.bids, ...newBids].some(
          (b) => b.clubId === club.id && b.status === "pending",
        );
        if (hasPending) continue;

        const needMatchScore = calculateNeedMatchScore(report, player, club, players);
        if (needMatchScore < 70) continue;

        // 8% base chance
        if (!rng.chance(Math.min(0.16, 0.08 * marketContext.demandMultiplier))) continue;

        // Preserve the 2-3x exclusivity premium on independently assessed
        // nonexclusive value; raising the listing ask cannot raise this ceiling.
        const upgradeMult = 2.0 + rng.next(); // 2.0 - 3.0
        const assessedValue = calculateReportPrice(report, scout, club, false, marketTemperature);
        const upgradeAmount = Math.min(getClubScoutingBudget(club), reportFeeLimit(scout.independentTier, true, finances), Math.round(
          Math.min(listing.price, assessedValue) * upgradeMult * marketContext.valueMultiplier,
        ));
        if (upgradeAmount < 50) continue;
        const bidDurationWeeks = rng.nextInt(2, 3);
        const bidExpiry = addGameWeeksWithSeasonLength(
          { week, season },
          bidDurationWeeks,
          seasonLength,
        );

        const upgradeBid: MarketplaceBid = {
          id: marketplaceBidId(listing.id, club.id, season, week, true),
          listingId: listing.id,
          clubId: club.id,
          amount: upgradeAmount,
          placedWeek: week,
          placedSeason: season,
          expiryWeek: bidExpiry.week,
          expirySeason: bidExpiry.season,
          status: "pending",
          needMatchScore,
          isExclusiveUpgrade: true,
        };

        newBids.push(upgradeBid);
        messages.push({
          id: `inbox_bid_${upgradeBid.id}`,
          week,
          season,
          type: "marketplaceBid",
          title: `Exclusive Upgrade Offer from ${club.name}`,
          body: `${club.name} is offering £${upgradeAmount.toLocaleString()} to convert your listing to exclusive — they don't want competitors getting the same intel. Accepting will decline all other pending bids.`,
          read: false,
          actionRequired: true,
          relatedId: upgradeBid.id,
          relatedEntityType: "bid",
        });
      }
    }
  }

  return { bids: newBids, inboxMessages: messages };
}

/**
 * Process marketplace bids for one week. Replaces processMarketplaceSales.
 * AI clubs evaluate active listings and place bids. Expired bids are cleaned up.
 */
export function processMarketplaceBids(
  rng: RNG,
  finances: FinancialRecord,
  clubs: Record<string, Club>,
  reports: Record<string, ScoutReport>,
  players: Record<string, Player>,
  scout: Scout,
  week: number,
  season: number,
  unsignedYouth: Record<string, UnsignedYouth> = {},
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
  marketContext: {
    valueMultiplier: number;
    demandMultiplier: number;
  } = { valueMultiplier: 1, demandMultiplier: 1 },
  audienceFor?: (report: ScoutReport, targetId: string | undefined, exclusive: boolean) => { targetClubId?: string; restriction?: string },
  reachability?: {
    leagues?: Record<string, League>;
    regionalKnowledge?: GameState["regionalKnowledge"];
  },
): { finances: FinancialRecord; inboxMessages: InboxMessage[] } {
  let updatedFinances = finances;
  const allInboxMessages: InboxMessage[] = [];
  const marketplacePlayers: Record<string, Player> = { ...players };
  for (const youth of Object.values(unsignedYouth)) {
    marketplacePlayers[youth.player.id] = youth.player;
  }

  const activeListings = updatedFinances.reportListings.filter(
    (l) => l.status === "active",
  );

  // The first completed marketplace loop is a critical onboarding payoff.
  // Preserve normal market randomness after the player has seen any bid, but
  // guarantee that their first valid listing receives feedback from the club
  // with the strongest squad need instead of silently expiring.
  let firstBidGuaranteeAvailable =
    updatedFinances.reportSalesRevenue === 0 &&
    updatedFinances.reportListings.every((listing) => listingBidCount(listing) === 0);

  if (activeListings.length === 0) return { finances: updatedFinances, inboxMessages: [] };

  const nonBlacklistedBuyers = updatedFinances.blacklistedClubs?.length
    ? Object.fromEntries(Object.entries(clubs).filter(([id]) => !isClubBlacklisted(updatedFinances, id))) : clubs;
  const openMarketBuyers = reachability?.leagues && Object.keys(reachability.leagues).length > 0
    ? Object.fromEntries(
        Object.entries(nonBlacklistedBuyers).filter(([, club]) =>
          isReachableClubForScout(club, {
            scout,
            leagues: reachability.leagues,
            regionalKnowledge: reachability.regionalKnowledge,
            context: "marketplace",
          })),
      )
    : nonBlacklistedBuyers;
  for (const listing of activeListings) {
    const report = reports[listing.reportId];
    if (!report || report.recommendedAction === "pass") continue;
    if (isGameDateAtOrAfter(
      { week, season },
      { week: listing.biddingEndsWeek, season: listing.biddingEndsSeason },
    )) continue;

    const audience = audienceFor?.(report, listing.targetClubId, listing.isExclusive);
    const exclusiveAudience = listing.isExclusive ? audience : audienceFor?.(report, listing.targetClubId, true);
    const offerListing = audience?.targetClubId ? { ...listing, targetClubId: audience.targetClubId } : listing;
    const buyersForListing = offerListing.targetClubId ? nonBlacklistedBuyers : openMarketBuyers;
    const { bids: newBids, inboxMessages } = audience?.restriction ? { bids: [], inboxMessages: [] } : generateBidsForListing(
      rng, offerListing, report, buyersForListing, marketplacePlayers, scout, week, season,
      updatedFinances.clientRelationships,
      getPreviousReportBuyerIds(updatedFinances, listing.reportId),
      firstBidGuaranteeAvailable,
      seasonLength,
      { ...marketContext, valueMultiplier: marketContext.valueMultiplier * economicEventPriceFactor(updatedFinances) },
      updatedFinances.marketTemperature,
      exclusiveAudience,
      updatedFinances,
    );

    if (newBids.length > 0) {
      firstBidGuaranteeAvailable = false;
      updatedFinances = {
        ...updatedFinances,
        reportListings: updatedFinances.reportListings.map((l) =>
          l.id === listing.id
            ? { ...l, bids: [...l.bids, ...newBids] }
            : l,
        ),
      };
      allInboxMessages.push(...inboxMessages);
    }

    // Expire old bids
    updatedFinances = {
      ...updatedFinances,
      reportListings: updatedFinances.reportListings.map((l) => {
        if (l.id !== listing.id) return l;
        let changed = false;
        const updatedBids = l.bids.map((b) => {
          const rights = b.isExclusiveUpgrade ? exclusiveAudience : audience;
          if (b.status === "pending" && (isClubBlacklisted(updatedFinances, b.clubId) || rights?.restriction || (rights?.targetClubId && rights.targetClubId !== b.clubId))) {
            changed = true;
            return { ...b, status: "declined" as const };
          }
          if (
            b.status === "pending"
            && isGameDateAtOrAfter(
              { week, season },
              { week: b.expiryWeek, season: b.expirySeason },
            )
          ) {
            changed = true;
            allInboxMessages.push({
              id: `inbox_bid_expired_${b.id}`,
              week,
              season,
              type: "marketplaceBid",
              title: `Bid Expired`,
              body: `The bid of £${b.amount.toLocaleString()} from ${clubs[b.clubId]?.name ?? "a club"} has expired.`,
              read: false,
              actionRequired: false,
              relatedId: b.id,
              relatedEntityType: "bid",
            });
            return { ...b, status: "expired" as const };
          }
          return b;
        });
        return changed ? { ...l, bids: updatedBids } : l;
      }),
    };
  }

  return { finances: updatedFinances, inboxMessages: allInboxMessages };
}

// ---------------------------------------------------------------------------
// Bid actions
// ---------------------------------------------------------------------------

/**
 * Accept a bid on a listing.
 */
export function acceptBid(
  finances: FinancialRecord,
  listingId: string,
  bidId: string,
  week: number,
  season: number,
): FinancialRecord {
  const listing = finances.reportListings.find((l) => l.id === listingId);
  if (!listing || listing.status !== "active") return finances;

  const bid = listing.bids.find((b) => b.id === bidId);
  if (!bid || bid.status !== "pending" || isClubBlacklisted(finances, bid.clubId)) return finances;
  const today = { week, season };
  if (isGameDateAtOrAfter(today, { week: bid.expiryWeek, season: bid.expirySeason })
    || isGameDateAtOrAfter(today, { week: listing.biddingEndsWeek, season: listing.biddingEndsSeason })) return finances;
  const buyers = getPreviousReportBuyerIds(finances, listing.reportId);
  const exclusive = listing.isExclusive || !!bid.isExclusiveUpgrade;
  if (buyers.has(bid.clubId) || buyers.size >= COPY_PRICE_FACTORS.length || (exclusive && buyers.size > 0)) {
    return finances;
  }
  const amount = copyPrice(bid.firstCopyAmount ?? bid.amount, buyers.size);
  if (!Number.isSafeInteger(amount) || amount <= 0) return finances;
  const closed = exclusive || buyers.size + 1 === COPY_PRICE_FACTORS.length;

  let updated = completeSale(finances, listingId, bid.clubId, amount, week, season);

  // Wire to client relationship system
  updated = ensureClientRelationship(updated, bid.clubId, week, season);
  updated = recordClientDelivery(updated, bid.clubId, amount, week, season);

  // Update bid statuses
  updated = {
    ...updated,
    reportListings: updated.reportListings.map((l) => {
      if (l.id !== listingId) return l;
      return {
        ...l,
        isExclusive: exclusive,
        status: closed ? "sold" as const : l.status,
        bids: l.bids.map((b) => {
          if (b.id === bidId) return { ...b, amount, status: "accepted" as const };
          if (b.status !== "pending") return b;
          if (closed || b.isExclusiveUpgrade || b.clubId === bid.clubId) return { ...b, status: "declined" as const };
          const firstCopyAmount = b.firstCopyAmount ?? b.amount;
          return { ...b, firstCopyAmount, amount: copyPrice(firstCopyAmount, buyers.size + 1) };
        }),
      };
    }),
  };

  return updated;
}

/**
 * Decline a bid on a listing.
 */
export function declineBid(
  finances: FinancialRecord,
  listingId: string,
  bidId: string,
): FinancialRecord {
  return {
    ...finances,
    reportListings: finances.reportListings.map((l) =>
      l.id === listingId
        ? {
            ...l,
            bids: l.bids.map((b) =>
              b.id === bidId && b.status === "pending"
                ? { ...b, status: "declined" as const }
                : b,
            ),
          }
        : l,
    ),
  };
}

/**
 * Accept an exclusive upgrade bid. Records the sale revenue, converts
 * the listing to exclusive, marks it as sold, and declines all other
 * pending bids. The first sale ends eligibility for an exclusive offer.
 */
export function acceptExclusiveUpgrade(
  finances: FinancialRecord,
  listingId: string,
  bidId: string,
  week: number,
  season: number,
): FinancialRecord {
  const listing = finances.reportListings.find((l) => l.id === listingId);
  if (!listing?.bids.some(bid => bid.id === bidId && bid.isExclusiveUpgrade)) return finances;
  return acceptBid(finances, listingId, bidId, week, season);
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function completeSale(
  finances: FinancialRecord,
  listingId: string,
  buyerClubId: string,
  salePrice: number,
  week: number,
  season: number,
): FinancialRecord {
  const listing = finances.reportListings.find((l) => l.id === listingId);
  if (!listing) return finances;
  const referenceId = saleReferencePrefix(listingId) + buyerClubId;
  if (reportSaleReceipt(finances, listingId, buyerClubId)) {
    return finances;
  }

  const sold: FinancialRecord = {
    ...finances,
    balance: finances.balance + salePrice,
    reportSalesRevenue: finances.reportSalesRevenue + salePrice,
    reportListings: finances.reportListings.map((l) =>
      l.id === listingId
        ? { ...l, buyerClubId }
        : l,
    ),
    transactions: [
      ...finances.transactions,
      {
        week,
        season,
        amount: salePrice,
        description: `Report sold to club`,
        referenceId,
        category: "clientRevenue",
        counterpartyId: buyerClubId,
      },
    ],
  };
  return applyFirstReportBonus(sold, salePrice, week, season);
}
