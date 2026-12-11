/** Agency finance, staff, contracts, equipment and the operating ledger. */

import type { CareerTier } from "./careerProfile";
import type { GameDate, PlayerAttribute, Position } from "./player";

export type CareerPath = "club" | "independent";

export type IndependentTier = 1 | 2 | 3 | 4 | 5;

export type MarketTemperature = "hot" | "normal" | "cold" | "deadline";

export type ReportListingStatus = "active" | "sold" | "withdrawn" | "expired";

export type BidStatus = "pending" | "accepted" | "declined" | "expired" | "withdrawn";

export interface MarketplaceBid {
  id: string;
  listingId: string;
  clubId: string;
  amount: number;
  /** The club's first-copy price, before discounts for prior buyers. */
  firstCopyAmount?: number;
  placedWeek: number;
  placedSeason: number;
  expiryWeek: number;
  expirySeason: number;
  status: BidStatus;
  needMatchScore: number;
  /** When true, club is offering a premium to convert a non-exclusive listing to exclusive. */
  isExclusiveUpgrade?: boolean;
  /** Human-readable reason for the bid (position need, repeat buyer, accuracy, competition). */
  bidReason?: string;
}

export interface ReportListing {
  id: string;
  reportId: string;
  caseId?: string;
  price: number;
  isExclusive: boolean;
  targetClubId?: string;
  status: ReportListingStatus;
  buyerClubId?: string;
  listedWeek: number;
  listedSeason: number;
  bids: MarketplaceBid[];
  /** Only terminal auctions with no pending offers may store their receipts here. */
  settledBidArchive?: {
    version: 1;
    rows: SettledBidRow[];
  };
  biddingEndsWeek: number;
  biddingEndsSeason: number;
  /** One non-exclusive listing may deliver the same report to several clubs. */
  deliveryIds?: string[];
}

export type SettledBidRow = [
  clubId: string, amount: number, placedSeason: number, placedWeek: number,
  expirySeason: number, expiryWeek: number, status: Exclude<BidStatus, "pending">,
  needMatchScore: number, firstCopyAmount: number | null,
  isExclusiveUpgrade: boolean | null, bidReason: string | null,
];

export interface PlacementFeeRecord {
  id: string;
  playerId: string;
  clubId: string;
  transferFee: number;
  earnedFee: number;
  hasSellOnClause: boolean;
  sellOnPercentage: number;
  week: number;
  season: number;
}

export type RetainerStatus = "active" | "suspended" | "cancelled";

export interface RetainerBrief {
  focus: "academy" | "firstTeam" | "data" | "open";
  targetPositions: Position[];
  ageRange: [number, number];
  minimumReportQuality: number;
  country?: string;
  description: string;
}

export interface StaffFeeUnit {
  employeeId: string;
  sourceId: string;
  /** Zero-based position among all contracted units, including the owner's work. */
  unit: number;
}

export interface RetainerContract {
  id: string;
  /** The employee who brought this offer to the agency, when recorded. */
  sourcedByEmployeeId?: string;
  staffFeeUnits?: StaffFeeUnit[];
  clubId: string;
  tier: 1 | 2 | 3 | 4 | 5;
  monthlyFee: number;
  requiredReportsPerMonth: number;
  reportsDeliveredThisMonth: number;
  status: RetainerStatus;
  brief?: RetainerBrief;
  offeredWeek?: number;
  offeredSeason?: number;
  offerExpiresWeek?: number;
  offerExpiresSeason?: number;
  startWeek?: number;
  startSeason?: number;
  termMonths?: number;
  /** Next four-week invoice/quota settlement for this specific contract. */
  nextSettlementWeek?: number;
  nextSettlementSeason?: number;
  /** End of the current commercial term, when renewal is evaluated. */
  termEndsWeek?: number;
  termEndsSeason?: number;
  deliveredReportIds?: string[];
  averageDeliveredQuality?: number;
  consecutivePeriodsMet?: number;
  consecutivePeriodsMissed?: number;
}

export type AgencyEmployeeRole = "scout" | "analyst" | "administrator" | "relationshipManager" | "mentee";

// --- Employee Skill System ---

