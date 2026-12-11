import type { CareerDismissal } from "@/engine/career/careerAttempt";
import type {
  ActionableGossipItem,
  Activity,
  AgencyEmployeeRole,
  BatchAdvanceResult,
  BoardMeetingApproach,
  CardEvent,
  CareerPath,
  Club,
  ClientAdviceInput,
  ConsultingContract,
  ConvictionLevel,
  DataSubscriptionTier,
  DiscoveryRecord,
  EmployeeAssignment,
  Fixture,
  FocusSelection,
  GameState,
  JobOffer,
  WatchlistTag,
  Position,
  ShadowSquadRole,
  InitialAssessmentInput,
  GossipAction,
  LeaderboardEntry,
  LegacyProfile,
  League,
  LifestyleLevel,
  LoanType,
  ManagerMeetingApproach,
  MatchPhase,
  NarrativeEvent,
  NewGameConfig,
  NPCScout,
  NPCScoutReport,
  Observation,
  OfficeEquipmentTier,
  OfficeTier,
  Player,
  PlayerMatchRating,
  QuickScoutPriorities,
  RetainerContract,
  RivalScout,
  ScoutSkill,
  ScoutDevelopmentLesson,
  ScoutPerformanceSnapshot,
  ScoutReport,
  EvidenceClassificationId,
  ObservationHalftimeApproach,
  ScoutingQuestionId,
  SeasonEvent,
  Specialization,
  SeniorReportFiling,
  StructuredReportInput,
  Territory,
  TravelBudgetTier,
  TravelPosture,
  WeekSimulationState,
} from "@/engine/core/types";
import type { WeeklyWorkerTelemetry } from "@/engine/core/weeklyTransactionProtocol";
import type { LeadershipResponsibilityChoice } from "@/engine/career/leadership";
import type { CareerRecoveryPlanId } from "@/engine/career/recovery";
import type { DashboardActionTarget } from "@/engine/dashboard/types";
import type { EquipmentItemId } from "@/engine/finance";
import type { InsightActionId, InsightActionResult } from "@/engine/insight/types";
import type {
  ObservationSession,
  SessionFlaggedMoment,
  LensType,
} from "@/engine/observation/types";
import type { ReflectionResult } from "@/engine/observation/reflection";
import type { ScenarioProgress } from "@/engine/scenarios";
import type { WeeklyIntentId, DelegationPolicyId } from "@/engine/core/weeklyStrategy";
import type { OpeningCaseChoiceId } from "@/engine/youth/openingCase";
import type {
  SaveArchiveSummary,
  SaveRecord,
  SaveRecoveryNotice,
  SaveUnavailableNotice,
} from "@/lib/db";
import type {
  PersistentCloudSyncStatus,
  SaveConflict,
  SaveSource,
} from "@/lib/saveProvider";

/**
 * Dependency-neutral public contract for the Zustand game store.
 *
 * Action factories depend on this type-only module instead of importing the
 * store implementation that composes them, preventing an implementation cycle.
 */
export interface PendingCalendarActivity extends Pick<Activity, "scoutingQuestionId" | "scoutingQuestionIds" | "eyeTestFollowUp" | "excludeFromFootage" | "staffReferralWatch"> {
  type: string;
  targetId?: string;
  label: string;
}

export type GameScreen =
  | "mainMenu"
  | "newGame"
  | "dashboard"
  | "calendar"
  | "match"
  | "observation"
  | "openingDiscovery"
  | "matchSummary"
  | "watchlist"
  | "playerComparison"
  | "scoutedArchive"
  | "playerProfile"
  | "playerDatabase"
  | "reportWriter"
  | "reportHistory"
  | "career"
  | "network"
  | "settings"
  | "inbox"
  | "npcManagement"
  | "internationalView"
  | "discoveries"
  | "leaderboard"
  | "analytics"
  | "performance"
  | "fixtureBrowser"
  | "youthScouting"
  | "alumniDashboard"
  | "finances"
  | "handbook"
  | "futureRoadmap"
  | "achievements"
  | "scenarioSelect"
  | "hallOfFame"
  | "demoEnd"
  | "equipment"
  | "agency"
  | "weekSimulation"
  | "training"
  | "rivals"
  | "reportComparison"
  | "negotiation"
  | "seasonAwards"
  | "freeAgents";

