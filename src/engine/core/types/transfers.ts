/** Player movement, loans, transfers and their recorded outcomes. */

import type { GameDate, PlayerRole, Position } from "./player";
import type { ConvictionLevel } from "./reports";
import type { ClubFinancialObligationType } from "./world";

export type LoanDealStatus = "active" | "completed" | "recalled" | "terminated";

/** The remaining fields of a settled wage obligation are fixed or owned by its loan. */
export type ArchivedLoanWageContribution = [version: 1, weeklyAmount: number, settledWeek: number, settledSeason: number];

export interface LoanDeal {
  id: string;
  playerId: string;
  /** The club that owns the player's contract. */
  parentClubId: string;
  /** The club temporarily hosting the player. */
  loanClubId: string;
  startWeek: number;
  startSeason: number;
  /** Planned return week. */
  endWeek: number;
  endSeason: number;
  /** One-time fee paid to parent club. */
  loanFee: number;
  /** Percentage of wage paid by the loan club (0–100). */
  wageContribution: number;
  /** Optional buy clause price. */
  buyOptionFee?: number;
  /** Whether the parent club can recall the player early. */
  recallClause: boolean;
  status: LoanDealStatus;
  /** Final evaluated outcome once the deal leaves activeLoans. */
  outcome?: LoanOutcome;
  /** Playing-time expectation agreed when the loan was created. */
  agreedPlayingTime?: "key" | "regular" | "rotation" | "prospect";
  /** Player CA when the loan began, used to measure real development. */
  startCurrentAbility?: number;
  /** Season/week keys when the scout filed a monitoring report. */
  monitoringWeeks?: string[];
  /** Scout who recommended this loan, if any. */
  scoutId?: string;
  performanceRecord?: LoanPerformanceRecord;
  archivedWageContribution?: ArchivedLoanWageContribution;
}

export interface LoanPerformanceRecord {
  appearances: number;
  goals: number;
  assists: number;
  avgRating: number;
  /** CA change during loan. */
  developmentDelta: number;
  /** 0–100, parent club satisfaction with loan outcome. */
  parentClubSatisfaction: number;
  /** 0–100, loan club satisfaction with loan outcome. */
  loanClubSatisfaction: number;
}

export type PackedLoanPerformance = [
  appearances: number, goals: number, assists: number, avgRating: number, developmentDelta: number,
  parentClubSatisfaction: number, loanClubSatisfaction: number,
];

/** Closed world loan with a recorded wage settlement. Null slots denote omitted fields. */
export type PackedLoanDeal = [
  version: 1, id: string, playerId: string, parentClubId: string, loanClubId: string,
  startWeek: number, startSeason: number, endWeek: number, endSeason: number, loanFee: number,
  wageContribution: number, recallClause: boolean, outcome: LoanOutcome,
  archivedWageContribution: ArchivedLoanWageContribution, buyOptionFee: number | null,
  agreedPlayingTime: NonNullable<LoanDeal["agreedPlayingTime"]> | null, startCurrentAbility: number | null,
  monitoringWeeks: string[] | null, performanceRecord: PackedLoanPerformance | null,
];

export type StoredLoanDeal = LoanDeal | PackedLoanDeal;

export type LoanOutcome =
  | "successful"
  | "neutral"
  | "unsuccessful"
  | "buy-option-exercised"
  | "recalled-early"
  | "terminated";

export interface LoanRecommendation {
  /** Independent referral for temporary registration only. An ordinary club recommendation has no trial. */
  agencyTrial?: {
    roleCondition?: import("../../finance/clubRoleDemand").VacancyRoleReply;
    callId: string;
    ownerClubId: string;
    reportId: string;
    enquiryId: string;
    position: Position;
    incumbentIds: string[];
    date: GameDate;
    expires: GameDate;
    status: "booked" | "passed" | "declined";
    reason?: string;
    footballDetail?: string;
  };
  id: string;
  playerId: string;
  /** Recommended loan destination. */
  targetClubId: string;
  scoutId: string;
  week: number;
  season: number;
  rationale: "development" | "playing-time" | "experience" | "squad-depth";
  /** Suggested duration in weeks. */
  suggestedDuration: number;
  suggestedWageContribution: number;
  /** Recommendation lifecycle; legacy saves without this field are pending. */
  status?: "pending" | "accepted" | "rejected" | "completed";
  /** Loan created from this recommendation, when accepted. */
  loanDealId?: string;
  /** Week/season when the target club responded. */
  responseWeek?: number;
  responseSeason?: number;
  responseReason?: string;
  outcome?: LoanOutcome;
  reputationApplied: boolean;
}

export type PlayerMovementType =
  | "youthSigning"
  | "permanentTransfer"
  | "loanStart"
  | "loanReturn"
  | "loanRecall"
  | "loanBuyOption"
  | "release"
  | "freeAgentSigning"
  | "contractRenewal"
  | "retirement"
  | "footballExit";

/**
 * Immutable career event written by the authoritative movement resolver.
 * TransferRecord remains the scout-accountability view; this is the complete
 * world history for every player.
 */
export interface PlayerMovementEvent {
  id: string;
  playerId: string;
  type: PlayerMovementType;
  week: number;
  season: number;
  fromClubId?: string;
  toClubId?: string;
  contractClubId?: string;
  fee?: number;
  loanDealId?: string;
  reason?: string;
  financialSettlements?: Array<{
    type: ClubFinancialObligationType;
    amount: number;
    creditorClubId?: string;
    obligationId: string;
  }>;
}

