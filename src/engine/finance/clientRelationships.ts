import { canIntroduceAtClub, isClubBlacklisted } from "../network/clubAccess";
/**
 * Client relationship management — satisfaction tracking, pitching, negotiation.
 */

import { economicEventPriceFactor } from "../events/economicEvents";
import type { RNG } from "../rng/index";
import type {
  FinancialRecord,
  GameState,
  ScoutReport,
  ClientRelationship,
  RetainerContract,
  Scout,
  Club,
  Contact,
  GameDate,
  Player,
  PitchResult,
} from "../core/types";
import {
  addGameWeeksWithSeasonLength,
  gameWeeksBetweenWithSeasonLength,
  isGameDateAtOrAfter,
  LEGACY_SEASON_LENGTH_WEEKS,
} from "../core/gameDate";
import { buildYouthRetainerBrief } from "./retainerBriefs";
import { isFiledPrivatePass } from "../reports/reportAccountability";
import { backingReportEvidenceAllowed } from "./backingEvidenceRights";
import { MAX_RETAINERS_BY_TIER } from "./agencyCapacity";

export const CLIENT_PITCH_COST = 25;
export const CLIENT_PITCH_FATIGUE = 4;
export const SHOWCASE_MIN_QUALITY = 65;

export function selectShowcaseReport(state: GameState, clubId: string): ScoutReport | undefined {
  const date = { season: state.currentSeason, week: state.currentWeek };
  return Object.values(state.reports ?? {}).filter(report =>
    report.scoutId === state.scout.id && report.qualityScore >= SHOWCASE_MIN_QUALITY
    && !report.staffVacancySource && !isFiledPrivatePass(report)
    && isGameDateAtOrAfter(date, { season: report.submittedSeason, week: report.submittedWeek })
  ).sort((a, b) => b.qualityScore - a.qualityScore || a.id.localeCompare(b.id))
    .find(report => backingReportEvidenceAllowed(state, report, clubId));
}

// ---------------------------------------------------------------------------
// Satisfaction helpers
// ---------------------------------------------------------------------------

/**
 * Apply a satisfaction delta to a specific club's relationship record.
 * Clamps result to [0, 100].
 */
export function updateClientSatisfaction(
  finances: FinancialRecord,
  clubId: string,
  delta: number,
): FinancialRecord {
  const updated = finances.clientRelationships.map((cr) =>
    cr.clubId === clubId
      ? { ...cr, satisfaction: Math.max(0, Math.min(100, cr.satisfaction + delta)) }
      : cr,
  );
  return { ...finances, clientRelationships: updated };
}

// ---------------------------------------------------------------------------
// Weekly processing
// ---------------------------------------------------------------------------

/**
 * Process client relationships for one week.
 * - Decays satisfaction for clients with no recent interaction.
 * - Transitions status: active → cooling when satisfaction drops below 30.
 * - Transitions status: cooling → lost when satisfaction drops below 20.
 * - Increments tenure for all relationships.
 */
export function processClientRelationshipWeek(
  rng: RNG,
  finances: FinancialRecord,
  week: number,
  season: number,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
): FinancialRecord {
  const updated = finances.clientRelationships.map((cr) => {
    const weeksSinceInteraction = gameWeeksBetweenWithSeasonLength(
      {
        season: cr.lastInteractionSeason,
        week: cr.lastInteractionWeek,
      },
      { season, week },
      seasonLength,
    );

    let sat = cr.satisfaction;
    let status = cr.status;

    // Decay satisfaction if no recent interaction
    if (weeksSinceInteraction > 4 && sat > 50) {
      sat -= 1;
    }

    // Status transitions
    if (status === "active" && sat < 30) {
      status = "cooling";
    }
    if (status === "cooling" && sat < 20) {
      status = "lost";
    }

    return { ...cr, satisfaction: sat, status, tenureWeeks: cr.tenureWeeks + 1 };
  });

  return { ...finances, clientRelationships: updated };
}

// ---------------------------------------------------------------------------
// Pitching
// ---------------------------------------------------------------------------

/**
 * Attempt to pitch services to a club and generate a retainer offer on success.
 *
 * Base success rates:
 *  - coldCall:  12%
 *  - referral:  35%
 *  - showcase:  25%
 *
 * Modifiers: scout reputation, RM employee quality, existing relationship satisfaction.
 */
