import type { GameDate } from "./player";

export type AgencyPlacementClauseKind = "registration" | "debut" | "appearances" | "minutes"
  | "starts" | "goals" | "promotion" | "survival" | "firstResale" | "continentalSquad";

export interface AgencyPlacementClauseTerms {
  id: string;
  kind: AgencyPlacementClauseKind;
  /** Fixed payment, or maximum payable across all receipts for the first resale. */
  amount: number;
  threshold?: number;
  /** Fraction of verified proceeds, never a percentage of a player's estimated value. */
  rate?: number;
  cap?: number;
  /** Includes the signing season. */
  windowSeasons: number;
  contributionMinutes?: number;
}

export interface AgencyPlacementQuote {
  id: string;
  sourceId: string;
  playerId: string;
  clubId: string;
  pathway: "academy" | "firstTeam";
  choice: "guaranteed" | "upside";
  label: string;
  quoted: GameDate;
  clauses: AgencyPlacementClauseTerms[];
  /** Public evidence and its contribution to the full guarantee, frozen when terms were issued. */
  valuationBasis?: GameDate & {
    kind: "reportFloor" | "reportEstimate" | "transferFee";
    sourceId: string;
    value: number;
    guaranteeIncrease: number;
  };
}

export interface AgencyPlacementClause extends AgencyPlacementClauseTerms {
  progress: number;
  status: "contingent" | "earned" | "paid" | "expired";
  evidenceIds: string[];
  lastEvidence?: { sourceId: string; date: GameDate; label?: string };
  earnedAmount?: number;
  paidAmount?: number;
  earnedDate?: GameDate;
  paidDate?: GameDate;
  payments?: Array<{ referenceId: string; amount: number; date: GameDate }>;
  expiryReason?: string;
  saleMovementId?: string;
  saleProceeds?: number;
  saleReceipts?: Array<{ sourceId: string; date: GameDate; amount: number }>;
  saleClosed?: boolean;
}

export interface AgencyPlacementAgreement extends Omit<AgencyPlacementQuote, "clauses"> {
  /** Starts prospective team-sheet tracking on the actual registration. */
  trackFirstAppearance?: true;
  /** Dated sources attached to the accepted recommendation before the case is archived. */
  scoutingRecord?: {
    recommendation?: import("../../finance/placementRecommendationMemory").PlacementRecommendation;
    watch?: GameDate & { observationId: string; groundName?: string; markedAction?: string };
    familyDecision?: string;
  };
  /** Frozen on registration, so future payments keep their original sourcing credit. */
  staffOrigin?: { employeeId: string; workProductId: string; playerName: string; employeeName?: string; retainedOn?: GameDate };
  quoteId: string;
  signed: GameDate;
  movementId: string;
  movementType?: import("./transfers").PlayerMovementType;
  clauses: AgencyPlacementClause[];
}