export type SaveSlotSummary = Omit<
  SaveRecord,
  "state" | "schemaVersion" | "rulesVersion" | "buildVersion"
> & {
  source: SaveSource;
  recovery?: SaveRecoveryNotice;
  unavailable?: SaveUnavailableNotice;
  localUnavailable?: SaveUnavailableNotice;
};

export interface SaveConflictState {
  slot: number;
  conflict: SaveConflict;
}

export interface WeekSummary {
  developmentLessons?: ScoutDevelopmentLesson[];
  /**
   * Screen that should open after the player acknowledges this summary.
   * End-of-season processing uses this to preserve the causal order:
   * completed week, earned milestone, then season review.
   */
  continueScreen?: GameScreen;
  fatigueChange: number;
  reputationChange: number;
  skillXpGained: Record<string, number>;
  attributeXpGained: Record<string, number>;
  matchesAttended: number;
  reportsWritten: number;
  meetingsHeld: number;
  newMessages: number;
  rivalAlerts: number;
  financeSummary?: { income: number; expenses: number } | null;
  activityQualities: Array<{
    activityType: string;
    tier: string;
    narrative: string;
  }>;
  playersDiscovered: number;
  observationsGenerated: number;
}

export interface ClubStanding {
  clubId: string;
  clubName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  zone: "promotion" | "relegation" | "normal";
}

export interface GameStoreState {
  respondToPlacementCheck: (eventId: string, choice: "visit" | "file") => void;
  adviseYouthPlacement: (youthId: string, advice: { kind: "recommend"; offerId: string } | { kind: "wait" | "decline" }) => void;
  chooseYouthAgencyTerms: (reportId: string, choice: import("@/engine/core/types/agencyPlacement").AgencyPlacementQuote["choice"]) => void;
  chooseAcademyCandidate: (briefId: string, choice: import("@/engine/youth/employerVacancy").VacancyChoice, playerId?: string, citedObservationId?: string, conditionId?: string) => void;
  delegatePlacementCheck: (eventId: string, employeeId: string) => void;
  currentScreen: GameScreen;
  setScreen: (screen: GameScreen) => void;
  openDashboardTarget: (target: DashboardActionTarget) => void;

  gameState: GameState | null;
  isLoaded: boolean;
  markDashboardItemViewed: (itemId: string, fingerprint?: string) => void;
  snoozeDashboardItemUntilNextWeek: (itemId: string, fingerprint?: string) => void;
  toggleDashboardItemPinned: (itemId: string, fingerprint?: string) => void;
  dismissDashboardItem: (itemId: string, fingerprint?: string) => void;
  syncDashboardVisibleItems: (visibleItemIds: string[]) => void;
  dismissDashboardInsight: (insightId: string, fingerprint?: string) => void;
  syncDashboardInsights: (insights: Array<{ id: string; fingerprint?: string }>) => void;

  activeMatch: {
    fixtureId: string;
    officialResult?: import("@/engine/core/weekly/types").OfficialFixture;
    commentaryOnly?: true;
    commentaryTargetId?: string | null;
    fieldwork?: import("@/engine/match/officialFieldworkTypes").OfficialFieldworkProgress;
    matchPositions?: Record<string, import("@/engine/core/types").Position>;
    homeStarterIds?: string[];
    awayStarterIds?: string[];
    phases: MatchPhase[];
    currentPhase: number;
    focusSelections: FocusSelection[];
  } | null;

  lastWeekSummary: WeekSummary | null;
  dismissWeekSummary: () => void;

  lastMatchResult: {
    fixtureId: string;
    focusedPlayerIds: string[];
    homeGoals: number;
    awayGoals: number;
    continueScreen: GameScreen;
    traitDiscoveries?: Array<{ playerName: string; trait: string }>;
    playerRatings?: Record<string, PlayerMatchRating>;
    cardEvents?: CardEvent[];
  } | null;

