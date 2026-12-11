/** The complete persisted career, composed from the engine's domain records. */

import type { DashboardState } from "../../dashboard/types";
import type { WeekSchedule } from "./activities";
import type {
  DaySchedule,
  InboxMessage,
  NarrativeEvent,
  SeasonEvent,
  StorylineState,
  TransferWindowState,
} from "./calendar";
import type {
  BoardProfile,
  BoardReaction,
  BoardSatisfactionDelta,
  JobOffer,
  PerformanceReview,
  Scout,
  ScoutPerformanceSnapshot,
} from "./career";
import type { DifficultyLevel, InvalidScenarioArchiveEntry, RunManifest } from "./careerProfile";
import type { DiscoveryRecord } from "./discovery";
import type { FinancialRecord } from "./finance";
import type { ScoutingInfrastructure } from "./infrastructure";
import type { SeasonAwardsData } from "./match";
import type { EventChain, TransferNegotiation } from "./negotiation";
import type { DisciplinaryRecord, Player, PlayerMatchRating, Position } from "./player";
import type {
  ClubDecision,
  RecommendationReview,
  ReportDelivery,
  ReportWorkItem,
  ScoutReport,
  ScoutingCase,
  YouthRecruitmentBrief,
} from "./reports";
import type {
  AnalystReport,
  AnomalyFlag,
  ClubResponse,
  Contact,
  DataAnalyst,
  HiddenIntel,
  ManagerDirective,
  ManagerProfile,
  NPCScout,
  NPCScoutReport,
  Observation,
  Prediction,
  StatisticalProfile,
  Territory,
  ToolId,
} from "./scouting";
import type {
  LoanDeal,
  LoanRecommendation,
  PlayerMovementEvent,
  StoredLoanDeal,
  SystemFitResult,
  TransferRecord,
} from "./transfers";
import type {
  Club,
  Fixture,
  FreeAgentNegotiation,
  FreeAgentPool,
  InternationalAssignment,
  League,
  NPCDelegation,
  RegionalKnowledge,
  RivalActivity,
  RivalScout,
  TournamentEvent,
} from "./world";
import type {
  AlumniRecord,
  GutFeeling,
  LegacyScore,
  PlacementReport,
  ReflectionJournalEntry,
  SubRegion,
  UnsignedYouth,
} from "./youth";

export const WATCHLIST_TAGS = ["track", "readyToPitch", "tooRisky", "longTerm", "passedForNow"] as const;
export type WatchlistTag = (typeof WATCHLIST_TAGS)[number];
export type ShadowSquadRole = "firstChoice" | "cover";
export type ShadowSquad = Partial<Record<Position, Partial<Record<ShadowSquadRole, string>>>>;

export interface GameState {
  /** Recently witnessed problems, grouped by visit. Used only to choose between equally relevant accounts. */
  fieldworkExposureHistory?: import("../../fieldwork/history").FieldworkExposureHistory;
  /** Internal career setting for future film. Existing saves can opt in from Gameplay settings. */
  observationRecordingVersion?: 3;
  /** First-assignment guide choice. Missing in legacy saves; false keeps navigation open. */
  guidedSessionRequested?: boolean;
  /** Durable observed-person photo reservations; retained after player history compaction. */
  playerPortraits?: import("../../players/portraits/types").PlayerPortraitState;
  /** The world seed used for deterministic world generation. */
  seed: string;
  /** Immutable, version-pinned identity for this career simulation. */
  runManifest: RunManifest;
  /** Current week within the fixture-derived season. */
  currentWeek: number;
  /** Current season year, e.g. 2024. */
  currentSeason: number;

  /** Difficulty level selected at game start. */
  difficulty: DifficultyLevel;

  scout: Scout;

  // World data keyed by entity ID
  leagues: Record<string, League>;
  clubs: Record<string, Club>;
  players: Record<string, Player>;
  fixtures: Record<string, Fixture>;
  /** Current continental editions, registered from the previous season's completed domestic tables. */
  continentalCompetitions?: import("../../world/continentalCompetition").ContinentalCompetition[];