export type ScoutEmployeeSkill = "coverage" | "accuracy" | "potential";

export type AnalystSkill = "insightDepth" | "patternRecognition" | "efficiency";

export type AdministratorSkill = "costControl" | "organization" | "paperwork";

export type RelationshipManagerSkill = "prospecting" | "clientRetention" | "negotiation";

export type EmployeeSkillName =
  | ScoutEmployeeSkill
  | AnalystSkill
  | AdministratorSkill
  | RelationshipManagerSkill;

export interface EmployeeSkills {
  skill1: number; // 1-20 scale
  skill2: number;
  skill3: number;
  xp1: number;
  xp2: number;
  xp3: number;
}

export interface EmployeeTraining {
  skillIndex: 1 | 2 | 3;
  skillName: string;
  weeksRemaining: number;
  cost: number;
}

export interface AgencyEmployee {
  id: string;
  name: string;
  role: AgencyEmployeeRole;
  quality: number;
  salary: number;
  /** 0-100 confidence that compensation is fair; drives retention and output. */
  paySatisfaction?: number;
  /** Whole pounds earned but unpaid, plus the fractional remainder of the running pay period. */
  accruedPay?: { amount: number; remainder: number; periodWeeks: number; through: GameDate };
  morale: number;
  fatigue: number;
  // --- Phase 2 fields ---
  hiredWeek: number;
  hiredSeason: number;
  regionSpecialization?: string;
  positionSpecialization?: string;
  /** IDs of bounded staff work products awaiting or completing player review. */
  workProductsGenerated?: string[];
  /** @deprecated Migrated to workProductsGenerated at the save boundary. */
  reportsGenerated?: string[];
  currentAssignment?: EmployeeAssignment;
  experience: number;
  /** Original application. Retained through training and promotion. */
  recruitment?: {
    candidateId: string;
    yearsExperience: number;
    level: "trainee" | "practitioner" | "senior";
    startingSkills: EmployeeSkills;
    hiringSource?: string;
  };
  weeklyLog: EmployeeLogEntry[];
  // --- Phase 4 fields ---
  regionFocusWeeks: number;
  /** Completed weeks of regional fieldwork retained between postings. */
  regionalExperience?: Record<string, number>;
  onLeave?: boolean;
  leaveReturnWeek?: number;
  // --- Phase 5 fields ---
  skills?: EmployeeSkills;
  activeTraining?: EmployeeTraining;
  lastTrainingCompletion?: GameDate;
}

export type ClientAdviceDecision = "invite" | "watchAgain" | "pass" | "insufficient";

/** The agreed commission, frozen at acceptance so later changes to a vacancy do not rewrite the question. */
export interface ClientQuestion {
  kind: "trialReadiness" | "roleFit" | "comparison" | "secondWatch" | "alternative";
  prompt: string;
  decisionContext: string;
  scope: "single" | "comparison";
  evidenceRule: "retained" | "commissionVisit";
  positions: Position[];
  maxAge: number;
  country?: string;
  minimumSources: number;
  roleAttributes?: PlayerAttribute[];
}

export interface ClientAdviceInput {
  decision: ClientAdviceDecision;
  playerId: string;
  observationIds: string[];
  retainerContractId?: string;
}

export interface ClientAdviceReceipt extends ClientAdviceInput {
  sourceIds: string[];
  citations: { id: string; playerId: string; sourceId: string; label: string; attributes?: PlayerAttribute[] }[];
  date: GameDate;
  feePaid: number;
  qualityScore: number;
  nextStep: "trialConsideration" | "anotherWatch" | "seekAlternative" | "closedWithoutOpinion";
}

export interface ClientFieldwork {
  id: string;
  kind: "brief" | "repeat" | "grassroots";
  briefId?: string;
  parentId?: string;
  clubId: string;
  playerId: string;
  comparisonPlayerId?: string;
  question?: ClientQuestion;
  advice?: ClientAdviceReceipt;
  visit?: import("../../finance/clientCoverage").ClientCoverageVisit;
  fee: number;
  opened: GameDate;
  due: GameDate;
  status: "active" | "delivered" | "expired" | "withdrawn";
  employeeId?: string;
  delegated?: GameDate;
  staffNote?: { employeeName: string; employeeId?: string; sourceId?: string; subjectName?: string; date: GameDate; readings: string[]; attributes?: PlayerAttribute[] };
  verifyingFrom?: GameDate;
  verifiedObservationId?: string;
  reportId?: string;
  closed?: GameDate;
  clientResponse?: string;
}

