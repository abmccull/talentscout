/** Scout identity, employment, reviews, and board expectations. */

import type { CareerTier, ScoutAttribute, ScoutSkill, Specialization } from "./careerProfile";
import type { CareerPath, IndependentTier } from "./finance";
import type {
  BoardDirective,
  Contact,
  ManagerRelationship,
  StakeholderMeetingOutcome,
} from "./scouting";
import type { CountryReputation, TravelBooking } from "./world";

export interface PendingInsightReportQualityEffect {
  id: string;
  actionId: "theVerdict";
  playerId?: string;
  bonusPoints: number;
  sourceSessionId: string;
  createdWeek: number;
  createdSeason: number;
}

export interface PendingInsightQueryAccuracyEffect {
  id: string;
  actionId: "algorithmicEpiphany";
  leagueId?: string;
  accuracyBonus: number;
  sourceSessionId: string;
  createdWeek: number;
  createdSeason: number;
}

/** Deferred, single-use Insight effects that survive save/load. */
export interface InsightPersistedEffects {
  pendingReportQuality: PendingInsightReportQualityEffect[];
  pendingQueryAccuracy: PendingInsightQueryAccuracyEffect[];
}

/** Insight Points state — tracks the scout's eureka-moment resource. */
export interface InsightState {
  /** Current insight points. */
  points: number;
  /** Maximum storable IP (40 base + intuition × 2). */
  capacity: number;
  /** Weeks remaining before next insight use is allowed. */
  cooldownWeeksRemaining: number;
  /** Total insight actions used in career. */
  lifetimeUsed: number;
  /** Total IP earned in career. */
  lifetimeEarned: number;
  /** Game week when an insight was last used. */
  lastUsedWeek: number;
  /** History of insight uses. */
  history: InsightUseRecord[];
  /** Deferred effects waiting for their matching report or data query. */
  persistedEffects?: InsightPersistedEffects;
}

/** Record of a single insight action use. */
export interface InsightUseRecord {
  actionId: string;
  week: number;
  season: number;
  targetPlayerId?: string;
  outcome: "valuable" | "moderate" | "wasted";
  narrative: string;
}

export interface HomeBaseRelocationRecord {
  id: string;
  fromCountry: string;
  toCountry: string;
  week: number;
  season: number;
  cost: number;
  /** Satellite office converted into the new permanent base. */
  convertedOfficeId: string;
}

export interface ScoutDevelopmentLesson {
  /** Frozen account for an anonymous field exercise, retained at settlement. */
  practiceAccount?: { prompt: string; question: string; answer: string; feedback: string };
  /** Held-out teaching film. Anonymous practice actors never enter a real prospect's dossier. */
  practiceFilm?: {
    clip: import("../../observation/eyeTestPossessions").EyeTestClip;
    actorId: string;
    seconds: number;
  };
  id: string;
  season: number;
  week: number;
  playerId: string;
  reportId?: string;
  source: "study" | "watch" | "outcome";
  description: string;
  skillXp: Partial<Record<ScoutSkill, number>>;
}

export interface ScoutDevelopment {
  /** IDs from the finite training library, independent of the rolling display history. */
  completedExercises?: string[];
  focus?: ScoutSkill;
  /** Recent entries for display. Settlement is guarded separately from this list. */
  lessons: ScoutDevelopmentLesson[];
  /** Only current week watches are eligible, even after a saved week is reopened. */
  watchWeek?: { season: number; week: number; playerIds: string[]; sessionIds: string[] };
}

export interface ReputationEntry {
  id: string;
  season: number;
  week: number;
  label: string;
  playerId?: string;
  clubId?: string;
  before: number;
  delta: number;
  after: number;
}

export interface ReputationJournal {
  entries: ReputationEntry[];
  seasons: { season: number; opening?: number; closing?: number }[];
  /** The last observed balance survives trimming old display entries. */
  balance: number;
  sequence: number;
}

export interface Scout {
  id: string;
  firstName: string;
  lastName: string;
  age: number;
  /** Scout's nationality (flavour / display field, not mechanically enforced). */
  nationality?: string;
  /**
   * Permanent operating base. Unlike familiarity, this does not silently move
   * when the scout becomes more knowledgeable in another country.
   */
  homeCountry?: string;
  /** Bounded history of deliberate, costly agency-base moves. */
  homeBaseRelocations?: HomeBaseRelocationRecord[];
  /** Selected portrait avatar (1-6). */
  avatarId?: number;

  /** Scout skill ratings on 1–20 scale. */
  skills: Record<ScoutSkill, number>;
  /** Scout personal attribute ratings on 1–20 scale. */
  attributes: Record<ScoutAttribute, number>;

