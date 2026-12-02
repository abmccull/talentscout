import type {
  Club,
  FinancialRecord,
  PlacementReport,
  Scout,
  ScoutReport,
} from "../core/types";
import { calculateDiscoveryBonus } from "./clubBonuses";
import { ensureClientRelationship } from "./clientRelationships";
import {
  calculatePlacementFee,
  calculateSellOnPercentage,
  triggerPlacementFee,
} from "./placementFees";

const YOUTH_PLACEMENT_BASIS_BY_REPUTATION = [
  { maxReputation: 39, value: 30_000 },
  { maxReputation: 54, value: 50_000 },
  { maxReputation: 69, value: 75_000 },
  { maxReputation: 84, value: 125_000 },
  { maxReputation: Number.POSITIVE_INFINITY, value: 175_000 },
] as const;

export interface YouthAgencySettlementInput {
  finances: FinancialRecord;
  scout: Pick<Scout, "careerPath" | "careerTier" | "independentTier" | "reputation" | "primarySpecialization">;
  report: Pick<ScoutReport, "conviction">;
  placementReport: Pick<PlacementReport, "placementType">;
  club: Pick<Club, "id" | "reputation">;
  playerId: string;
  playerAge: number;
  movementId: string;
  week: number;
  season: number;
}

export interface YouthAgencySettlementResult {
  finances: FinancialRecord;
  referenceId: string;
  rewardKind: "placementFee" | "discoveryBonus" | "none";
  amount: number;
  sellOnPercentage: number;
  commercialOutcome: string;
}

function getYouthPlacementCommercialBasis(
  clubReputation: number,
  placementType?: PlacementReport["placementType"],
): number {
  const basis = YOUTH_PLACEMENT_BASIS_BY_REPUTATION.find((band) =>
    clubReputation <= band.maxReputation
  )?.value ?? YOUTH_PLACEMENT_BASIS_BY_REPUTATION.at(-1)!.value;
  return placementType === "academyIntake"
    ? Math.round(basis * 0.85)
    : basis;
}

function getYouthAgencySettlementReferenceId(
  movementId: string,
  rewardKind: YouthAgencySettlementResult["rewardKind"],
): string {
  return `youth-placement:${movementId}:${rewardKind}`;
}

/** The registered player establishes the client relationship. Income is attributed only when collected. */
export function recordYouthPlacementRelationship(
  finances: FinancialRecord, clubId: string, week: number, season: number, paidFee: number,
): FinancialRecord {
  const established = ensureClientRelationship(finances, clubId, week, season);
  return {
    ...established,
    clientRelationships: established.clientRelationships.map(relationship => relationship.clubId !== clubId ? relationship : {
      ...relationship,
      totalRevenue: relationship.totalRevenue + paidFee,
      satisfaction: Math.min(100, relationship.satisfaction + 6),
      status: relationship.status === "prospect" ? "active" : relationship.status,
      lastInteractionWeek: week,
      lastInteractionSeason: season,
    }),
  };
}

export function settleYouthAgencyPlacement(
  input: YouthAgencySettlementInput,
): YouthAgencySettlementResult {
  const placementReference = getYouthAgencySettlementReferenceId(input.movementId, "placementFee");
  const discoveryReference = getYouthAgencySettlementReferenceId(input.movementId, "discoveryBonus");
  const settled = input.finances.transactions.find(tx =>
    tx.referenceId === placementReference || tx.referenceId === discoveryReference);
  if (settled) {
    const wasPlacement = settled.referenceId === placementReference;
    const placementFee = wasPlacement
      ? input.finances.placementFeeRecords.find(record => record.id === `pf_${placementReference}`)
      : undefined;
    const label = wasPlacement ? "placement fee" : "club discovery bonus";
    return {
      finances: input.finances,
      referenceId: wasPlacement ? placementReference : discoveryReference,
      rewardKind: wasPlacement ? "placementFee" : "discoveryBonus",
      amount: settled.amount,
      sellOnPercentage: placementFee?.sellOnPercentage ?? 0,
      commercialOutcome: `Commercial outcome: £${settled.amount.toLocaleString()} ${label} already settled.`,
    };
  }

  if (input.scout.careerPath === "independent") {
    const commercialBasis = getYouthPlacementCommercialBasis(
      input.club.reputation,
      input.placementReport.placementType,
    );
    const amount = calculatePlacementFee(
      commercialBasis,
      input.report,
      input.scout,
      0,
      true,
    );
    const sellOnPercentage = calculateSellOnPercentage(
      input.playerAge,
      input.report.conviction,
    );
    const referenceId = placementReference;
    const firstPlacementBonusAvailable = !input.finances.starterBonus?.firstPlacementBonusUsed;
    let finances = triggerPlacementFee(
      input.finances,
      amount,
      input.playerId,
      input.club.id,
      0,
      sellOnPercentage,
      input.week,
      input.season,
      referenceId,
    );
    const welcomeBonus = firstPlacementBonusAvailable
      && finances.starterBonus?.firstPlacementBonusUsed
      ? Math.round(amount * 0.25)
      : 0;
    finances = recordYouthPlacementRelationship(finances, input.club.id, input.week, input.season, amount);

    return {
      finances,
      referenceId,
      rewardKind: "placementFee",
      amount,
      sellOnPercentage,
      commercialOutcome: `Commercial outcome: earned £${amount.toLocaleString()} placement fee${welcomeBonus > 0 ? ` plus a £${welcomeBonus.toLocaleString()} first-placement bonus` : ""}${sellOnPercentage > 0 ? ` and registered a ${(sellOnPercentage * 100).toFixed(1)}% sell-on clause.` : "."}`,
    };
  }

  if (input.scout.careerPath === "club") {
    const baseBonus = calculateDiscoveryBonus(
      input.scout.careerTier,
      input.report.conviction,
      input.scout.primarySpecialization,
    );
    const amount = baseBonus > 0 ? Math.max(100, Math.round(baseBonus * 0.6)) : 0;
    const referenceId = amount > 0 ? discoveryReference : getYouthAgencySettlementReferenceId(input.movementId, "none");
    if (amount <= 0) {
      return {
        finances: input.finances,
        referenceId,
        rewardKind: "none",
        amount: 0,
        sellOnPercentage: 0,
        commercialOutcome: "Commercial outcome: no direct youth placement bonus at your current club tier.",
      };
    }

    return {
      finances: {
        ...input.finances,
        balance: input.finances.balance + amount,
        bonusRevenue: input.finances.bonusRevenue + amount,
        transactions: [
          ...input.finances.transactions,
          {
            week: input.week,
            season: input.season,
            amount,
            description: "Academy discovery bonus",
            referenceId,
            category: "bonus",
            counterpartyId: input.club.id,
          },
        ],
      },
      referenceId,
      rewardKind: "discoveryBonus",
      amount,
      sellOnPercentage: 0,
      commercialOutcome: `Commercial outcome: earned £${amount.toLocaleString()} club discovery bonus.`,
    };
  }

  const referenceId = getYouthAgencySettlementReferenceId(input.movementId, "none");
  return {
    finances: input.finances,
    referenceId,
    rewardKind: "none",
    amount: 0,
    sellOnPercentage: 0,
    commercialOutcome: "Commercial outcome: no direct payment on the current career path.",
  };
}