export interface EmployeeAssignment {
  /** Owner's standing instruction to cover a conflicting fixture in this territory. */
  coverFixtureClashes?: true;
  /** Keep discoveries for the agency when other clients have outstanding briefs. */
  searchIntent?: "independent";
  /** Reserved until the named client watch has been filed or the commission closes. */
  fieldworkId?: string;
  /** A one-week visit to a placed player replaces ordinary coverage, then restores it. */
  placementCheckId?: string;
  resumeAfterPlacementCheck?: Omit<EmployeeAssignment, "placementCheckId" | "resumeAfterPlacementCheck" | "fieldworkId">;
  type: "scoutRegion" | "scoutPlayer" | "analyzeReports" | "manageClients" | "adminDuties" | "idle";
  targetRegion?: string;
  targetPlayerId?: string;
  targetClubId?: string;
  assignedWeek: number;
  assignedSeason: number;
}

export interface EmployeeLogEntry {
  week: number;
  season: number;
  action: string;
  result?: string;
  workProductId?: string;
  /** @deprecated Legacy employee reports only. */
  reportId?: string;
}

export type StaffScoutingSignalCategory =
  | "role"
  | "performance"
  | "pathway"
  | "availability"
  | "market";

export interface StaffScoutingSignal {
  id: string;
  /** The football evidence can be dated to a season, or to a specific recorded week. */
  evidenceDate?: { season: number; week?: number };
  category: StaffScoutingSignalCategory;
  statement: string;
  source:
    | "competitionRecord"
    | "liveCoverage"
    | "videoReview"
    | "networkCheck"
    | "legacyEstimate";
  confidence: "limited" | "working" | "strong";
}

/**
 * Employee scouting never enters the player's authored report history.
 * These bounded leads use public football context and require one explicit
 * player review before they can satisfy agency-client work.
 */
export interface StaffScoutingWorkProduct {
  id: string;
  /** Dated attendance underlying a delegated report; a hired observer never creates owner evidence. */
  fixtureVisit?: {
    witness?: import("../../finance/fixtureWitness").StaffWitness;
    id: string; day: number; groundId?: string; groundName?: string; tournamentId?: string; firstAgencySighting?: boolean; originalWatchSourceId?: string;
    kind: "associate" | "employee"; fee: number;
    attribute: PlayerAttribute; low: number; high: number;
    disagreement?: string;
  };
  fieldworkType?: "regionalSearch" | "targetCheck";
  /** The owner first retained this regional discovery before acquiring other evidence. */
  originatedOn?: GameDate;
  clientReputationChange?: number;
  subjectName?: string;
  clientCommitment?: { kind: "retainer" | "consulting"; id: string };
  /** Actual agency standing earned on the prospect's first youth registration, including fee-free signings. */
  youthRegistration?: GameDate & { movementId: string; playerName: string; reputationChange: number };
  seniorRegistrations?: import("./signingCredit").SigningCredit[];
  playerId: string;
  employeeId: string;
  employeeName: string;
  clientClubId?: string;
  createdWeek: number;
  createdSeason: number;
  status: "awaitingReview" | "keptPrivate" | "passedPrivate" | "approved" | "rejected" | "delivered" | "archived";
  /** Registry identity at the time a scout covered an unsigned prospect. */
  unsignedYouthId?: string;
  coverageCountry?: string;
  triagedWeek?: number;
  triagedSeason?: number;
  qualityScore: number;
  signals: StaffScoutingSignal[];
  limitation: string;
  suggestedConviction: "monitor" | "investigate" | "priorityFollowUp";
  reviewerId?: string;
  reviewedWeek?: number;
  reviewedSeason?: number;
  reviewPriority?: "critical" | "high" | "standard" | "internal";
  reviewDebtPenalty?: number;
  signedOffQualityScore?: number;
  reviewPriorityReason?: string;
  reviewDeadlineWeek?: number;
  reviewDeadlineSeason?: number;
}