  // Scout's personal working data keyed by entity ID
  observations: Record<string, Observation>;
  /** Shared text for archived observation situations. Recent observations keep their own text. */
  archivedObservationText?: import("../../observation/archivedSituationText").ArchivedObservationText;
  reports: Record<string, ScoutReport>;
  /** Pending desk preparation that still requires a player-authored judgment. */
  reportWorkItems: Record<string, ReportWorkItem>;
  /** Causal history connecting reports, delivery, club decisions, and outcomes. */
  scoutingCases: Record<string, ScoutingCase>;
  /** Authoritative discovery case for an authored tutorial or generated career prologue. */
  openingCase?: import("../../youth/openingCase").OpeningCaseState;
  /** Player-safe generated context for a veteran career's distinctive opening. */
  veteranPrologue?: import("../../youth/veteranPrologue").VeteranPrologueCase;
  /** Persisted deliveries of report intelligence, keyed by delivery ID. */
  reportDeliveries: Record<string, ReportDelivery>;
  /** Persisted club decisions, keyed by decision ID. */
  clubDecisions: Record<string, ClubDecision>;
  /** Time-limited academy needs that anchor youth scouting decisions. */
  youthRecruitmentBriefs: Record<string, YouthRecruitmentBrief>;
  /** One- and two-season audits of recommendation quality. */
  recommendationReviews: Record<string, RecommendationReview>;
  contacts: Record<string, Contact>;
  /** Canonical live access and exclusivity contracts affecting scouting access. */
  accessAgreements?: import("../../consequences/accessAgreements").AccessAgreementState;

  /** The active week schedule. Replaced each time the week advances. */
  schedule: WeekSchedule;
  /** Persisted weekly intent, delegation policy, and accountable strategy history. */
  weeklyStrategy?: import("../weeklyStrategy").WeeklyStrategyState;
  /** Dashboard UI intent and history references only; no copied truth payloads. */
  dashboardState?: DashboardState;

  jobOffers: JobOffer[];
  performanceReviews: PerformanceReview[];

  inbox: InboxMessage[];

  // --- Phase 1 extensions ---

  /** NPC scouts managed by the player, keyed by ID. */
  npcScouts: Record<string, NPCScout>;
  /** Reports generated by NPC scouts, keyed by ID. */
  npcReports: Record<string, NPCScoutReport>;
  /** Focused player delegations currently assigned to NPC scouts, keyed by ID. */
  npcDelegations: Record<string, NPCDelegation>;
  /** Bounded Tier 4+ responsibility portfolio and its attributable track record. */
  leadershipPortfolio?: import("../../career/leadership").LeadershipPortfolioState;
  /** Persisted warning, firing, and bankruptcy recovery choices and outcomes. */
  careerRecovery?: import("../../career/recovery").CareerRecoveryState;
  /** Scouting territories assigned to NPC scouts, keyed by ID. */
  territories: Record<string, Territory>;
  /**
   * Canonical, generated countries with a usable travel/scouting surface.
   * This is a persisted presentation/index list, not a static data catalogue;
   * world eligibility is derived from territories, pools, and fixtures.
   */
  countries: string[];

  // --- Phase 2 extensions (stubbed for forward-compatibility) ---

  /** Financial tracking — income, expenses, equipment. */
  finances?: FinancialRecord;
  /** Narrative events that have occurred. */
  narrativeEvents: NarrativeEvent[];
  /** Active multi-week storylines. */
  activeStorylines: StorylineState[];
  /** Persistent narrative pacing, novelty, and turning-point state. */
  eventDirector: import("../../events/eventDirector").EventDirectorState;
  /** Unified novelty, cast, topic, and callback pacing across every story source. */
  storyDirectorV2?: import("../../events/storyDirectorV2").StoryDirectorStateV2;
  careerEraDirectorState?: import("../../events/careerEraDirector").CareerEraDirectorState;
  /** Auditable decisions, delayed effects, memories, obligations, and facts. */
  consequenceState: import("../../consequences/types").ConsequenceEngineState;
  /** Stable recurring identities layered over authoritative relationship meters. */
  stakeholderProfiles?: import("../../consequences/stakeholderProfiles").StakeholderProfileRegistry;
  /** Permanent material-decision archive retained before consequence compaction. */
  careerStoryArchive?: import("../../consequences/careerStoryArchive").CareerStoryArchiveState;
  /** Rival scouts competing with the player. */
  rivalScouts: Record<string, RivalScout>;
  /** Persistent organizations backing rival scouts and advancing rival agendas. */
  rivalOrganizationState: import("../../rivals/organizations").RivalOrganizationState;
  /** Tools unlocked by the player. */
  unlockedTools: ToolId[];
  /** Manager profiles per club (manager scouting preferences). */
  managerProfiles: Record<string, ManagerProfile>;
  /** Displaced managers who may fill a later domestic vacancy. Bounded to sixteen recent people. */
  availableManagers?: { profile: ManagerProfile; season: number; week: number }[];