export function pitchToClub(
  rng: RNG,
  scout: Scout,
  finances: FinancialRecord,
  club: Club,
  pitchType: "coldCall" | "referral" | "showcase",
  context: { date: GameDate; seasonLength: number; contacts: Record<string, Contact>; players: Record<string, Player>; gameState?: GameState },
): PitchResult & { finances: FinancialRecord } {
  const { date, seasonLength, contacts, players } = context;
  const refused = (message: string) => ({ success: false, finances, message });
  if (scout.careerPath !== "independent" || finances.careerPath !== "independent") {
    return refused("Only independent scouts can pitch for retainer work.");
  }
  if (isClubBlacklisted(finances, club.id)) return refused(`${club.name} is no longer accepting pitches from you.`);
  const independentTier = scout.independentTier ?? 1;
  const currentClients = finances.retainerContracts.filter(contract => contract.status !== "cancelled");
  if (currentClients.length + finances.pendingRetainerOffers.length >= MAX_RETAINERS_BY_TIER[independentTier]) {
    return refused("Your independent tier has no room for another retainer.");
  }
  const recentPitches = (finances.clientPitchHistory ?? []).filter(pitch => !isGameDateAtOrAfter(date, pitch.eligibleAt));
  if (recentPitches.some(pitch => pitch.clubId === club.id)) return refused("Wait six weeks before pitching to this club again.");
  if (recentPitches.filter(pitch => pitch.pitchedAt.week === date.week && pitch.pitchedAt.season === date.season).length >= 2) {
    return refused("You have already made two pitches this week.");
  }
  if (pitchType === "referral" && !Object.values(contacts).some(contact =>
    canIntroduceAtClub(contact, club, date)
  )) return refused("A referral requires an active contact at the selected club.");
  if (scout.fatigue > 100 - CLIENT_PITCH_FATIGUE) return refused("Rest before taking on another client pitch.");
  const showcase = pitchType === "showcase" && context.gameState
    ? selectShowcaseReport(context.gameState, club.id) : undefined;
  if (pitchType === "showcase" && !showcase) {
    return refused(`Showcase requires one of your completed reports with quality ${SHOWCASE_MIN_QUALITY}+ that you can share with this club.`);
  }
  if (finances.balance < CLIENT_PITCH_COST) return refused(`A pitch costs £${CLIENT_PITCH_COST}.`);
  const alreadyRetained = finances.retainerContracts.some(
    (contract) => contract.clubId === club.id && contract.status === "active",
  ) || finances.pendingRetainerOffers.some(
    (contract) => contract.clubId === club.id,
  );
  if (alreadyRetained) {
    return refused(`${club.name} already has an active or pending retainer relationship.`);
  }
  const actionSequence = (finances.actionSequence ?? 0) + 1;
  const charged: FinancialRecord = {
    ...finances,
    actionSequence,
    balance: finances.balance - CLIENT_PITCH_COST,
    clientPitchHistory: [...recentPitches, {
      clubId: club.id, pitchedAt: date, eligibleAt: addGameWeeksWithSeasonLength(date, 6, seasonLength),
      ...(showcase && { evidenceId: showcase.id }),
    }],
    transactions: [...finances.transactions, {
      ...date, amount: -CLIENT_PITCH_COST, category: "operatingCost", counterpartyId: club.id,
      referenceId: `client-pitch:${club.id}:s${date.season}w${date.week}:a${actionSequence}`,
      description: `Client pitch to ${club.name}`,
    }],
  };
  const baseRates: Record<"coldCall" | "referral" | "showcase", number> = {
    coldCall: 0.12,
    referral: 0.35,
    showcase: 0.25,
  };
  let probability = baseRates[pitchType];

  // Reputation modifier (reputation 0–100 → +0 to +0.25)
  probability += (scout.reputation / 100) * 0.25;

  // RM quality modifier (best RM quality 0–20 → +0 to +0.15)
  const rms = finances.employees.filter((e) => e.role === "relationshipManager");
  if (rms.length > 0) {
    const bestRM = Math.max(...rms.map((r) => r.quality));
    probability += (bestRM / 20) * 0.15;
  }

  // Existing relationship modifier (satisfaction 0–100 → +0 to +0.15)
  const existing = finances.clientRelationships.find((cr) => cr.clubId === club.id);
  if (existing) {
    probability += (existing.satisfaction / 100) * 0.15;
  }

  // Hard cap at 85%
  probability = Math.min(0.85, probability);

  if (!rng.chance(probability)) {
    return {
      success: false,
      finances: charged,
      message: `${club.name} declined the pitch. You can approach them again in six weeks.`,
    };
  }

  // Generate a retainer offer
  const tier = Math.min(independentTier, club.reputation >= 75 ? 3 : club.reputation >= 40 ? 2 : 1) as 1 | 2 | 3;
  const feeRanges: Record<1 | 2 | 3, [number, number]> = {
    1: [500, 1000],
    2: [1500, 3000],
    3: [4000, 8000],
  };
  const [minFee, maxFee] = feeRanges[tier];
  const requiredReports = tier + 1;
  const monthlyFee = Math.round(rng.nextInt(minFee, maxFee) * economicEventPriceFactor(finances));
  const expires = addGameWeeksWithSeasonLength(date, 3, seasonLength);

  const contract: RetainerContract = {
    id: `retainer_${club.id}_pitch_a${actionSequence}`,
    clubId: club.id,
    tier,
    offeredWeek: date.week,
    offeredSeason: date.season,
    offerExpiresWeek: expires.week,
    offerExpiresSeason: expires.season,
    monthlyFee,
    requiredReportsPerMonth: requiredReports,
    reportsDeliveredThisMonth: 0,
    status: "active",
    brief: buildYouthRetainerBrief(club, players, tier),
  };

  return {
    success: true,
    finances: {
      ...ensureClientRelationship(charged, club.id, date.week, date.season),
      pendingRetainerOffers: [...charged.pendingRetainerOffers, contract],
    },
    message: `${club.name} accepted! They're offering a Tier ${tier} retainer.`,
    offeredContract: contract,
  };
}