export type AnalystEvidenceCategory =
  | "attributeCoverage"
  | "confidenceDiscipline"
  | "riskFraming"
  | "roleFit"
  | "marketContext";

export type AnalystReviewBias =
  | "coverageFirst"
  | "skeptical"
  | "roleSpecialist"
  | "marketPragmatist"
  | "balanced";

/**
 * A bounded piece of analyst work waiting to be incorporated into a report.
 * It contains only conclusions drawn from player-visible report evidence.
 */
export interface AnalystReviewArtifact {
  id: string;
  analystEmployeeId: string;
  analystName: string;
  createdWeek: number;
  createdSeason: number;
  status: "available" | "consumed";
  scope: "reportRevision" | "nextEligibleReport";
  /** Existing immutable revision that the analyst reviewed. */
  sourceReportId?: string;
  targetPlayerId?: string;
  targetCaseId?: string;
  targetBriefId?: string;
  evidenceCategory: AnalystEvidenceCategory;
  bias: AnalystReviewBias;
  biasDisclosure: string;
  critique: string;
  /** Additive report-craft points. Always bounded by the analyst review engine. */
  craftQualityBonus: number;
  consumedByReportId?: string;
  consumedWeek?: number;
  consumedSeason?: number;
}

/** Self-contained audit snapshot retained on the report after token consumption. */
export interface AppliedAnalystReview {
  artifactId: string;
  analystEmployeeId: string;
  analystName: string;
  sourceReportId?: string;
  evidenceCategory: AnalystEvidenceCategory;
  bias: AnalystReviewBias;
  biasDisclosure: string;
  critique: string;
  craftQualityBonus: number;
}

export interface EmployeeEvent {
  id: string;
  type: "poaching" | "trainingRequest" | "personalIssue" | "breakthrough";
  employeeId: string;
  description: string;
  options: EmployeeEventOption[];
  deadline: number;
  deadlineSeason: number;
}

export interface EmployeeEventOption {
  label: string;
  cost?: number;
  moraleChange: number;
  effect: "matchSalary" | "grantLeave" | "denyLeave" | "fundTraining" | "declineTraining" | "acceptPoach" | "ignore";
  /** Agreed monthly salary for salary-related options. */
  salary?: number;
}

export interface ClientRelationship {
  clubId: string;
  satisfaction: number;
  totalReportsDelivered: number;
  totalRevenue: number;
  tenureWeeks: number;
  preferences: ClientPreference[];
  status: "prospect" | "active" | "cooling" | "lost";
  lastInteractionWeek: number;
  lastInteractionSeason: number;
  failedContracts?: number;
}

export type ClientPreference = "youth" | "firstTeam" | "data" | "physical" | "technical" | "specificPosition";

export interface PitchResult {
  success: boolean;
  message: string;
  offeredContract?: RetainerContract;
}

export interface SatelliteOffice {
  id: string;
  region: string;
  monthlyCost: number;
  qualityBonus: number;
  maxEmployees: number;
  employeeIds: string[];
  openedWeek: number;
  openedSeason: number;
}

export interface AwardRecord {
  citation?: string;
  /** Actual personal standing after the career's reputation cap. */
  standingChange?: number;
  playerId?: string;
  clubId?: string;
  fixtureId?: string;
  season: number;
  type: "scoutOfYear" | "bestAgency" | "discoveryOfYear";
  title: string;
  reputationBonus: number;
  cashBonus: number;
}

export interface ConsultingDeliverable {
  type: "reports" | "analysis" | "presentation";
  description: string;
  required: number;
  delivered: number;
}

export type OfficeTier = "home" | "coworking" | "small" | "professional" | "hq";

export interface Office {
  tier: OfficeTier;
  monthlyCost: number;
  qualityBonus: number;
  maxEmployees: number;
}

export interface CourseEffect {
  type: "skillBonus" | "attributeBonus" | "perkUnlock" | "tierGate" | "reputationBonus";
  target?: string;
  value: number;
}