  // --- Phase 3 extensions (stubbed) ---

  /** Current transfer window state. */
  transferWindow?: TransferWindowState;
  urgentAssessment?: import("./urgentAssessment").CareerUrgentAssessment;
  /** Pre-defined season calendar events. */
  seasonEvents: SeasonEvent[];
  /** Latest committed seasonal decision of each authored type, bounded across rollovers. */
  seasonalDecisionMemory?: Partial<Record<import("./calendar").SeasonalDecisionType, import("./calendar").SeasonalDecisionMemory>>;
  /** Daily schedule (used during transfer windows). */
  dailySchedule?: DaySchedule;

  // --- Phase 4 extensions (stubbed) ---

  /** The ID of the active scenario, if any. Null/undefined for freeplay. */
  activeScenarioId?: string;
  /** Scenario IDs successfully completed in this career. */
  completedScenarioIds: string[];
  /** Removed or unknown scenario markers archived during fail-closed save migration. */
  invalidScenarioArchives?: InvalidScenarioArchiveEntry[];

  /** Records of player discoveries and their career trajectories. */
  discoveryRecords: DiscoveryRecord[];
  /** Named event sheets retained on attendance, independent of firsthand evidence and discovery awards. */
  fieldVisitRosters?: Record<string, import("./activities").FieldVisitRoster>;
  /** Historical performance snapshots for analytics. */
  performanceHistory: ScoutPerformanceSnapshot[];
  /** Exact-once age, tenure, peak-tier, and final-chapter chronology. */
  careerChronology?: import("../../career/chronology").CareerChronologyState;
  /** Bounded queue and archive of emotionally significant career moments. */
  careerMoments?: import("../../career/careerMoments").CareerMomentState;

  /**
   * Fixture IDs that the player has completed interactively via the MatchScreen.
   * Used by advanceWeek() to ensure the player scouts scheduled attendMatch
   * fixtures before the engine auto-simulates the week.
   */
  playedFixtures: string[];
  /** Activity instance IDs completed interactively via observation sessions. */
  completedInteractiveSessions: string[];
  /**
   * Resumable interactive observation. Persisted so a save/reload cannot erase
   * locked decisions or make their rewards available again.
   */
  activeObservationSession?: import("../../observation/types").ObservationSession | null;
  /** The watched passages regenerate from the official fixture and the career seed on load. */
  activeFixtureWatch?: { commentaryOnly?: true; commentaryTargetId?: string | null; fixtureId: string; currentPhase: number; focusSelections: import("./scouting").FocusSelection[]; fieldwork?: import("../../match/officialFieldworkTypes").OfficialFieldworkProgress; resolutionRules?: Fixture["resolutionRules"] };
  /** Private working intentions from a completed visit, pending a real planner slot. */
  fieldworkPlans?: { sessionId: string; activity: import("./activities").Activity }[];

