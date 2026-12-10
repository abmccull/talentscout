/** World competitions, clubs, territories, scouting travel and free agents. */

import type { ActivityType } from "./activities";
import type { Specialization } from "./careerProfile";
import type { AttributeDomain, TacticalStyle } from "./player";
import type { NPCScout } from "./scouting";

export type ScoutingPhilosophy =
  | "academyFirst"
  | "winNow"
  | "marketSmart"
  | "globalRecruiter";

export type ClubFinancialObligationType =
  | "loanWageContribution"
  | "appearanceBonus"
  | "performanceBonus"
  | "relegationClause"
  | "sellOnClause";

export interface ClubFinancialObligation {
  id: string;
  type: ClubFinancialObligationType;
  playerId: string;
  creditorClubId?: string;
  amount?: number;
  percentage?: number;
  weeklyAmount?: number;
  remainingWeeks?: number;
  createdWeek: number;
  createdSeason: number;
  status: "active" | "settled" | "expired";
  trigger?: string;
  triggeredWeek?: number;
  triggeredSeason?: number;
  lastProcessedWeek?: number;
  lastProcessedSeason?: number;
  appearanceThreshold?: number;
  goalThreshold?: number;
  assistThreshold?: number;
  appearancesRecorded?: number;
  goalsRecorded?: number;
  assistsRecorded?: number;
  lastTriggerEvaluationWeek?: number;
  lastTriggerEvaluationSeason?: number;
}

export interface Club {
  id: string;
  name: string;
  shortName: string;
  leagueId: string;
  reputation: number;
  budget: number;
  /** Board-approved annual recruitment funding, separate from wage capacity. */
  annualRecruitmentBudget?: number;
  /** Completed season of the latest applied division transition. */
  lastLeagueTransitionSeason?: number;
  lastTableReputationSeason?: number;
  /** The latest allocation is also the idempotency key for season funding. */
  lastRecruitmentAllocation?: {
    season: number;
    grant: number;
    carryover: number;
    returned: number;
    previousBalance: number;
  };
  weeklyWageBudget?: number;
  scoutingBudget?: number;
  financialObligations?: ClubFinancialObligation[];
  scoutingPhilosophy: ScoutingPhilosophy;
  managerId: string;
  playerIds: string[];
  academyPlayerIds?: string[];
  youthAcademyRating: number;
  tacticalStyle?: TacticalStyle;
  loanedOutPlayerIds?: string[];
  loanedInPlayerIds?: string[];
}

export type LeagueCoverageTier = "full" | "abstract" | "contactOnly";

export interface League {
  id: string;
  name: string;
  shortName: string;
  country: string;
  tier: number;
  clubIds: string[];
  season: number;
  coverageTier?: LeagueCoverageTier;
}

export type Weather =
  | "clear"
  | "cloudy"
  | "rain"
  | "heavyRain"
  | "snow"
  | "windy";

export interface Fixture {
  id: string;
  homeClubId: string;
  awayClubId: string;
  leagueId: string;
  /** A midweek continental tie uses its own competition ID and the home club's country. */
  continentalHostCountry?: string;
  season?: number;
  week: number;
  played: boolean;
  /** Facts actually witnessed on the touchline, including marks for later reports. */
  fieldworkAccount?: import("../../match/officialFieldworkTypes").OfficialFieldworkAccount;
  /** Historical pre-fieldwork match recordings. */
  attendedFilm?: import("../../observation/touchlineFilmTypes").PhysicalEyeTestClip[];
  homeGoals?: number;
  awayGoals?: number;
  attendance?: number;
  /** Recorded football events survive transfers and do not depend on who watched. */
  officialEvents?: {
    cards: import("./player").CardEvent[];
    substitutions: Array<{ playerOutId: string; playerInId: string; minute: number }>;
  };
  /** A personally watched match awaits the normal weekly football accounting. */
  pendingWeeklyAccounting?: true;
  scorers?: Array<{ playerId: string; minute: number; assistId?: string }>;
  weather?: Weather;
  simulationDetail?: "full" | "abstract";
  /** Omitted for results settled by the original fixture rules. */
  resolutionRules?: "causal.1";
}