  primarySpecialization: Specialization;
  secondarySpecialization?: Specialization;
  /** Depth of mastery within the primary specialization, 1–20. */
  specializationLevel: number;
  /** Progress toward the next specialization level. */
  specializationXp: number;
  /**
   * IDs of unlocked specialization perks.
   * Examples: "youthEye", "dataDriven", "setpieceReader", "mentorNetwork"
   */
  unlockedPerks: string[];

  careerTier: CareerTier;
  /** Whether the scout is on the club or independent career path. */
  careerPath: CareerPath;
  /**
   * Whether the player has deliberately committed to a career path.
   *
   * Fresh freelance careers begin on the independent operating model so they
   * can earn money, but that default must not silently count as the permanent
   * club-vs-independent career decision.
   */
  careerPathChosen?: boolean;
  /** Independent path tier (only used when careerPath === "independent"). */
  independentTier?: IndependentTier;
  /** Global scouting reputation, 0–100. Determines job offer quality. */
  reputation: number;
  reputationJournal?: ReputationJournal;
  /** Current-week responses to sources outside the contact book, including access costs. */
  unconnectedInquiries?: Contact["inquiryDecisions"];
  /** Trust level with current employer club, 0–100. Affects report weight. */
  clubTrust: number;
  /** Reputation within the scout's specialization community, 0–100. */
  specializationReputation: number;

  currentClubId?: string;
  contractEndSeason?: number;
  /** Weekly employment salary, following UK football convention. */
  salary: number;
  /** Current employment terms. Legacy saves may only have the fields above. */
  employmentContract?: ScoutEmploymentContract;
  /** @deprecated Liquid cash is owned by `FinancialRecord.balance`. */
  savings: number;

  // Lifetime career statistics
  reportsSubmitted: number;
  successfulFinds: number;
  verifiedFinds?: Record<string, import("./discovery").VerifiedScoutFind>;
  /** IDs of players the scout discovered before any other scout. */
  discoveryCredits: string[];

  /**
   * Fatigue level 0–100.
   * High fatigue reduces observation accuracy and report quality.
   * Recovered via rest activities or natural end-of-week recovery.
   */
  fatigue: number;

  /** Accumulated XP toward next skill level-up. Threshold = currentLevel * 10. */
  skillXp: Partial<Record<ScoutSkill, number>>;
  development?: ScoutDevelopment;
  /** Accumulated XP toward next attribute level-up. Threshold = currentLevel * 10. */
  attributeXp: Partial<Record<ScoutAttribute, number>>;
  /** Insight Points state for eureka-moment actions. */
  insightState?: InsightState;

  // --- Phase 1 extensions ---

  /** IDs of NPC scouts managed by the player (tier 4+). */
  npcScoutIds: string[];
  /** Per-country reputation tracking. */
  countryReputations: Record<string, CountryReputation>;
  /** Relationship with the current club's manager. */
  managerRelationship?: ManagerRelationship;
  /** Active board directives from the club hierarchy (tier 5). */
  boardDirectives: BoardDirective[];
  /** Current international travel booking (null if at home). */
  travelBooking?: TravelBooking;

  // --- Deep Systems Overhaul ---
  /** Rolling accuracy tracking for recent reports. */
  accuracyHistory?: { week: number; season: number; predictedCA: number; actualCA: number; assessmentBasis?: "submission" }[];
  /** Monthly performance pulse grades. */
  performancePulses?: PerformancePulse[];
}

export interface ScoutContractObjectives {
  reportsPerSeason: number;
  minimumAverageQuality: number;
  successfulRecommendations: number;
}

export interface ScoutEmploymentContract {
  id: string;
  clubId: string;
  role: string;
  tier: CareerTier;
  /** Weekly gross salary. */
  weeklySalary: number;
  startSeason: number;
  endSeason: number;
  status: "active" | "expiring" | "expired" | "terminated";
  objectives: ScoutContractObjectives;
  signingBonus: number;
  performanceBonusRate: number;
  severanceWeeks: number;
  educationBudget: number;
  /** Remaining club-funded allowance for travel during this contract. */
  travelBudget?: number;
  territory?: string;
}

export interface JobOffer {
  id: string;
  clubId: string;
  tier: CareerTier;
  /** Human-readable role title, e.g. "Youth Scout", "Head of Scouting". */
  role: string;
  /** Weekly gross salary. */
  salary: number;
  /** Contract duration in seasons. */
  contractLength: number;
  /** Geographic territory assigned (relevant for regional roles). */
  territory?: string;
  objectives?: ScoutContractObjectives;
  signingBonus?: number;
  performanceBonusRate?: number;
  severanceWeeks?: number;
  educationBudget?: number;
  travelBudget?: number;
  /** Marks a renewal offer from the scout's current employer. */
  renewalOfContractId?: string;
  /** Offer expires at end of this week; must accept/reject before then. */
  expiresWeek: number;
}