// ---------------------------------------------------------------------------
// Negotiation
// ---------------------------------------------------------------------------

/**
 * Adjust a retainer contract's monthly fee via negotiation.
 * A higher scout reputation skews the result toward better terms.
 * Returns a new contract with the adjusted fee.
 */
export function negotiateRetainerTerms(
  rng: RNG,
  contract: RetainerContract,
  scout: Scout,
): RetainerContract {
  const repBonus = scout.reputation / 100;
  // Adjustment factor: -20% to +30%, weighted toward positive with higher rep
  const adjustment = 1 + (rng.nextInt(-20, 30) / 100) * (0.5 + repBonus * 0.5);
  return { ...contract, monthlyFee: Math.round(contract.monthlyFee * adjustment) };
}

// ---------------------------------------------------------------------------
// Relationship record management
// ---------------------------------------------------------------------------

/**
 * Ensure a ClientRelationship record exists for a club.
 * If none exists, creates a new prospect record.
 */
export function ensureClientRelationship(
  finances: FinancialRecord,
  clubId: string,
  week: number,
  season: number,
): FinancialRecord {
  const exists = finances.clientRelationships.some((cr) => cr.clubId === clubId);
  if (exists) return finances;

  const newRelationship: ClientRelationship = {
    clubId,
    satisfaction: 50,
    totalReportsDelivered: 0,
    totalRevenue: 0,
    tenureWeeks: 0,
    preferences: [],
    status: "prospect",
    lastInteractionWeek: week,
    lastInteractionSeason: season,
    failedContracts: 0,
  };

  return {
    ...finances,
    clientRelationships: [...finances.clientRelationships, newRelationship],
  };
}

/**
 * Record a report delivery against a client relationship,
 * updating satisfaction, revenue, and interaction timestamps.
 */
export function recordClientDelivery(
  finances: FinancialRecord,
  clubId: string,
  revenue: number,
  week: number,
  season: number,
): FinancialRecord {
  const updated = finances.clientRelationships.map((cr) => {
    if (cr.clubId !== clubId) return cr;
    return {
      ...cr,
      totalReportsDelivered: cr.totalReportsDelivered + 1,
      totalRevenue: cr.totalRevenue + revenue,
      satisfaction: Math.min(100, cr.satisfaction + 3),
      status: cr.status === "prospect" ? ("active" as const) : cr.status,
      lastInteractionWeek: week,
      lastInteractionSeason: season,
    };
  });
  return { ...finances, clientRelationships: updated };
}

// ---------------------------------------------------------------------------
// Contract Failure Consequences
// ---------------------------------------------------------------------------

/**
 * Process a failed retainer contract deliverable.
 * Drops client satisfaction and may trigger contract termination.
 */
export function processRetainerFailure(
  finances: FinancialRecord,
  clubId: string,
  week: number,
  season: number,
): { finances: FinancialRecord; messages: { title: string; body: string }[] } {
  const messages: { title: string; body: string }[] = [];
  let updated = updateClientSatisfaction(finances, clubId, -10);

  // Check if this triggers termination
  const relationship = updated.clientRelationships.find((cr) => cr.clubId === clubId);
  if (relationship && relationship.satisfaction < 25) {
    const failedContracts = (relationship.failedContracts ?? 0) + 1;
    // Terminate the contract
    updated = {
      ...updated,
      retainerContracts: updated.retainerContracts.filter((c) => c.clubId !== clubId),
      failedContractCount: (updated.failedContractCount ?? 0) + 1,
    };

    // Update relationship status
    updated = {
      ...updated,
      clientRelationships: updated.clientRelationships.map((cr) =>
        cr.clubId === clubId
          ? { ...cr, status: "lost" as const, failedContracts }
          : cr,
      ),
    };

    messages.push({
      title: "Contract Terminated",
      body: `Your retainer contract has been terminated due to consistently missed deliverables. Reputation penalty applied. (-5 reputation)`,
    });

    const existingBlacklist = updated.blacklistedClubs ?? [];
    const clubFailures = failedContracts;
    if (clubFailures >= 3 && !existingBlacklist.includes(clubId)) {
      // Third failure — permanent blacklist
      updated = {
        ...updated,
        blacklistedClubs: [...existingBlacklist, clubId],
      };
      messages.push({
        title: "Permanently Blacklisted",
        body: "After three failed contracts, this club has permanently blacklisted you. You can no longer do business with them.",
      });
    } else {
      updated = {
        ...updated,
        blacklistedClubs: existingBlacklist,
      };
    }
  } else {
    messages.push({
      title: "Missed Deliverable",
      body: "You failed to deliver the required reports this month. Client satisfaction has dropped. Continued failures may result in contract termination.",
    });
  }

  return { finances: updated, messages };
}

/**
 * Check if a club has reached permanent blacklist status.
 */
export { isClubBlacklisted };