/** A single club's row in a league standings table. */
export interface StandingEntry {
  clubId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
}

export type TournamentCategory = "named" | "grassroots" | "international" | "agencyShowcase";

export type TournamentPrestige = "local" | "regional" | "national" | "international";

export interface TournamentEvent {
  /** Invitation-only edition arranged by a local contact for a specific territory trial. */
  territoryTrialId?: string;
  /** Venue for this edition, including the allocated group and finals pitches. */
  groundAssignment?: import("../../world/observationGrounds").TournamentGroundAssignment;
  id: string;
  sourceLeagueId?: string;
  name: string;
  /** Country this tournament is in (domestic) or host country (international). */
  country: string;
  /** Optional canonical country key for migration-safe geography lookups. */
  countryKey?: string;
  /** Countries realistically represented in the participant pool. */
  participantCountries?: string[];
  subRegionId?: string;
  category: TournamentCategory;
  prestige: TournamentPrestige;
  startWeek: number;
  endWeek: number;
  season: number;
  discovered: boolean;
  discoverySource?: "familiarity" | "contact" | "reputation" | "agency";
  discoveryContactId?: string;
  discoveryWeek?: number;
  attended: boolean;
  poolSizeMultiplier: number;
  observationBonus: number;
  extraAttributes: number;
  /** For international: display name of the competition's geographic circuit. */
  confederation?: string;
  /** For international: age group cap. */
  ageGroup?: number;
  /** For international: estimated total travel + accommodation cost. */
  travelCost?: number;
  /** For agencyShowcase: organization cost deducted from balance. */
  organizationCost?: number;
  /** Live multi-round knockout bracket, scores, Golden Boot, and standout tracking. */
  bracket?: import("../../youth/tournamentBrackets").TournamentBracketState;
}

/** How the scout discovered a free agent. */
export type FreeAgentDiscoverySource =
  | "familiarity"
  | "contactTip"
  | "dataQuery"
  | "territoryScan";

/** NPC club interest in signing a free agent. */
export interface FreeAgentNPCInterest {
  clubId: string;
  offerWeek: number;
  accepted: boolean;
}

/**
 * A player who has been released from their club and is available to sign
 * on a free transfer. Part of the global FreeAgentPool.
 */
export interface FreeAgent {
  playerId: string;
  /** Country key (e.g. "england", "brazil") — used for visibility gating. */
  country: string;
  /** Nationality/demonym preserved separately for UI display and legacy fallback. */
  nationality?: string;
  /** Club ID they were released from. */
  releasedFrom: string;
  /** Season in which the player was released. */
  releasedSeason: number;
  /** Weeks spent in the pool since release. */
  weeksInPool: number;
  /** Maximum duration before the player drops out or retires. */
  maxWeeksInPool: number;
  /** Weekly wage demand (decreases over time). */
  wageExpectation: number;
  /** One-time signing bonus demand. */
  signingBonusExpectation: number;
  /** How the scout discovered this player (null if not yet discovered). */
  discoverySource: FreeAgentDiscoverySource | null;
  /** Whether the player's scout has discovered them. */
  discoveredByScout: boolean;
  /** NPC clubs interested in signing this player. */
  npcInterest: FreeAgentNPCInterest[];
  /** Current status in the pool. */
  status: "available" | "inNegotiation" | "signed" | "retired" | "droppedOut";
}

/**
 * Global pool of free agents across all countries.
 */
export interface FreeAgentPool {
  agents: FreeAgent[];
  lastRefreshSeason: number;
  totalReleasedThisSeason: number;
  totalSignedThisSeason: number;
  totalRetiredThisSeason: number;
}