  selectedPlayerId: string | null;
  playerProfileOrigin: "watchlist" | "scoutedArchive" | "playerComparison" | "alumniDashboard" | null;
  portfolioReturnView: { search: string; filter: string; expanded: string; limit: number } | null;
  selectedFixtureId: string | null;
  saveSlots: SaveSlotSummary[];
  saveRecoveryCopies: SaveArchiveSummary[];
  saveSyncStatus: PersistentCloudSyncStatus;
  isSaving: boolean;
  isLoadingSave: boolean;
  /** Transient owner of a slot load, recovery restore, or conflict resolution. */
  activeSaveLoadId: number | null;
  saveConflict: SaveConflictState | null;
  isResolvingSaveConflict: boolean;
  autosaveError: string | null;
  saveRecoveryNotice: string | null;
  careerDismissal: CareerDismissal | null;
  dismissCareerDismissal: () => void;

  selectedScenarioId: string | null;
  setSelectedScenario: (id: string | null) => void;
  scenarioProgress: ScenarioProgress | null;
  scenarioOutcome: "victory" | "failure" | null;
  scenarioOutcomeScenarioId: string | null;
  dismissScenarioOutcome: () => void;

  pendingCelebration: {
    tier: "minor" | "major" | "epic";
    title: string;
    description: string;
  } | null;
  dismissCelebration: () => void;
  acknowledgeCareerMoment: (momentId: string) => void;
  suppressCareerMoments: (reason?: string) => void;
  suppressCareerMoment: (momentId: string, reason?: string) => void;
  dismissSeasonAwards: () => void;

  startNewGame: (config: NewGameConfig) => Promise<void>;
  loadGame: (state: unknown, recoveryNotice?: string, playerExperience?: import("@/lib/playerExperience").PlayerExperienceRecord, isCurrent?: () => boolean) => void | boolean | Promise<void | boolean>;
  saveGame: () => GameState | null;
  flushGameplaySave: () => Promise<void>;

  saveToSlot: (slot: number, name: string) => Promise<void>;
  loadFromSlot: (slot: number) => Promise<void>;
  deleteSlot: (slot: number) => Promise<void>;
  refreshSaveSlots: () => Promise<void>;
  refreshSaveSyncStatus: () => Promise<void>;
  restoreSaveRecoveryCopy: (archiveId: string) => Promise<void>;
  retryPendingSaveSync: () => Promise<void>;
  dismissSaveConflict: () => void;
  resolveSaveConflict: (slot: number, preferredSource: SaveSource) => Promise<void>;

  scheduleActivity: (activity: Activity, dayIndex: number) => void;
  setScoutDevelopmentFocus: (skill: ScoutSkill) => void;
  scheduleScoutPractice: (playerId: string, dayIndex: number, exercise?: import("@/engine/scout/practiceExercises").PracticeCommitment, skill?: ScoutSkill) => boolean;
  unscheduleActivity: (dayIndex: number) => void;
  setWeeklyIntent: (intentId: WeeklyIntentId) => void;
  setDelegationPolicy: (policyId: DelegationPolicyId) => void;
  requestWeekAdvance: (fixturePolicy?: "standing") => void;
  advanceWeek: () => void;
  advanceWeekAsync: () => Promise<void>;
  isAdvancingWeek: boolean;
  /** Transient invocation ownership; never included in persisted GameState. */
  activeWeeklyTransactionId: number | null;
  lastWeeklyExecutionRoute: "worker" | "main-thread-fallback" | null;
  lastWeeklyWorkerTelemetry: WeeklyWorkerTelemetry | null;
  weeklyTransactionError: string | null;

  autoSchedule: (priorities?: QuickScoutPriorities) => void;
  batchAdvance: (weeks: number, priorities?: QuickScoutPriorities) => Promise<void>;
  delegateScouting: (npcScoutId: string, playerId: string) => void;
  resolveLeadershipResponsibility: (
    responsibilityId: string,
    choice: LeadershipResponsibilityChoice,
    npcScoutId?: string,
  ) => void;
  batchSummary: BatchAdvanceResult | null;
  dismissBatchSummary: () => void;

  resolveSeasonEvent: (eventId: string, choiceIndex: number) => void;