/**
 * Narrative reasons for why a transfer succeeded or failed.
 * Determined by the transfer tracker when classifying outcomes at season-end.
 */
export type TransferOutcomeReason =
  | "injury"
  | "tacticalMismatch"
  | "characterIssues"
  | "overrated"
  | "perfectFit"
  | "exceededExpectations"
  | "slowAdaptation"
  | "lateBloom"
  /** The player had few recorded first-team opportunities; no cause is inferred. */
  | "limitedOpportunity"
  /** Recorded ratings show sustained strong performance. */
  | "strongPerformance"
  /** Recorded ratings show a dependable, mid-range contribution. */
  | "steadyContribution"
  /** Recorded ratings show sustained performance below the expected benchmark. */
  | "underperformed"
  /** The player is no longer contracted to the destination club. */
  | "movedOn"
  /** The player's retirement is recorded in canonical world state. */
  | "retired"
  /** The simulation cannot yet support a causal explanation. */
  | "insufficientEvidence";

/**
 * Classification of a transfer outcome based on player performance.
 */
export type TransferOutcome = "hit" | "decent" | "flop";

export type TransferMovementStatus =
  | "atDestination"
  | "loanedFromDestination"
  | "movedOn"
  | "unattached"
  | "retired";

export type TransferEvidenceLevel = "none" | "limited" | "sufficient";

/**
 * Immutable, observable evidence captured for one completed season after a
 * transfer. A rating row is an appearance; minutes and starts are counted only
 * when the match engine explicitly recorded them.
 */
export interface TransferSeasonParticipation {
  season: number;
  /** Fixture-derived final week for this competition season. */
  seasonLength: number;
  /** Played destination-club fixtures after the transfer date. */
  teamMatches: number;
  /** Destination fixtures with eleven identifiable participating players on a completed team sheet. */
  coveredTeamMatches?: number;
  appearances: number;
  /** Starts explicitly marked by the match engine. */
  starts: number;
  /** Sum of explicitly recorded minutes. Undefined when none are available. */
  minutesPlayed?: number;
  /** Appearances whose exact minutes were not recorded. */
  appearancesWithoutMinutes: number;
  /** Average of canonical match ratings for recorded appearances. */
  avgMatchRating?: number;
  /** Dated post-transfer injury incidents beginning in this season. */
  injuryIncidents: number;
  /** Recovery weeks attached to those incidents; not an invented absence. */
  recordedInjuryWeeks: number;
  movementStatus: TransferMovementStatus;
  evidenceLevel: TransferEvidenceLevel;
}

/**
 * A record tracking a player's transfer and subsequent performance.
 * Created when a transfer occurs for a player the scout has reported on.
 * Updated at end-of-season with outcome classification and narrative reason.
 */
export interface TransferRecord {
  /** Unique identifier for this transfer record. */
  id: string;
  /** The player who was transferred. */
  playerId: string;
  /** The scout who recommended the player (player scout ID). */
  scoutId: string;
  /** Club the player transferred from. */
  fromClubId: string;
  /** Club the player transferred to. */
  toClubId: string;
  /** Transfer fee paid. */
  fee: number;
  /** Week the transfer occurred. */
  transferWeek: number;
  /** Season the transfer occurred. */
  transferSeason: number;
  /** The conviction level from the scout's original report. */
  scoutConviction: ConvictionLevel;
  /** Report followed for predictive accountability; this alone does not prove it caused the transfer. */
  reportId: string;
  /** Delivered opportunity responsible for the signing, retained after movement history is compacted. */
  recruitmentOpportunityId?: string;
  /** The specific report delivered to this destination, frozen against its completed registration. */
  deliveredReportId?: string;
  registrationMovementId?: string;
  /** Player's CA at the time of transfer. */
  caAtTransfer: number;
  /** Player's current CA (updated each season). */
  currentCA?: number;
  /** Number of seasons since the transfer. */
  seasonsSinceTransfer: number;
  /** Canonical appearances accumulated from persisted match participation. */
  appearances?: number;
  /** Idempotent observable participation ledger, one entry per completed season. */
  seasonParticipation?: TransferSeasonParticipation[];
  /** Classified outcome once enough data exists. */
  outcome?: TransferOutcome;
  /** Narrative reason for the outcome. */
  outcomeReason?: TransferOutcomeReason;
  /** Whether scout accountability has been applied for this record. */
  accountabilityApplied: boolean;
  /** Average match rating from real match data (1.0-10.0), when available. */
  avgMatchRating?: number;
  /** Quality of the observable evidence behind the current classification. */
  outcomeEvidenceLevel?: TransferEvidenceLevel;
  /** Player-facing evidence statements; never hidden ability or invented causes. */
  outcomeEvidence?: string[];
}

/**
 * System fit analysis result — how well a player matches a club's tactical system.
 * Generated by the first-team perk system.
 */
export interface SystemFitResult {
  playerId: string;
  clubId: string;
  /** Overall fit score 0-100. */
  overallFit: number;
  /** Position compatibility score 0-100. */
  positionFit: number;
  /** How well player attributes align with club play style 0-100. */
  styleFit: number;
  /** Age bracket appropriateness 0-100. */
  ageFit: number;
  /** Role suitability score 0-100. */
  roleFit: number;
  /** Tactical style compatibility score 0-100. */
  tacticalFit: number;
  /** Suggested best role for the player at this club. */
  suggestedRole?: PlayerRole;
  /** Key strengths matching system. */
  fitStrengths: string[];
  /** Areas of concern. */
  fitWeaknesses: string[];
}