  /** Player IDs bookmarked by the scout for quick access. */
  watchlist: string[];
  watchlistTags?: Record<string, WatchlistTag>;
  /** The scout's dated private pass and the last change they chose to leave alone. */
  prospectPassBook?: Record<string, {
    passed?: import("./player").GameDate & { note?: string; journalId?: string; position?: Position; priorReportId?: string };
    handled?: import("./player").GameDate & { passId: string; changeKey: string; choice: "track" | "stand" };
    callbackPassId?: string;
  }>;
  watchlistNotes?: Record<string, string>;
  /** Open working questions and receipts from subsequent visits, keyed by canonical player ID. */
  followUpQuestions?: Record<string, import("../../observation/watchQuestionDefinitions").FollowUpQuestion>;
  /** Completed, dated watches survive closing or changing a question. */
  followUpWatchHistory?: import("../../observation/watchQuestionDefinitions").FollowUpWatchHistory;
  trialEnquiries?: import("../../finance/trialEnquiries").TrialEnquiryBook;
  trialComparisons?: import("../../finance/trialComparisonRecords").TrialComparisonBook;
  prospectBacking?: import("./prospectBacking").ProspectBackingBook;
  placementFollowThrough?: import("../../finance/placementFollowThrough").PlacementFollowThroughBook;
  privateProspectRatings?: Record<string, import("@/types/privateProspectRating").PrivateProspectRating[]>;
  shadowSquad?: ShadowSquad;

  /** Hidden intel gathered from contacts, keyed by playerId. */
  contactIntel: Record<string, HiddenIntel[]>;
  /** Prospect market exposure score (0-100) driving First-Mover vs. Certainty visibility race. */
  prospectMarketExposure?: Record<string, number>;
  /** Active family/club exclusivity windows earned via Rival Counterplay. */
  prospectRivalExclusivity?: Record<string, { untilSeason: number; untilWeek: number; rivalBlockedIds?: string[]; clubPitchBoost?: number }>;
  /** Seasonal usage tracking for active Equipment & Course Scouting Tools. */
  equipmentToolUsage?: Record<string, { lastSeason: number; lastWeek: number; uses: number }>;

  // --- Youth Scouting System ---

  /** Unsigned youth players in the world, keyed by ID. */
  unsignedYouth: Record<string, UnsignedYouth>;
  /** Name pools frozen with this world's data packs, shared with the weekly worker. */
  regionalYouthCountries?: Record<string, import("@/data/types").YouthCountryProfile>;
  /** Placement reports for unsigned youth, keyed by ID. */
  placementReports: Record<string, PlacementReport>;
  /** Gut feelings accumulated by the scout. */
  gutFeelings: GutFeeling[];
  /** Durable reflection notes and accepted hypotheses keyed by session id. */
  reflectionJournal: Record<string, ReflectionJournalEntry>;
  /** Alumni records for placed youth. */
  alumniRecords: AlumniRecord[];
  /** Legacy score tracking placed youth career impact. */
  legacyScore: LegacyScore;
  /** Sub-regions for youth scouting depth, keyed by ID. */
  subRegions: Record<string, SubRegion>;
  /** Youth tournaments for the current season, keyed by ID. */
  youthTournaments: Record<string, TournamentEvent>;
  /** Time-limited international scouting assignments currently available to the player. */
  internationalAssignments: InternationalAssignment[];
  /** The currently accepted international assignment, if any. */
  activeInternationalAssignment: InternationalAssignment | null;
  /** Completed international work, including its grade and explanation. */
  internationalAssignmentHistory?: InternationalAssignment[];
  /** IDs of players who have retired. */
  retiredPlayerIds: string[];
  /** Full archived entities for retired/exited players, keyed by player ID. */
  retiredPlayers: Record<string, Player>;
  /** Append-only canonical history of all player lifecycle movements. */
  playerMovementHistory: PlayerMovementEvent[];
  /** Prospective first-team introductions; old careers have none until the owner sends one. */
  seniorIntroductions?: Record<string, import("./seniorIntroduction").SeniorIntroduction>;
  /** Bounded, authoritative cross-entity archive written at season rollover. */
  worldHistory?: import("../../world/worldHistory").WorldHistoryState;
  /** Authoritative club recruitment-philosophy changes resolved at season start. */
  clubPhilosophyTransitionState?: import("../../world/clubPhilosophyTransitions").ClubPhilosophyTransitionState;
  /** Persisted country-season football-culture calendars retained for the live world. */
  culturalCalendarState?: import("../../world/culturalCalendarState").CulturalCalendarState;
  /** Seeded seasonal and regional conditions that alter the live football world. */
  worldConditionState?: import("../../world/worldConditions").WorldConditionState;
  /** Persistent signal, choice, and aftermath arcs spawned by world conditions. */
  worldConditionArcState?: import("../../world/worldConditionArcs").WorldConditionArcState;
  /** Seed-defining structural world history shocks rolled at opening & mid-career. */
  worldShocks?: import("../../world/worldShocks").WorldShockRecord[];

