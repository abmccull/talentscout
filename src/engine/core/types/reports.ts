/** Scout reports, recruitment cases, delivery, reviews and comparisons. */

import type { GameModeId } from "./careerProfile";
import type { AppliedAnalystReview } from "./finance";
import type { AttributeDomain, PlayerAttribute, PlayerRole, Position } from "./player";
import type {
  EvidenceClassificationId,
  EvidenceConfidenceBand,
  JudgmentCategory,
  ReportRecommendedAction,
  StructuredClaimSupport,
  StructuredScoutingAssessment,
} from "./scouting";

/**
 * How strongly the scout recommends acquisition.
 *  - note:             "worth monitoring in future"
 *  - recommend:        "we should consider this player"
 *  - strongRecommend:  "sign this player soon"
 *  - tablePound:       "I stake my reputation — sign now"
 *                      (tablePounds are a limited career resource per season)
 */
export type ConvictionLevel =
  | "note"
  | "recommend"
  | "strongRecommend"
  | "tablePound";

export interface AttributeAssessment {
  attribute: PlayerAttribute;
  /** Scout's best point estimate of the true attribute value (1–20). */
  estimatedValue: number;
  /**
   * Confidence interval, e.g. [13, 16].
   * Narrower = higher accuracy. Width driven by observationCount and skill.
   */
  confidenceRange: [number, number];
  domain: AttributeDomain;
}

export type SeniorMinutesForecast = "debut" | "sustainedMinutes";

/** A senior scout may leave their wage estimate unknown on this revision. */
export interface SeniorReportFiling {
  action?: "pass";
  estimatedWeeklyWage: number | null;
}

export interface ScoutReport {
  /** Marked official-sheet context, excluded from all calculations of firsthand confidence. */
  publicMatchSheet?: { factId: string; fixtureId: string; minute: number; detail: string }[];
  /** Receipt for an explicitly shared urgent assessment. No placement or cash is implied. */
  urgentAssessmentDelivery?: { requestId: string; clubId: string; season: number; week: number };
  /** An owner's explicit endorsement of a signed-off colleague's match report for one vacancy. */
  staffVacancySource?: { workProductId: string; callId: string };
  seniorPassDeliveries?: { clubId: string; callId: string; season: number; week: number }[];
  /** Public position on the team sheet or player dossier when the scout recommended passing. */
  positionAtPass?: Position;
  /** A dated forecast of senior opportunity during the first two academy seasons. */
  seniorMinutesForecast?: SeniorMinutesForecast;
  /** Independent firsthand fixtures, activities or sessions actually cited when this report was filed. */
  forecastWatchSourceIds?: string[];
  id: string;
  /** Stable causal case that owns every revision, delivery, and later outcome. */
  caseId?: string;
  /** Recruitment brief this report is answering, when one exists. */
  briefId?: string;
  /** Prior immutable report revision superseded by this judgment. */
  supersedesReportId?: string;
  /** Monotonic revision number within the scouting case. */
  revision?: number;
  playerId: string;
  scoutId: string;
  submittedWeek: number;
  submittedSeason: number;
  /** Observation records consumed by this immutable report revision. */
  evidenceObservationIds?: string[];
  /** Known fixture/appointment identities already consumed across this case's revisions. */
  evidenceWatchSourceIds?: string[];
  /** The recipient already credited for filing this revision. */
  creditedClientClubId?: string;
  /** Explicit delivery of a filed revision under this named retainer; cash closes separately. */
  retainerDelivery?: { contractId: string; clubId: string; season: number; week: number };
  /** Scheduled desk preparation consumed by this authored revision. */
  preparationWorkItemId?: string;

  attributeAssessments: AttributeAssessment[];
  strengths: string[];
  weaknesses: string[];
  conviction: ConvictionLevel;
  /** Free-text narrative written by the scout. */
  summary: string;
  /**
   * Canonical evidence-backed judgment. The summary above is a generated
   * presentation of this state for new reports and a legacy display field for
   * older saves.
   */
  evidenceAssessment?: StructuredScoutingAssessment;
  /** Optional private notebook text. It is never scored or parsed by gameplay. */
  privateNotes?: string[];
  /** ID of a known player the scout compares the subject to. */
  comparisonPlayerId?: string;
  estimatedValue: number;
  /** Optional bounded value range when the report carries material uncertainty. */
  estimatedValueRange?: [number, number];