  weekSimulation: WeekSimulationState | null;
  startWeekSimulation: (fixturePolicy?: "standing") => void;
  continueToNextDecision: () => Promise<void>;
  deferWeekDecision: (id: string) => void;
  setPersonalVisit: (dayIndex: number, attend: boolean) => void;
  chooseSimulationInteraction: (
    optionId: string,
    focusedPlayerIds?: string[],
  ) => void;
  resolveTouchlineEncounter: (optionId: string) => void;
  fastTrackFamilyPitch: (playerId: string) => { ok: boolean; reason?: string; summary?: string };
  counterPitchClub: (playerId: string) => { ok: boolean; reason?: string; summary?: string };
  useScoutingEquipmentTool: (
    toolId: import("@/engine/finance/equipmentTools").ScoutingEquipmentToolId,
    playerId: string,
  ) => { ok: boolean; reason?: string; summary?: string };
  advanceDay: () => Promise<void>;
  fastForwardWeek: () => Promise<void>;

  scheduleMatch: (fixtureId: string, seniorCallId?: string, watchQuestionPlayerId?: string) => boolean;
  startMatch: (fixtureId: string, seniorCallId?: string) => void;
  advancePhase: () => void;
  chooseMatchVantage: (playerId: string | null, lens?: FocusSelection["lens"], area?: import("@/engine/fieldwork/areas").FieldArea) => void;
  interpretMatchMark: (sourceId:string,reading:import("@/engine/match/officialFieldworkTypes").OfficialScoutReading) => void;
  markMatchAccount: (sourceId: string) => void;
  undoMatchMark: (sourceId: string) => void;
  setFocus: (playerId: string, lens: FocusSelection["lens"]) => void;
  endMatch: () => void;

  activeSession: ObservationSession | null;
  sessionReturnScreen: GameScreen | null;
  lastReflectionResult: ReflectionResult | null;
  startObservationSession: (
    activityType: string,
    playerPool: Array<{ playerId: string; name: string; position: string }>,
    targetPlayerId?: string,
    options?: {
      activityInstanceId?: string;
      returnScreen?: GameScreen;
      contactId?: string;
    },
  ) => void;
  beginSession: () => void;
  setSessionScoutingQuestion: (questionId: ScoutingQuestionId) => void;
  chooseTouchlineAction: (choice: "introduction" | "stay") => void;
  checkContactClaim: (playerId: string, claimId: string) => void;
  advanceSessionPhase: () => void;
  fileRoutineVisit: () => boolean;
  draftFieldReading: (factId:string,reading:import("@/engine/fieldwork/account").FieldReading) => void;
  addFieldReading: (factId:string, reading:import("@/engine/fieldwork/account").FieldReading) => boolean;
  undoFieldMark: (factId:string) => boolean;
  fileFieldFact: (factId:string) => boolean;
  chooseFieldFocus: (alias:number | null, area?: import("@/engine/fieldwork/areas").FieldArea) => void;
  chooseFieldPitch: (pitchId:string) => void;
  selectFieldworkSubject: (playerId: string) => void;
  completeFieldworkPassage: (sessionId: string, phaseIndex: number) => void;
  finishFieldwork: (subject?: string | null) => boolean;
  keepFieldworkPlan: (sessionId: string, activity: Activity) => void;
  dismissFieldworkPlan: (sessionId: string) => void;
  allocateSessionFocus: (playerId: string, lens: LensType) => void;
  removeSessionFocus: (playerId: string) => void;
  markEyeTestObservation: (input: import("@/engine/core/types").EyeTestMarkInput) => boolean;
  flagSessionMoment: (
    momentId: string,
    reaction: SessionFlaggedMoment["reaction"],
  ) => void;
  setSessionHalftimeApproach: (approach: ObservationHalftimeApproach) => void;
  classifySessionEvidence: (
    cueId: string,
    classification: EvidenceClassificationId,
  ) => void;
  selectDialogueOption: (nodeId: string, optionId: string) => void;
  selectDataPoint: (pointId: string) => void;
  selectStrategicChoice: (choiceId: string) => void;
  addSessionNote: (note: string) => void;
  endObservationSession: (openingLeadPlayerId?: string | null) => void;
  resolveOpeningDiscoveryChoice: (choiceId: OpeningCaseChoiceId) => void;

  useInsight: (actionId: InsightActionId) => boolean;
  lastInsightResult: InsightActionResult | null;
  dismissInsightResult: () => void;