/**
 * An active negotiation between the scout (representing their club) and
 * a free agent. Simpler than club-to-club transfers: no selling club,
 * no transfer fee — only salary and signing bonus.
 */
export interface FreeAgentNegotiation {
  /** The free agent's playerId. */
  freeAgentId: string;
  /** Offered weekly wage. */
  offeredWage: number;
  /** Offered signing bonus. */
  offeredBonus: number;
  /** Offered contract length in seasons. */
  offeredContractLength: number;
  /** Current negotiation round (1-3). */
  round: number;
  /** Current negotiation status. */
  status: "pending" | "countered" | "accepted" | "rejected";
  /** Player/agent counter-offer wage (set when status is "countered"). */
  counterWage?: number;
  /** Player/agent counter-offer bonus (set when status is "countered"). */
  counterBonus?: number;
  /** Game week by which the negotiation must conclude. */
  deadline: number;
  /** Season in which the deadline falls. */
  deadlineSeason?: number;
  /** Season in which talks began. */
  startSeason?: number;
}

/**
 * An active travel booking for international scouting.
 */
export type TravelPosture =
  | "deepDive"
  | "networkBuild"
  | "opportunityBlitz"
  | "assignmentFirst"
  | "academyEmbed"
  | "communityCircuit"
  | "agentTour"
  | "showcaseSweep";

export interface TravelBooking {
  /** Destination country. */
  destinationCountry: string;
  /** Week the travel departs. */
  departureWeek: number;
  departureSeason?: number;
  /** Week the scout returns. */
  returnWeek: number;
  returnSeason?: number;
  /** Identity of the calendar block that must execute before departure. */
  activityInstanceId?: string;
  employerPaid?: number;
  employerContractId?: string;
  assignmentId?: string;
  /** Cost in game currency. */
  cost: number;
  /** Whether the scout is currently abroad. */
  isAbroad: boolean;
  /** Strategic purpose of the trip. Missing legacy values resolve safely. */
  posture?: TravelPosture;
}

/**
 * Scout's reputation and familiarity with a specific country.
 */
export interface CountryReputation {
  country: string;
  /** Familiarity 0–100. Higher = better accuracy in this country. */
  familiarity: number;
  /** Number of reports submitted from this country. */
  reportsSubmitted: number;
  /** Number of successful finds from this country. */
  successfulFinds: number;
  /** Contacts established in this country. */
  contactCount: number;
}

export type InternationalAssignmentDeliverableKind =
  | "liveObservation"
  | "submittedReport"
  | "networkOutcome";

/** A visible, countable requirement that must be completed while on assignment. */
export interface InternationalAssignmentDeliverable {
  kind: InternationalAssignmentDeliverableKind;
  label: string;
  target: number;
  progress: number;
}

export type InternationalAssignmentGrade = "full" | "partial" | "failed";

/** Persisted, explainable result of a completed international assignment. */
export interface InternationalAssignmentOutcome {
  grade: InternationalAssignmentGrade;
  completionPercent: number;
  reputationDelta: number;
  familiarityDelta: number;
  explanation: string;
  resolvedWeek: number;
  resolvedSeason: number;
}

export interface InternationalAssignment {
  id: string;
  country: string;
  region: string;
  description: string;
  weekAvailable: number;
  duration: number;
  reputationReward: number;
  type: "youthTournament" | "seniorFriendly" | "scoutingMission";
  /** Observable requirements shown before acceptance and throughout the trip. */
  deliverables?: InternationalAssignmentDeliverable[];
  /** Exactly-once ledger of canonical observation/report/network events. */
  creditedEventIds?: string[];
  acceptedWeek?: number;
  acceptedSeason?: number;
  outcome?: InternationalAssignmentOutcome;
}

export type RivalPersonality = "aggressive" | "methodical" | "connected" | "lucky";