export interface Course {
  id: string;
  name: string;
  description: string;
  cost: number;
  durationWeeks: number;
  prerequisites: string[];
  minTier: CareerTier;
  effects: CourseEffect[];
  category: "coaching" | "scouting" | "business" | "specialization";
}

export interface CourseEnrollment {
  courseId: string;
  startWeek: number;
  startSeason: number;
  completionWeek: number;
  completionSeason: number;
  /** Study sessions completed through the Planner. */
  studyWeeksCompleted: number;
  /** Required study sessions; normally the catalog duration. */
  requiredStudyWeeks: number;
}

export type LifestyleLevel = 1 | 2 | 3 | 4 | 5;

export interface LifestyleConfig {
  level: LifestyleLevel;
  monthlyCost: number;
  networkingBonus: number;
  salaryOfferBonus: number;
}

export type LoanType = "business" | "equipment" | "emergency";

export interface Loan {
  id: string;
  type: LoanType;
  principal: number;
  monthlyInterestRate: number;
  remainingBalance: number;
  monthlyPayment: number;
  startWeek: number;
  startSeason: number;
  termMonths?: number;
  nextPaymentWeek?: number;
  nextPaymentSeason?: number;
  paymentsMade?: number;
  missedPayments?: number;
  arrears?: number;
  status?: "active" | "delinquent" | "defaulted";
}

export type ConsultingType = "transferAdvisory" | "youthAudit" | "dataPackage" | "talentWorkshop";

export type ConsultingStatus = "active" | "completed" | "failed" | "expired";

export interface ConsultingContract {
  staffFeeUnits?: StaffFeeUnit[];
  id: string;
  clubId: string;
  type: ConsultingType;
  fee: number;
  deadline: number;
  deadlineSeason: number;
  status: ConsultingStatus;
  deliverables?: ConsultingDeliverable[];
  offeredWeek?: number;
  offeredSeason?: number;
  offerExpiresWeek?: number;
  offerExpiresSeason?: number;
  acceptedWeek?: number;
  acceptedSeason?: number;
  deliveredReportIds?: string[];
}

export type EconomicEventType = "marketCrash" | "tvDealBonanza" | "ffpInvestigation" | "newOwnership" | "wageCap";

export interface EconomicEvent {
  id: string;
  type: EconomicEventType;
  description: string;
  multiplier: number;
  startWeek: number;
  startSeason: number;
  durationWeeks: number;
}

export type EquipmentSlot = "notebook" | "video" | "travel" | "network" | "analysis";

export type EquipmentItemId = string;

export interface EquipmentLoadout {
  notebook: EquipmentItemId;
  video: EquipmentItemId;
  travel: EquipmentItemId;
  network: EquipmentItemId;
  analysis: EquipmentItemId;
}

export interface EquipmentInventory {
  /** All items the scout has purchased (can re-equip without repurchasing). */
  ownedItems: EquipmentItemId[];
  /** Currently equipped items per slot. */
  loadout: EquipmentLoadout;
}