  startReport: (playerId: string) => void;
  sendSeniorIntroduction: (playerId: string, clubId: string, choice: "guaranteed" | "upside", quoteId: string, reportId?: string, conditionId?: string) => void;
  closeSeniorScoutingCall: (id: string, passReportId?: string) => void;
  endorseVacancyFieldReport: (callId: string, workId: string) => void;
  askTrialEnquiry: (vacancyId: string, playerId: string, topic: import("@/engine/finance/trialEnquiries").TrialEnquiryTopic) => Promise<void>;
  saveTrialComparison: (input: import("@/engine/finance/trialComparisonRecords").TrialComparisonInput) => Promise<void>;
  applyProspectBackingDecision: (caseId: string, decision: import("@/engine/core/types/prospectBacking").ProspectBackingDecision) => Promise<void>;
  bookBackingVisit: (caseId: string, fixtureId: string, observerId: string) => Promise<void>;
  submitVacancyLoan: (callId: string, playerId: string, reportId: string, conditionId?: string) => Promise<void>;
  enquirePlacementMinutes: (playerId: string, clubId: string) => Promise<void>;
  submitReport: (
    conviction: ConvictionLevel,
    summary: string,
    strengths: string[],
    weaknesses: string[],
    structured?: StructuredReportInput,
    initialAssessment?: InitialAssessmentInput,
    seniorAction?: "pass" | SeniorReportFiling,
    urgentRequestId?: string,
  ) => void;

  chooseCareerRecovery: (planId: CareerRecoveryPlanId) => void;
  acceptJob: (offerId: string) => void;
  declineJob: (offerId: string) => void;

  markMessageRead: (messageId: string) => void;
  markAllRead: () => void;

  handleGossipAction: (gossipId: string, action: GossipAction) => void;
  getActiveGossip: () => ActionableGossipItem[];

  selectPlayer: (playerId: string | null) => void;
  selectFixture: (fixtureId: string | null) => void;

  assignNPCScoutTerritory: (npcScoutId: string, territoryId: string) => void;
  reviewNPCReport: (reportId: string) => void;

  meetManager: (approach: ManagerMeetingApproach) => void;
  meetBoard: (approach: BoardMeetingApproach) => void;
  unlockSecondarySpecialization: (spec: Specialization) => void;

  bookInternationalTravel: (
    country: string,
    options?: { duration?: number; assignmentId?: string; posture?: TravelPosture },
  ) => boolean;

  acknowledgeNarrativeEvent: (eventId: string) => void;
  resolveNarrativeEventChoice: (eventId: string, choiceIndex: number) => void;
  resolveConsequenceDecision: (decisionId: string, optionId: string) => void;
  resolveRivalOrganizationOpportunity: (
    opportunityId: string,
    response: "exploit" | "decline",
  ) => void;

  purchaseEquipItem: (itemId: EquipmentItemId) => void;
  sellEquipItem: (itemId: EquipmentItemId) => void;
  equipEquipItem: (itemId: EquipmentItemId) => void;