/** Fallible evidence gathered by a rival through its own observation process. */
export interface RivalPlayerEvidence {
  playerId: string;
  estimatedCurrentAbility: number;
  estimatedPotentialAbility: number;
  confidence: number;
  errorMargin: number;
  observations: number;
  specialtyFit: number;
  lastObservedSeason: number;
  lastObservedWeek: number;
}

export interface RivalScout {
  id: string;
  name: string;
  /** Quality 1–5. Higher = more competitive. */
  quality: number;
  /** Specialization. */
  specialization: Specialization;
  /** Club the rival works for. */
  clubId: string;
  /** Players the rival is currently tracking. */
  targetPlayerIds: string[];
  /** Reputation 0–100. */
  reputation: number;
  /** Personality archetype affecting how the rival behaves. */
  personality: RivalPersonality;
  /** Whether this rival is the player's primary nemesis. */
  isNemesis: boolean;
  /** Player IDs that both this rival and the player-scout are competing for. */
  competingForPlayers: string[];
  /** The playerId being actively scouted this week. */
  currentTarget?: string;
  /** Scouting progress per player: playerId → observation count (0–5). */
  scoutingProgress: Record<string, number>;
  /** Week when the rival will submit their scouting report. */
  reportDeadline?: number;
  /** Season containing the report deadline. */
  reportDeadlineSeason?: number;
  /** Rival-owned imperfect evidence, keyed by player ID. */
  evidenceByPlayer?: Record<string, RivalPlayerEvidence>;
  /** The fixtureId where this rival was last spotted. */
  lastSeenAtFixture?: string;
  /** How quickly the rival moves on targets, 0–1. */
  aggressiveness: number;
  /** Budget tier of the rival's employer club — affects which players they target. */
  budgetTier: "low" | "medium" | "high";
  /** Times this rival successfully poached a player from the scout. */
  winsAgainstPlayer: number;
  /** Times the scout counter-bid successfully against this rival. */
  lossesToPlayer: number;
}

/**
 * Tracks the scout's accumulated knowledge of a specific country.
 * Knowledge grows through scouting activity (reports, travel, contacts) and
 * unlocks hidden leagues, cultural insights, and local contacts.
 */
export interface RegionalKnowledge {
  /** The country key this knowledge record relates to. */
  countryId: string;
  /** Knowledge level from 0 (unknown) to 100 (complete mastery). */
  knowledgeLevel: number;
  /** IDs of hidden leagues the scout has discovered in this country. */
  discoveredLeagues: string[];
  /** Latest youth intake prepared for each visited local circuit. */
  leagueIntakeSeasons?: Record<string, number>;
  /** Cultural insights the scout has accumulated. */
  culturalInsights: CulturalInsight[];
  /** Auto-generated local contact IDs unlocked at knowledge thresholds. */
  localContacts: string[];
  /** Scouting efficiency multiplier derived from knowledge level (0.5–1.5). */
  scoutingEfficiency: number;
  /** Bounded, player-auditable record of why knowledge changed. */
  knowledgeLedger?: RegionalKnowledgeLedgerEntry[];
  /** Counter watermark that prevents historical rewards being paid twice. */
  processedMetrics?: RegionalKnowledgeProcessedMetrics;
  /** Exact-once weekly maintenance state for neglected-region staleness. */
  maintenanceState?: RegionalKnowledgeMaintenanceState;
}

export type RegionalKnowledgeSource =
  | "fieldActivity"
  | "report"
  | "successfulFind"
  | "contact"
  | "infrastructure"
  | "equipment";

export interface RegionalKnowledgeLedgerEntry {
  id: string;
  week: number;
  season: number;
  source: RegionalKnowledgeSource;
  amount: number;
  summary: string;
  sourceId?: string;
  activityType?: ActivityType;
}

export interface RegionalKnowledgeProcessedMetrics {
  reportsSubmitted: number;
  successfulFinds: number;
  contactCount: number;
}

export interface RegionalKnowledgeMaintenanceState {
  lastProcessedSeason: number;
  lastProcessedWeek: number;
  neglectedWeeks: number;
}