export interface FinancialRecord {
  vacancyRoleDecisions?: Array<import("../../finance/clubRoleDemand").VacancyRoleReply & {vacancyId:string}>;
  territoryStatements?: import("../../finance/territoryStatements").TerritoryStatement[];
  /** Outstanding appointments only. Completed work remains in the ordinary staff report and ledger. */
  ordinaryFixtureBookings?: import("../../finance/ordinaryFixtureCoverage").OrdinaryFixtureBooking[];
  declinedStandingFixtures?: { week: number; season: number; eventIds: string[] };
  territoryTrials?: import("../../finance/territoryTrials").TerritoryTrial[];
  tournamentAccreditations?: string[];
  touchlineCamera?: GameDate;
  /** Date the agency hired a dedicated match videographer for automatic multi-angle tape capture. */
  videographerHired?: GameDate;
  goalkeeperMandate?: import("./goalkeeperMandate").GoalkeeperMandate;
  goalkeeperMandateHistory?: import("./goalkeeperMandate").GoalkeeperMandate[];
  pendingGoalkeeperVacancy?: { clubId:string; movementId:string; departed:{id:string;firstName:string;lastName:string};
    remainingKeeperIds:string[]; season:number };
  pendingMandateVacancies?: import("./goalkeeperMandate").PendingMandateVacancy[];
  seniorScoutingCall?: import("./seniorIntroduction").SeniorScoutingCall;
  /** Original dated sources already recalled by a director during their eligibility window. */
  seniorCallbackHistory?: Array<GameDate & { sourceId: string; clubId: string }>;
  /** Current balance. */
  balance: number;
  /** Monthly income (salary). */
  monthlyIncome: number;
  /** Monthly expenses breakdown. */
  expenses: Record<ExpenseType, number>;
  /** @deprecated Use `equipment` loadout instead. Kept for save migration. */
  equipmentLevel: number;
  /** History of transactions. */
  transactions: {
    week: number;
    season: number;
    amount: number;
    description: string;
    /** Opening principal is balance-sheet state, not earned career income. */
    kind?: "openingBalance";
    /** Stable audit/idempotency key for movements and zero-value contract events. */
    referenceId?: string;
    /** Player-facing classification used by summaries and audit checks. */
    category?: "salary" | "clientRevenue" | "placement" | "operatingCost" | "debt" | "asset" | "bonus" | "opening";
    counterpartyId?: string;
    /** Tournament which incurred this entry, including local introductions and credentials. */
    territoryEventId?: string;
    /** Identified costs within this posted debit. Central overhead remains unallocated. */
    territoryCosts?: Array<{ country: string; amount: number }>;
    /** Attribution of this existing cash entry to one employee. */
    employeeCredit?: {
      employeeId: string;
      kind: "salary" | "training" | "otherCost" | "placement" | "clientFee";
      label?: string;
    };
    employeeShares?: Array<{ employeeId: string; amount: number; sources: string[]; units: number; totalUnits: number }>;
    /** Paid delivery evidence when sales credit for the cash belongs to another employee. */
    contributingWorkIds?: string[];
  }[];
  /**
   * Monotonic ordinal for player-triggered financial actions. It is persisted
   * so repeated actions in one week remain unique and save/reload deterministic.
   */
  actionSequence?: number;
  /** Retains counts after individual analyst artifacts age out of their short queue. */
  employeeAnalystUses?: Record<string, number>;
  employeeRetainersWon?: Record<string, number>;
  /** 5-slot equipment loadout and owned items. */
  equipment?: EquipmentInventory;

  // --- Economics Revamp Fields ---

  /** Career path this financial record tracks. */
  careerPath: CareerPath;
  /** Independent tier (only for independent path). */
  independentTier?: IndependentTier;

  // Revenue tracking
  reportSalesRevenue: number;
  placementFeeRevenue: number;
  retainerRevenue: number;
  consultingRevenue: number;
  sellOnRevenue: number;
  bonusRevenue: number;

  // Contracts & records
  retainerContracts: RetainerContract[];
  activeLoan?: Loan;
  /** Earliest date another loan may originate, including after a full payoff. */
  nextLoanEligibleAt?: GameDate;
  placementFeeRecords: PlacementFeeRecord[];
  /** Explicitly negotiated independent placement terms. Earlier settlements keep their original terms. */
  agencyPlacementAgreements?: import("./agencyPlacement").AgencyPlacementAgreement[];
  reportListings: ReportListing[];
  consultingContracts: ConsultingContract[];

  // Assets
  office: Office;
  employees: AgencyEmployee[];
  formerEmployees?: import("../../finance/employeeDeparture").FormerAgencyEmployee[];
  /** Only the current four-week list needs to remember who already signed. */
  recruitmentWindow?: { season: number; startWeek: number; acceptedCandidateIds: string[] };
  /** Employee scouting leads kept separate from player-authored reports. */
  staffWorkProducts: StaffScoutingWorkProduct[];
  clientFieldwork?: ClientFieldwork[];
  declinedClientOfferIds?: string[];
  /** Bounded review queue and recent consumption audit for agency analysts. */
  analystReviews: AnalystReviewArtifact[];
  /** Last employee lifecycle tick, preventing duplicate manual/batch processing. */
  lastEmployeeEconomicsWeek?: { week: number; season: number };
  /** Last period whose staff assignments and review queue were resolved together. */
  lastEmployeeWorkWeek?: { week: number; season: number };
  lifestyle: LifestyleConfig;
  completedCourses: string[];
  activeEnrollment?: CourseEnrollment;
  ownedVehicle?: { name: string; value: number; travelBonus: number };