  chooseCareerPath: (path: CareerPath, reviewedOffer?: JobOffer) => void;
  setAgencyOperatingPolicy: (
    policy: import("@/engine/finance").AgencyOperatingPolicy,
    focusRegionId?: string,
  ) => void;
  changeLifestyle: (level: LifestyleLevel) => void;
  acceptClientFieldwork: (offerId: string, playerId: string, comparisonPlayerId?: string) => void;
  deliverClientAdvice: (jobId: string, input: ClientAdviceInput) => void;
  bookPersonalClientVisit: () => void;
  delegateClientFieldwork: (employeeId: string) => void;
  declineClientOffer: (offerId: string) => void;
  withdrawClientFieldwork: () => void;
  verifyClientFieldwork: () => void;
  deliverClientFieldwork: (reportId: string) => void;
  approveStaffWorkProduct: (workProductId: string) => void;
  deliverRetainerReport: (contractId: string, reportId: string) => void;
  triageStaffWorkProduct: (workProductId: string, decision: "keptPrivate" | "passedPrivate" | "awaitingReview") => void;
  rejectStaffWorkProduct: (workProductId: string) => void;
  listReportForSale: (
    reportId: string,
    price: number,
    isExclusive: boolean,
    targetClubId?: string,
  ) => void;
  withdrawReportListing: (listingId: string) => void;
  acceptMarketplaceBid: (bidId: string) => void;
  declineMarketplaceBid: (bidId: string) => void;
  acceptExclusiveUpgradeBid: (bidId: string) => void;
  acceptRetainerContract: (contract: RetainerContract) => void;
  cancelRetainerContract: (contractId: string) => void;
  enrollInCourse: (courseId: string) => void;
  upgradeAgencyOffice: (tier: OfficeTier) => void;
  hireDataAnalystAction: (candidateId: string, leagueId: string) => void;
  dismissDataAnalystAction: (analystId: string) => void;
  hireAgencyEmployee: (role: AgencyEmployeeRole, candidateId?: string) => void;
  applyGoalkeeperMandateChoice: (choice: import("@/engine/core/types/goalkeeperMandate").GoalkeeperMandateChoice) => void;
  promoteAgencyEmployee: (employeeId: string, quotedMonthlySalary: number) => void;
  fireAgencyEmployee: (employeeId: string) => void;
  assignAgencyEmployee: (
    employeeId: string,
    assignment: EmployeeAssignment,
  ) => void;
  pitchToClient: (
    clubId: string,
    pitchType: "coldCall" | "referral" | "showcase",
  ) => string;
  resolveAgencyEmployeeEvent: (eventId: string, optionIndex: number) => void;
  adjustEmployeeSalary: (employeeId: string, newSalary: number) => void;
  openAgencySatelliteOffice: (region: string) => void;
  closeAgencySatelliteOffice: (officeId: string) => void;
  relocateAgencyHomeBase: (country: string) => void;
  unassignEmployeeFromAgencySatellite: (employeeId: string) => void;
  assignEmployeeToAgencySatellite: (
    employeeId: string,
    officeId: string,
  ) => void;
  trainAgencyEmployee: (employeeId: string, skillIndex: 1 | 2 | 3) => void;

  takeLoanAction: (type: LoanType, amount: number) => void;
  repayLoanAction: () => void;
  sellEquipmentForCashAction: (itemValue: number) => void;
  acceptConsultingContract: (contract: ConsultingContract) => void;
  declineRetainerOffer: (contractId: string) => void;
  declineConsultingOffer: (contractId: string) => void;
  completeConsultingContract: (contractId: string) => void;

  purchaseDataSubscriptionAction: (tier: DataSubscriptionTier) => void;
  upgradeTravelBudgetAction: (tier: TravelBudgetTier) => void;
  upgradeOfficeEquipmentAction: (tier: OfficeEquipmentTier) => void;

  activeNegotiationId: string | null;
  initiateTransferNegotiation: (playerId: string) => void;
  submitTransferOffer: (
    negotiationId: string,
    amount: number,
    addOns?: import("@/engine/core/types").TransferAddOn[],
  ) => void;
  acceptNegotiation: (negotiationId: string) => void;
  walkAway: (negotiationId: string) => void;

  initiateFreeAgentNegotiation: (
    playerId: string,
    wage: number,
    bonus: number,
    contractLength: number,
  ) => void;
  submitFreeAgentOffer: (
    playerId: string,
    wage: number,
    bonus: number,
    contractLength: number,
  ) => void;

  recommendPlayerForLoan: (
    playerId: string,
    targetClubId: string,
    rationale: "development" | "playing-time" | "experience" | "squad-depth",
    duration: number,
  ) => void;
  submitLoanMonitoringReport: (loanDealId: string) => void;
  recallLoanPlayer: (loanDealId: string) => void;

  pendingFixtureClubFilter: string | null;
  setPendingFixtureClubFilter: (filter: string | null) => void;
  pendingCalendarActivity: PendingCalendarActivity | null;
  setPendingCalendarActivity: (pending: PendingCalendarActivity | null) => void;
  pendingNetworkContactId: string | null;
  setPendingNetworkContactId: (contactId: string | null) => void;
  pendingRivalOpportunityId: string | null;
  setPendingRivalOpportunityId: (opportunityId: string | null) => void;
  pendingInternationalCountry: string | null;
  setPendingInternationalCountry: (country: string | null) => void;
  requestedReportId: string | null;
  requestedClientWork: { offerId?: string; playerId?: string } | null;
  requestedCareerMomentId: string | null;
  openCareerMomentArchive: (momentId: string) => void;
  clearCareerMomentArchiveRequest: () => void;
  requestedProspectView: "all" | "unassessed" | "lastVisit";
  openProspectBook: (view: "all" | "unassessed" | "lastVisit") => void;
  openCareerClientWork: (offerId?: string, playerId?: string) => void;
  openFiledReport: (reportId: string) => void;
  pendingListingReportId: string | null;
  /** Receipt for the report just filed on this screen transition. */
  justFiledReportId?: string | null;
  dismissPendingListing: () => void;