  /** Structured professional context for reports authored under youth EA. */
  intendedClubId?: string;
  intendedAudience?: "academyDirector" | "headOfRecruitment" | "sportingDirector" | "client";
  /** How the scout chose to frame the case to its intended decision-maker. */
  presentationApproach?: YouthPresentationApproach;
  recruitmentNeed?: string;
  projectedRole?: PlayerRole;
  recommendedAction?: ReportRecommendedAction;
  /** Immutable player-authored decision, preserved independently of later outcomes. */
  decisionReceipt?: StoredScoutingDecisionReceipt;
  riskFactors?: string[];
  riskAssessments?: ReportRiskAssessment[];
  estimatedWeeklyWage?: number;
  decisionDeadlineWeek?: number;
  decisionDeadlineSeason?: number;
  categoryVerdicts?: Partial<Record<JudgmentCategory, ReportCategoryVerdict>>;
  alternativePlayerIds?: string[];

  /**
   * Composite quality score 0–100.
   * Driven by scout skill, observation count, and confidence range widths.
   */
  qualityScore: number;

  /** Reputation change when this report was submitted. */
  reputationDelta?: number;
  /** Reputation change applied when the report was retrospectively validated. */
  accuracyReputationDelta?: number;
  /** Date this revision first received a measured filing-time accuracy grade. */
  accuracyReviewDate?: import("./player").GameDate;

  /** Club's subsequent decision on the scouted player. */
  clubResponse?: "ignored" | "shortlisted" | "signed";
  /** Retrospective precision of the scout's attribute estimates at submission, 0–100. */
  attributeAccuracyRating?: number;
  /** Realized career performance relative to the target club after two seasons, 0–100. */
  postTransferRating?: number;
  /** Actual valuation at filing, used only to measure later market progression. */
  marketValueAtSubmission?: number;
  /** Engine-only point-in-time benchmark for the original perceived current ability. */
  currentAbilityAtSubmission?: number;
  /** Division at filing for measuring subsequent promotion or relegation. */
  leagueTierAtSubmission?: number;
  /** Sporting standard of the intended club (or current club) at filing. */
  clubReputationAtSubmission?: number;

  /** Perceived current ability in half-star rating (0.5-5.0). */
  perceivedCAStars?: number;
  /** Perceived potential ability range in half-star ratings [low, high]. */
  perceivedPARange?: [number, number];

  /** System fit score for first-team scouts (0-100). */
  systemFitScore?: number;
  /** Statistical highlights for data scouts. */
  statisticalHighlights?: string[];
  /** Breakdown of the quality score into component parts. */
  qualityBreakdown?: {
    accuracy: number;
    coverage: number;
    conviction: number;
    tightness: number;
    personalityBonus: number;
    equipmentBonus: number;
  };
  /** Evidence-facing craftsmanship breakdown used by newly submitted reports. */
  craftBreakdown?: {
    observationDepth: number;
    confidenceLevel: number;
    convictionFit: number;
    detail: number;
    scoutSkill: number;
    equipmentBonus: number;
    /** Bounded craft contribution from one consumed, player-visible analyst review. */
    analystReviewBonus?: number;
  };
  /** Immutable snapshot of the analyst advice incorporated into this revision. */
  analystReview?: AppliedAnalystReview;
  /**
   * Engine-only truth snapshot for the attributes assessed when the report was
   * submitted. It is never rendered; delayed validation uses it so natural
   * player development is not mistaken for an inaccurate original report.
   */
  validationSnapshot?: Partial<Record<PlayerAttribute, number>>;
}

/**
 * Prepared desk work created by a scheduled report-writing block.
 *
 * It is deliberately not a ScoutReport: scheduling can organize evidence and
 * improve craft, but the player must still make and submit every judgment.
 */
export interface ReportWorkItem {
  id: string;
  playerId: string;
  scoutId: string;
  createdWeek: number;
  createdSeason: number;
  status: "ready" | "consumed";
  sourceActivity: "writeReport";
  /** Bounded additive craft points earned through focused preparation. */
  preparationQualityPoints: number;
  /** Equipment preparation bonus retained until the report is submitted. */
  preparationQualityBonus: number;
  freshObservationIds: string[];
  consumedByReportId?: string;
}