  // Pending offers (generated weekly, accepted/declined by player)
  pendingRetainerOffers: RetainerContract[];
  /** Recent paid pitches, retained until their six-week cooldown expires. */
  clientPitchHistory?: { clubId: string; pitchedAt: GameDate; eligibleAt: GameDate; evidenceId?: string }[];
  pendingConsultingOffers: ConsultingContract[];

  // Market state
  marketTemperature: MarketTemperature;
  activeEconomicEvents: EconomicEvent[];

  // --- Agency overhaul fields ---
  clientRelationships: ClientRelationship[];
  pendingEmployeeEvents: EmployeeEvent[];
  satelliteOffices: SatelliteOffice[];
  awards: AwardRecord[];

  // --- B2: Economy / Loans ---
  /** @deprecated Legacy debt collection migrated into `activeLoan`. */
  loans: BusinessLoan[];
  /** Starter bonus tracking for new career onboarding. */
  starterBonus: StarterBonus;

  // --- B9: Specialization Income ---
  /** Advisory income earned for completed work in the last financial period. */
  specUniqueIncome?: number;
  /**
   * Youth Scout tier 3+: number of active academy partnerships (max 3).
   * Each pays 500 for a placed prospect at a distinct club during the period.
   */
  academyPartnerships?: number;
  /**
   * Regional Scout tier 3+: region the scout is paid to provide intelligence on.
   * Clubs pay 300 for a report backed by new observations in the assigned region.
   */
  regionalExpertiseRegion?: string;

  // --- Deep Systems Overhaul ---
  /** Credit score 0-100, affects loan terms. */
  creditScore?: number;
  /** Current financial distress level. */
  distressLevel?: DistressLevel;
  /** Number of consecutive weeks in negative balance. */
  weeksInDistress?: number;
  /** Dated, settled cash balances in the current independent-agency insolvency streak. */
  agencySolvency?: {
    lastReviewed: GameDate;
    nextReview: GameDate;
    closes: (GameDate & { balance: number })[];
    status: "atRisk" | "cleared" | "bankrupt";
  };
  /** Number of failed client contracts. */
  failedContractCount?: number;
  /** Club IDs permanently blacklisted due to repeated failures. */
  blacklistedClubs?: string[];
  /** Weeks remaining in bankruptcy recovery cooldown. */
  bankruptcyRecoveryCooldown?: number;
  /** Four-week strategic posture for independent agency leadership. */
  agencyStrategyState?: import("../../finance/agencyStrategyState").AgencyStrategyState;
}

export type DistressLevel = "healthy" | "warning" | "distressed" | "critical" | "bankruptcy";

export interface BusinessLoan {
  id: string;
  /** Original principal amount. */
  principal: number;
  /** Remaining balance to repay. */
  remainingBalance: number;
  /** Monthly interest rate as a decimal (e.g. 0.03 = 3%). */
  monthlyInterestRate: number;
  /** Week the loan was taken out. */
  originWeek: number;
  /** Season the loan was taken out. */
  originSeason: number;
}

export interface StarterBonus {
  /** Whether the 50% first-report-sold bonus has been consumed. */
  firstReportBonusUsed: boolean;
  /** Whether the 25% first-placement-fee bonus has been consumed. */
  firstPlacementBonusUsed: boolean;
  /** Weeks remaining for the introductory league stipend (0 = exhausted). */
  starterStipendWeeksRemaining: number;
}

export type ExpenseType =
  | "rent"
  | "travel"
  | "subscriptions"
  | "equipment"
  | "npcSalaries"
  | "other"
  | "lifestyle"
  | "officeCost"
  | "employeeSalaries"
  | "marketing"
  | "loanPayment"
  | "courseFees"
  | "insurance";