  tapNetworkForPlayer: (
    playerId: string,
  ) => { title: string; body: string; contactName?: string } | null;
  comparisonPlayerIds: string[];
  toggleComparisonPlayer: (id: string) => void;
  clearPlayerComparison: () => void;
  resolveProspectReturn: (playerId: string, signalId: string, choice: "track" | "stand") => void;
  setWatchlistTag: (id: string, tag: WatchlistTag | null) => void;
  setWatchlistNote: (id: string, note: string) => void;
  setFollowUpQuestion: (playerId: string, question: import("@/engine/observation/watchQuestionDefinitions").FollowUpQuestionId | null) => void;
  savePrivateProspectRating: (id: string, input: import("@/types/privateProspectRating").PrivateRatingInput) => boolean;
  setProspectDisposition: (id: string, disposition: "track" | "pass") => void;
  setShadowSquadPlayer: (position: Position, role: ShadowSquadRole, id: string | null) => void;
  toggleWatchlist: (playerId: string) => void;

  comparisonReportIds: string[];
  addToComparison: (reportId: string) => void;
  removeFromComparison: (reportId: string) => void;
  clearComparison: () => void;

  submitToLeaderboard: () => Promise<LeaderboardEntry | null>;

  completeLegacyCareer: () => LegacyProfile | null;
  retireLegacyCareer: () => LegacyProfile | null;
  startNewGamePlus: (
    config: NewGameConfig,
    selectedPerkIds: string[],
  ) => Promise<void>;

  getPendingMatches: (personalOnly?: boolean) => string[];
  getPlayer: (id: string) => Player | undefined;
  getClub: (id: string) => Club | undefined;
  getLeague: (id: string) => League | undefined;
  getFixture: (id: string) => Fixture | undefined;
  getUpcomingFixtures: (week: number, count: number) => Fixture[];
  getPlayerObservations: (playerId: string) => Observation[];
  getPlayerReports: (playerId: string) => ScoutReport[];
  getScoutedPlayers: () => Player[];
  getLeagueStandings: (leagueId: string) => ClubStanding[];
  getNPCScout: (id: string) => NPCScout | undefined;
  getNPCReports: () => NPCScoutReport[];
  getTerritory: (id: string) => Territory | undefined;
  getActiveNarrativeEvents: () => NarrativeEvent[];
  getRivalScouts: () => RivalScout[];
  getActiveSeasonEvents: () => SeasonEvent[];
  getDiscoveryRecords: () => DiscoveryRecord[];
  getPerformanceHistory: () => ScoutPerformanceSnapshot[];
  /** Manual Planner requests the complete match inventory. Other callers keep the recommendation shortlist. */
  getAvailableCalendarActivities: (fixtureScope?: "planner") => Activity[];
  startTerritoryTrial: (contactId: string) => void;
  withdrawTerritoryTrial: (trialId: string) => void;
  buyTournamentAccreditation: (editionId: string) => void;
  buyTouchlineCamera: () => void;
  hireAgencyVideographer: () => void;
  reviewRecordedTape: (
    markId: string,
    revision?: {
      reaction: import("@/engine/core/types").EyeTestMark["reaction"];
      taggedAttribute: import("@/engine/core/types").PlayerAttribute;
    },
  ) => import("@/engine/finance/tapeReview").TapeReviewResult | null;
  askForFilmOpinion: (markId: string, employeeId: string) => void;
  identifyFieldShirt: (entryId: string, markId: string, source: string) => Promise<void>;
  bookOrdinaryFixture: (eventId: string, day: number, observerId: string, playerId?: string, mode?: "delegate" | "coAttend") => void;
  cancelOrdinaryFixture: (bookingId: string) => void;
}