export interface PerformanceReview {
  season: number;
  reportsSubmitted: number;
  averageQuality: number;
  successfulRecommendations: number;
  tablePoundsUsed: number;
  tablePoundsSuccessful: number;
  reputationChange: number;
  outcome: "promoted" | "retained" | "warning" | "fired";
  contractSummary?: {
    objectivesMet: number;
    objectivesTotal: number;
    reportsTarget: number;
    qualityTarget: number;
    recommendationsTarget: number;
  };
  coverageSummary?: {
    countriesScouted: number;
    regionsScouted: number;
    internationalCountriesScouted: number;
  };
  youthSummary?: {
    unsignedYouthDiscovered: number;
    successfulPlacements: number;
    alumniMilestones: number;
  };
  /** Unresolved training/agency commitments that materially shaped the verdict. */
  developmentSummary?: {
    pressurePenalty: number;
    youthPayoffOffset: number;
    reasons: string[];
  };
}

/**
 * A single recorded change to the scout's reputation for transparency.
 * The dashboard shows recent deltas so the player can understand *why*
 * their reputation is rising or falling each week.
 */
export interface BoardSatisfactionDelta {
  /** Human-readable reason, e.g. "Reports submitted", "Idle week penalty". */
  reason: string;
  /** Signed change value, e.g. +5 or -2. */
  delta: number;
  /** Game week when this change occurred. */
  week: number;
  /** Game season when this change occurred. */
  season: number;
}

export interface PerformancePulse {
  /** Which 4-week period (1-based within season). */
  period: number;
  season: number;
  reportsSubmitted: number;
  reportQualityAvg: number;
  accuracyRate: number;
  /** Verified submission-time comparisons underlying the rate; absent on older pulses. */
  accuracySampleSize?: number;
  signingSuccess: number;
  fatigueAvg: number;
  /** Formal study kept the period professionally productive despite low case volume. */
  professionalDevelopment?: boolean;
  grade: "A" | "B" | "C" | "D" | "F";
  trend: "improving" | "stable" | "declining";
}

/**
 * Monthly snapshot of scout performance for analytics.
 */
export interface ScoutPerformanceSnapshot {
  season: number;
  week: number;
  /** Rolling accuracy metric. */
  accuracy: number;
  /** Cumulative reports submitted. */
  totalReports: number;
  /** Average report quality. */
  avgQuality: number;
  /** Discovery rate (discoveries / reports). */
  discoveryRate: number;
  /** Skill levels at this snapshot. */
  skills: Record<ScoutSkill, number>;
  /** Reputation at this snapshot. */
  reputation: number;
}

/**
 * Board personality archetype. Each personality shifts the satisfaction
 * thresholds, patience decay, and reaction severity.
 *
 * - patient:        Wide neutral band, slow patience decay
 * - impatient:      Narrow neutral band, fast patience decay
 * - penny-pinching: Budget-focused, budget cuts more severe
 * - ambitious:      Expects rapid growth, escalates directive difficulty
 * - hands-off:      Rarely intervenes, wide tolerance bands
 */
export type BoardPersonality =
  | "patient"
  | "impatient"
  | "penny-pinching"
  | "ambitious"
  | "hands-off";

/**
 * Profile of the club's board of directors. Tracks satisfaction,
 * patience, budget willingness, and ultimatum state.
 */
export interface BoardProfile {
  /** Board archetype — affects thresholds and reaction severity. */
  personality: BoardPersonality;
  /** Patience counter 0–100. Decreases when directives fail or scout underperforms. */
  patience: number;
  /** Overall satisfaction with the scouting department 0–100. */
  satisfactionLevel: number;
  /** Budget multiplier applied to directive allocations, range 0.5–2.0. */
  budgetMultiplier: number;
  /** Whether the board has issued a formal ultimatum. */
  ultimatumIssued: boolean;
  /** If ultimatum issued, the week deadline for improvement. */
  ultimatumDeadline?: number;
  /** Season containing the ultimatum deadline (legacy saves may omit it). */
  ultimatumDeadlineSeason?: number;
  /** History of directive type IDs issued (for escalation tracking). */
  recentDirectives: string[];
  /** Earliest fixture-aware game date when another board meeting may be held. */
  nextMeetingAt?: { week: number; season: number };
  /** Durable player-facing account of the last completed board meeting. */
  lastMeetingOutcome?: StakeholderMeetingOutcome;
}

/**
 * A board reaction event triggered by satisfaction thresholds.
 */
export type BoardReactionType =
  | "praise"
  | "warning"
  | "budgetIncrease"
  | "budgetCut"
  | "ultimatum"
  | "demotion"
  | "firing";

export interface BoardReaction {
  /** The type of reaction. */
  type: BoardReactionType;
  /** Human-readable description of what triggered this reaction. */
  trigger: string;
  /** The week this reaction occurred. */
  week: number;
  /** Display message for the inbox / UI. */
  message: string;
}