/**
 * A cultural insight gained from deep regional knowledge.
 * Provides thematic flavor and minor gameplay effects.
 */
export interface CulturalInsight {
  /** Stable executable-content identity. Optional only on legacy saves. */
  id?: string;
  /** Category of the insight. */
  type: "playingStyle" | "developmentCulture" | "mentalityPattern" | "physicalTrait";
  /** Human-readable description of the insight. */
  description: string;
  /** What the insight unlocks or reveals for the player. */
  gameplayEffect: string;
  /** Typed interpretation effects. Legacy saves resolve these by type/country. */
  effects?: FootballCultureInsightEffects;
}

/** Persisted, executable interpretation effects earned through cultural insight. */
export interface FootballCultureInsightEffects {
  version: 1;
  /** Additive signal adjustment by evidence domain. Bounded to [-0.2, 0.2]. */
  signalByDomain: Partial<Record<AttributeDomain, number>>;
  /** Multiplies observation variance. Below one means the context is easier to read. */
  uncertaintyMultiplier: number;
  /** Context tags used by the situation planner and future authored events. */
  contextTags: string[];
  /** Player-facing cautions about a likely interpretation trap. */
  biasWarnings: string[];
}

/**
 * A hidden lower-tier league that can be discovered through regional knowledge.
 * Contains undiscovered talent at lower current ability but potentially high PA.
 */
export interface HiddenLeague {
  /** Unique identifier for the hidden league. */
  id: string;
  /** The country this league belongs to. */
  countryId: string;
  /** Display name of the league. */
  name: string;
  /** League tier (3+ — these are below the main scoutable leagues). */
  tier: number;
  /** Minimum knowledgeLevel required to discover this league. */
  discoveryThreshold: number;
  /** Current ability range of players in this league [min, max] on 1-200 scale. */
  playerQualityRange: [number, number];
  /** Probability (0–1) that a player in this league has high potential ability. */
  talentDensity: number;
}

/**
 * Result of delegating a scouting task to an NPC scout. */
export interface DelegationResult {
  /** Updated NPC scout after accepting the task. */
  npcScout: NPCScout;
  /** Estimated weeks until the delegation completes. */
  estimatedWeeks: number;
  /** Whether the delegation was accepted (false if NPC is too fatigued). */
  accepted: boolean;
  /** Reason for rejection, if not accepted. */
  rejectionReason?: string;
}

/**
 * An active delegation assignment - NPC scouting a specific player. */
export interface NPCDelegation {
  id: string;
  npcScoutId: string;
  playerId: string;
  /** Week the delegation started. */
  startWeek: number;
  /** Season the delegation started. */
  startSeason: number;
  /** Planned duration of the delegation when assigned. */
  estimatedWeeks: number;
  /** Number of weekly ticks remaining until completion. */
  weeksRemaining: number;
  /** Week the delegation completes. */
  completionWeek: number;
  /** Season the delegation is expected to complete in. */
  completionSeason: number;
  /** Whether the delegation has been completed. */
  completed: boolean;
  /** Week the delegation was actually completed. */
  completedWeek?: number;
  /** Season the delegation was actually completed. */
  completedSeason?: number;
  /** NPC report generated by this delegation, if one was produced. */
  resultReportId?: string;
}

/**
 * Represents a notable action by a rival scout, used to display activity
 * history on the Rivals Screen and generate inbox messages.
 */
export interface RivalActivity {
  /** ID of the rival scout who performed this action. */
  rivalId: string;
  /** Type of activity. */
  type: "spotted" | "targetAcquired" | "reportSubmitted" | "playerSigned";
  /** The player involved, if applicable. */
  playerId?: string;
  /** The fixture where the activity occurred, if applicable. */
  fixtureId?: string;
  /** The game week when this activity occurred. */
  week: number;
  /** The season when this activity occurred. */
  season: number;
}