/** The persistent spine that connects a discovery opinion to its consequences. */
export type ScoutingCaseStatus =
  | "open"
  | "reported"
  | "delivered"
  | "placed"
  | "closed";

/** Player-visible professional question that gives a scouting case its shape. */
export interface ProfessionalCaseContext {
  modeId: GameModeId;
  familyId: string;
  title: string;
  premise: string;
  centralQuestion: string;
  stakeholderRefs: string[];
  judgmentDecisionIds: string[];
}

export interface ScoutingCase {
  id: string;
  playerId: string;
  scoutId: string;
  openedWeek: number;
  openedSeason: number;
  lastUpdatedWeek: number;
  lastUpdatedSeason: number;
  status: ScoutingCaseStatus;
  /** Optional for legacy cases; new evergreen cases persist their authored frame. */
  professionalContext?: ProfessionalCaseContext;
  /** Club need that opened this case. */
  briefId?: string;
  /** Durable journal hypothesis ids considered in this case. */
  hypothesisIds?: string[];
  /** Latest report revision in the case. */
  activeReportId?: string;
  reportIds: string[];
  listingIds: string[];
  deliveryIds: string[];
  decisionIds: string[];
  placementReportIds: string[];
  /** Long-horizon review records generated from the recommendation. */
  reviewIds?: string[];
  alumniRecordId?: string;
  /** True when a legacy placement had no authored scout report to link. */
  legacyUnlinked?: boolean;
}

export type ReportDeliveryChannel = "marketplaceSale" | "directPlacement" | "seniorIntroduction" | "academyTrialNomination" | "seniorLoanTrial" | "employerRecommendation";

export type ReportDeliveryStatus = "delivered" | "awaitingDecision" | "resolved";

/** An immutable record of report intelligence reaching a particular audience. */
export interface ReportDelivery {
  signingCredit?: import("./signingCredit").SigningCredit;
  id: string;
  caseId: string;
  /** Optional only for legacy placements that predate authored reports. */
  reportId?: string;
  clubId: string;
  channel: ReportDeliveryChannel;
  /** New disclosures require separately agreed fees. Unmarked historical deliveries retain their original terms. */
  agencyFeeTerms?: "separateAgreement";
  status: ReportDeliveryStatus;
  deliveredWeek: number;
  deliveredSeason: number;
  listingId?: string;
  bidId?: string;
  placementReportId?: string;
  price?: number;
  decisionId?: string;
  resolvedWeek?: number;
  resolvedSeason?: number;
}

export type ClubDecisionOutcome = "accepted" | "rejected" | "trial" | "followUpRequested";

/** A club's persisted response to a specific delivery, resolved exactly once. */
export interface ClubDecision {
  id: string;
  caseId: string;
  deliveryId: string;
  reportId?: string;
  clubId: string;
  recruitmentSnapshot?: import("../../world/recruitmentIdentity").HistoricalRecruitmentDoctrineSnapshot;
  outcome: ClubDecisionOutcome;
  decidedWeek: number;
  decidedSeason: number;
  placementReportId?: string;
  reason?: string;
  /** Explainable reasons persisted at decision time; never recomputed from hidden truth. */
  reasons?: string[];
  scoreBreakdown?: {
    evidence: number;
    briefFit: number;
    affordability: number;
    conviction: number;
    risk: number;
    relationship: number;
    competition: number;
    /** Audience-and-brief alignment of the chosen report-room strategy. Optional for legacy decisions. */
    presentation?: number;
    /** Evidence-supported confidence rather than the scout's declared confidence alone. */
    calibration?: number;
    /** Visible registration, adaptation, family, and pathway context for youth moves. */
    mobility?: number;
    total: number;
  };
  requestedEvidenceCategory?: JudgmentCategory;
  followUpDueWeek?: number;
  followUpDueSeason?: number;
}

/** Deliberate framing used when presenting a structured youth recommendation. */
export type YouthPresentationApproach = "evidenceLed" | "fitLed" | "riskLed";