  // --- First-Team Scouting System ---

  /** Active manager directives for the scout's club. */
  managerDirectives: ManagerDirective[];
  /** Club responses to submitted reports. */
  clubResponses: ClubResponse[];
  /** Transfer records tracking signed players' performance. */
  transferRecords: TransferRecord[];
  /** Cached system fit results, keyed by "playerId:clubId". */
  systemFitCache: Record<string, SystemFitResult>;

  // --- Data Scouting System ---

  /** Data scout predictions tracking. */
  predictions: Prediction[];
  /** Data analysts employed by the scout. */
  dataAnalysts: DataAnalyst[];
  /** Current season hiring offers. Saves made before offers were persisted may omit this field. */
  pendingAnalystCandidates?: DataAnalyst[];
  /** Statistical profiles generated by data analysis, keyed by playerId. */
  statisticalProfiles: Record<string, StatisticalProfile>;
  /** Active anomaly flags from data analysis. */
  anomalyFlags: AnomalyFlag[];
  /** Passive reports generated by data analysts, keyed by ID. */
  analystReports: Record<string, AnalystReport>;

  // --- Regional Scouting Depth (F13) ---

  /** Regional knowledge records per country, keyed by country key. */
  regionalKnowledge: Record<string, RegionalKnowledge>;

  // --- Match Rating System ---

  /**
   * Per-fixture, per-player match ratings. Keyed fixtureId → playerId.
   * Ephemeral — wiped at season end after consolidation into player.seasonRatings.
   */
  matchRatings: Record<string, Record<string, PlayerMatchRating>>;

  // --- Discipline/Card System ---

  /** Per-player disciplinary records, keyed by playerId. */
  disciplinaryRecords: Record<string, DisciplinaryRecord>;

  /** Unix timestamp (ms) when this game save was created. */
  createdAt: number;
  /** Unique playthrough identity, independent of the deterministic run manifest. */
  careerAttemptId?: string;
  /** Unix timestamp (ms) of the most recent save. */
  lastSaved: number;
  /** Total weeks played across all sessions for this save. */
  totalWeeksPlayed: number;

  // --- Financial Strategy Layer (F14) ---

  /** Scouting infrastructure investment state. */
  scoutingInfrastructure?: ScoutingInfrastructure;

  // --- Event Chains (F2) ---

  /** Active and completed narrative event chains. */
  eventChains: EventChain[];

  // --- Transfer Negotiation System (F4) ---

  /** Active transfer negotiations the scout's club is involved in. */
  activeNegotiations: TransferNegotiation[];

  // --- Rival Scout Activities (F8) ---

  /** Log of rival scout activities for display and history tracking. */
  rivalActivities: RivalActivity[];

  // --- Dynamic Board Expectations (F10) ---

  /** Board of directors profile — personality, satisfaction, patience. */
  boardProfile?: BoardProfile;
  /** History of board reactions (praise, warnings, budget changes, ultimatums). */
  boardReactions: BoardReaction[];

  // --- Board Satisfaction Tracking ---

  /** Rolling history of reputation/satisfaction changes for dashboard display. */
  satisfactionHistory: BoardSatisfactionDelta[];

  // --- Season Awards ---

  /** Generated at end of season for the awards ceremony screen. */
  seasonAwardsData?: SeasonAwardsData;

  // --- Free Agent System ---

  /** Global free agent pool. */
  freeAgentPool: FreeAgentPool;
  /** Active free agent negotiations. */
  freeAgentNegotiations: FreeAgentNegotiation[];

  // --- Player Loan System ---

  /** Currently active loan deals across the league. */
  activeLoans?: LoanDeal[];
  /** Completed/terminated loan deals for history. */
  loanHistory?: StoredLoanDeal[];
  /** Loan recommendations made by the scout. */
  loanRecommendations?: LoanRecommendation[];
}