/** A filed judgment is never rewritten when a prospect's career changes. */
export interface ScoutingDecisionReceipt {
  id: string;
  action: ReportRecommendedAction;
  /** Declared information confidence, independent of acquisition conviction. */
  confidence?: EvidenceConfidenceBand;
  week: number;
  season: number;
  conviction: ConvictionLevel;
  intendedClubId?: string;
  projectedRole?: PlayerRole;
  potentialRange?: [number, number];
  evidenceObservationIds: string[];
  evidenceWatchSourceIds?: string[];
  evidenceCardIds: string[];
  /** Public evidence-backed interpretation at the time of the decision. */
  summary: string;
}

/** An archive reference to the unchanged evidence list of the same filed report. */
export type StoredScoutingDecisionReceipt =
  | (ScoutingDecisionReceipt & { sharesReportObservationIds?: never })
  | (Omit<ScoutingDecisionReceipt, "evidenceObservationIds"> & {
      sharesReportObservationIds: true;
      evidenceObservationIds?: never;
    });

export interface ReportCategoryVerdict {
  verdict: string;
  confidence: "low" | "medium" | "high";
  hypothesisIds: string[];
  /** Explicitly records what the scout still does not know. */
  acknowledgedUncertainty: string;
  /** Structured evidence authority for reports written after the evidence-RPG migration. */
  status?: "assessed" | "notAssessed";
  evidenceIds?: string[];
  classification?: EvidenceClassificationId;
  claimSupport?: StructuredClaimSupport;
  unknownOptionId?: string;
}

export type YouthReportRiskId =
  | "injuryAvailability"
  | "physicalDevelopment"
  | "pressureResponse"
  | "roleTranslation"
  | "adaptationMobility"
  | "competitionTranslation"
  | "noMaterialSignal";

export interface ReportRiskAssessment {
  id: YouthReportRiskId;
  label: string;
  status: "observed" | "untested" | "noSignal";
  evidenceIds: string[];
}

/** Player-authored professional context attached to a generated report draft. */
export interface StructuredReportInput {
  frameComparison?: import("./scouting").FrameComparisonInput;
  seniorMinutesForecast?: SeniorMinutesForecast;
  briefId: string;
  intendedClubId: string;
  intendedAudience: NonNullable<ScoutReport["intendedAudience"]>;
  /** Optional only for callers and saves created before presentation strategy existed. */
  presentationApproach?: YouthPresentationApproach;
  recruitmentNeed: string;
  projectedRole: PlayerRole;
  recommendedAction: ReportRecommendedAction;
  riskFactors: string[];
  estimatedWeeklyWage: number;
  decisionDeadlineWeek: number;
  decisionDeadlineSeason: number;
  categoryVerdicts: Record<JudgmentCategory, ReportCategoryVerdict>;
  alternativePlayerIds: string[];
  /** Present when the report was authored from deterministic evidence choices. */
  evidenceVersion?: 1;
  evidenceIds?: string[];
  riskAssessments?: ReportRiskAssessment[];
}

export type YouthBriefPriority =
  | "highCeiling"
  | "earlyReadiness"
  | "character"
  | "resale";

export interface YouthRecruitmentBrief {
  roleDemand?: import("../../finance/clubRoleDemand").ClubRoleDemand;
  roleReplies?: import("../../finance/clubRoleDemand").VacancyRoleReply[];
  id: string;
  clubId: string;
  type: "academyPlacement";
  createdWeek: number;
  createdSeason: number;
  recruitmentSnapshot?: import("../../world/recruitmentIdentity").HistoricalRecruitmentDoctrineSnapshot;
  expiresWeek: number;
  expiresSeason: number;
  requiredPositions: Position[];
  preferredRole?: PlayerRole;
  developmentPriority: YouthBriefPriority;
  maxAge: number;
  riskTolerance: "low" | "medium" | "high";
  weeklyWageBudget: number;
  sourceContactId?: string;
  /** Rising pressure makes waiting safer informationally but costlier competitively. */
  competitionPressure: number;
  status: "open" | "fulfilled" | "expired";
  assignedCaseId?: string;
  fulfilledByPlayerId?: string;
  /** The employed scout's advice for this particular vacancy. */
  employerChoice?: {
    roleCondition?: import("../../finance/clubRoleDemand").VacancyRoleReply;
    kind: "recommend" | "trial" | "observe" | "leaveOpen";
    playerId?: string;
    /** Public alternative the director raised, and the firsthand watch the scout volunteered. */
    directorAlternativeId?: string;
    returnEvidence?: import("../../finance/trialReturnReceiptTypes").TrialReturnReceipt;
    citedObservationId?: string;
    week: number;
    season: number;
  };
  /** Last strict settlement checks that prevented this accepted case from closing the brief. */
  fulfillmentFailures?: string[];
  employerTrials?: Record<string, { passed: boolean; detail: string; ground: string; observationId: string; season: number; week: number }>;
}

export type RecommendationReviewCheckpoint = "oneSeason" | "twoSeasons";

export type RecommendationReviewEvidenceLevel = "full" | "partial" | "limited";

export type RecommendationReviewDimensionKey =
  | "priceValueCalibration"
  | "supportAdaptationFit"
  | "pathwayQuality"
  | "revisionQuality"
  | "interventionFollowThrough"
  | "offeredPathway";

export type RecommendationReviewDimensionStatus =
  | "positive"
  | "mixed"
  | "negative"
  | "insufficientEvidence";

export interface RecommendationReviewDimension {
  key: RecommendationReviewDimensionKey;
  label: string;
  status: RecommendationReviewDimensionStatus;
  evidenceLevel: RecommendationReviewEvidenceLevel;
  score?: number;
  summary: string;
}

export interface RecommendationReview {
  id: string;
  caseId: string;
  reportId: string;
  playerId: string;
  /** Private pass decisions have no club audience. */
  clubId?: string;
  /** Absent in legacy saves means a canonical placement review. */
  origin?: "placement" | "decision";
  decisionKind?: "pass" | "ignored" | "elsewhere";
  decisionReceiptId?: string;
  decisionOutcome?: "unresolved" | "progressed" | "setback" | "mixed";
  recruitmentSnapshot?: import("../../world/recruitmentIdentity").HistoricalRecruitmentDoctrineSnapshot;
  checkpoint: RecommendationReviewCheckpoint;
  dueWeek: number;
  dueSeason: number;
  status: "scheduled" | "complete";
  completedWeek?: number;
  completedSeason?: number;
  /** Scores are based only on persisted observable outcomes. */
  categoryScores?: Partial<Record<JudgmentCategory, number>>;
  confidenceCalibration?: number;
  clubFitScore?: number;
  timingScore?: number;
  overallScore?: number;
  playerFacingDimensions?: RecommendationReviewDimension[];
  findings?: string[];
  evidence?: Array<{
    source: "movement" | "seasonRating" | "injury" | "minutes" | "contract" | "intervention";
    description: string;
    sourceId?: string;
  }>;
}

/**
 * Per-attribute delta between two or more reports: shows how each player
 * compares on the same attribute scale.
 */
export interface AttributeComparisonEntry {
  attribute: PlayerAttribute;
  domain: AttributeDomain;
  /** One value per report in the same order as the input array. */
  values: number[];
  /** Confidence ranges per report. */
  ranges: Array<[number, number]>;
  /** Highest value among reports. */
  best: number;
  /** Index of the report with the best value. */
  bestIndex: number;
}

/**
 * Summary object returned by `compareReports`.
 */
export interface ReportComparison {
  /** The report IDs that were compared, in order. */
  reportIds: string[];
  /** Player IDs corresponding to each report. */
  playerIds: string[];
  /** Attribute-by-attribute comparison rows. */
  attributes: AttributeComparisonEntry[];
  /** Per-report aggregate metrics. */
  metrics: ReportComparisonMetrics[];
  /** Textual summary of the key differences. */
  summaryText: string;
}

/**
 * Aggregate comparison metrics for a single report within a comparison set.
 */
export interface ReportComparisonMetrics {
  reportId: string;
  playerId: string;
  perceivedCAStars: number | null;
  perceivedPARange: [number, number] | null;
  estimatedValue: number;
  conviction: ConvictionLevel;
  strengthCount: number;
  weaknessCount: number;
  /** Average estimated attribute value across all assessments. */
  avgAttribute: number;
  /** Value-for-money score (0-100), if a transfer fee is provided. */
  valueScore: number | null;
  /** Position fit percentage (0-100), if calculated. */
  positionFit: number | null;
}
