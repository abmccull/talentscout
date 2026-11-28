/** Career creation choices, run identity, difficulty and cross-career rewards. */

/**
 * Primary specialization domains.
 *  - youth:      players under 21; better at reading potential over CA
 *  - firstTeam:  ready-now players; focus on current ability accuracy
 *  - regional:   deep knowledge of one geographic territory
 *  - data:       statistical analysis; unlocks data overlays on reports
 */
export type Specialization = "youth" | "firstTeam" | "regional" | "data";

/**
 * Scout skills â€” determine accuracy and depth of attribute assessments.
 *  - technicalEye:          reading technical attributes
 *  - physicalAssessment:    reading physical attributes
 *  - psychologicalRead:     reading mental and hidden attributes
 *  - tacticalUnderstanding: reading tactical attributes
 *  - dataLiteracy:          interpreting statistics (data specialization perk)
 */
export type ScoutSkill =
  | "technicalEye"
  | "physicalAssessment"
  | "psychologicalRead"
  | "tacticalUnderstanding"
  | "dataLiteracy"
  | "playerJudgment"
  | "potentialAssessment";

/**
 * Scout personal attributes that affect career mechanics.
 *  - networking:    unlocks contacts faster, improves contact quality
 *  - persuasion:    amplifies conviction level impact on club decisions
 *  - endurance:     reduces fatigue accumulation per activity
 *  - adaptability:  reduces accuracy penalty in unfamiliar regions
 *  - memory:        retains more detail from video analysis sessions
 *  - intuition:     chance of detecting hidden attributes without indicators
 */
export type ScoutAttribute =
  | "networking"
  | "persuasion"
  | "endurance"
  | "adaptability"
  | "memory"
  | "intuition";

/**
 * Career progression ladder.
 *  1 = Freelance scout (no club, self-employed)
 *  2 = Part-time regional scout
 *  3 = Full-time club scout
 *  4 = Head of scouting / chief scout
 *  5 = Director of football / sporting director
 */
export type CareerTier = 1 | 2 | 3 | 4 | 5;

export type DifficultyLevel = "casual" | "normal" | "hard" | "ironman";

export interface DifficultyModifiers {
  incomeMultiplier: number;
  expenseMultiplier: number;
  reputationMultiplier: number;
  rivalIntelligence: number;
  developmentRate: number;
  wonderkidRateMultiplier: number;
  permadeath: boolean;
}

export type RunIntegrity = "standard" | "ironman" | "legacy-import";

/** Immutable product mode selected for the career. */
export type GameModeId =
  | "youth-scout"
  | "first-team-scout"
  | "regional-expert"
  | "data-scout";

/** A challenge layers enforceable mutators over a host career mode. */
export type RunKind = "career" | "challenge";

/** Immutable creation-time identity used to replay and compare a career. */
export interface RunManifest {
  /**
   * V1 careers retained only a content fingerprint. V2 additionally retains
   * the immutable definition ledger used to produce it, so content migrations
   * can explain a mismatch instead of treating it as an opaque hash.
   */
  manifestVersion: 1 | 2 | 3;
  rootSeed: string;
  runId: string;
  fingerprint: string;
  creationRulesVersion: string;
  contentVersion: string;
  contentFingerprint: string;
  /** Present for V2 runs; intentionally absent on untouched V1 careers. */
  contentDefinitionIds?: string[];
  /**
   * Authoritative product mode for V3 careers. Older manifests derive this
   * from their immutable specialization through the run-identity helpers.
   */
  gameModeId?: GameModeId;
  /** Whether the career is an open-ended run or a constrained challenge. */
  runKind?: RunKind;
  specialization: Specialization;
  difficulty: DifficultyLevel;
  selectedCountries: string[];
  startingCountry?: string;
  worldTraitIds: string[];
  mutatorIds: string[];
  originId?: string;
  flawId?: string;
  doctrineIds: string[];
  legacyUnlockIds: string[];
  integrity: RunIntegrity;
}

export interface InvalidScenarioArchiveEntry {
  scenarioId: string;
  source: "active" | "completed";
  reason: string;
  archivedWeek: number;
  archivedSeason: number;
}

export interface NewGameConfig {
  scoutFirstName: string;
  scoutLastName: string;
  scoutAge: number;
  specialization: Specialization;
  difficulty: DifficultyLevel;
  worldSeed: string;
  /** Only automatically generated starts use the local profile to vary openings. */
  worldSeedSource?: "generated" | "explicit";
  /** Starting region for regional specialists. Optional for other specs. */
  region?: string;
  /** Countries to include in the game world. Defaults to ["england"]. */
  selectedCountries?: string[];
  /** Starting country for the scout. Defaults to first selected country. */
  startingCountry?: string;
  /** Scout's nationality (display/flavour field). */
  nationality?: string;
  /** Selected portrait avatar (1-6). */
  avatarId?: number;
  /**
   * If set, the scout begins employed at this club (tier 2 club scout).
   * If omitted, the scout starts as a freelancer (tier 1).
   */
  startingClubId?: string;
  /** Player-allocated bonus skill points during scout creation. */
  skillAllocations?: Partial<Record<ScoutSkill, number>>;
  /** Creation-time background with deterministic starting effects. */
  originId?: string;
  /** Chosen weakness with deterministic starting liabilities. */
  flawId?: string;
  /** Career philosophies that modify ongoing simulation pacing and pressure. */
  doctrineIds?: string[];
  /** Applied New Game+ perks and signature hook, retained in the immutable run manifest. */
  legacyUnlockIds?: string[];
  /**
   * Opening experience for Youth freeplay. `auto` launches the authored
   * tutorial only for a new profile and otherwise prefers a dynamic prologue.
   */
  openingMode?: "auto" | "tutorial" | "dynamic" | "desk";
  /**
   * When the opening is the teaching case, start the mentor hour.
   * False plays the same assignment with no spotlight or nav lock.
   */
  guideFirstHour?: boolean;
}

/**
 * The type of bonus a legacy perk provides to a New Game+ career.
 *
 * - `startingContact`   â€” begin with extra contacts from prior career knowledge
 * - `reputationBoost`   â€” flat bonus to starting reputation
 * - `skillBonus`        â€” bonus points to a scout skill
 * - `budgetBonus`       â€” percentage increase to starting financial balance
 * - `knowledgeRetain`   â€” retain a fraction of regional knowledge
 * - `fatigueReduction`  â€” lower starting fatigue ceiling / faster recovery
 */
export type LegacyPerkType =
  | "startingContact"
  | "reputationBoost"
  | "skillBonus"
  | "budgetBonus"
  | "knowledgeRetain"
  | "fatigueReduction";

/**
 * A single legacy perk earned through prior career achievement.
 * Perks are applied when starting a New Game+ run.
 */
export interface LegacyPerk {
  /** Unique perk identifier (e.g. "starting_network", "reputation_head_start"). */
  id: string;
  /** Display name shown in the perk selection UI. */
  name: string;
  /** Short description of what this perk does. */
  description: string;
  /** The mechanical bonus category. */
  type: LegacyPerkType;
  /** Numeric value of the bonus (interpretation depends on `type`). */
  value: number;
  /** The achievement ID or career milestone that unlocked this perk. */
  unlockedBy: string;
}

/**
 * Summary of a single completed career, stored in the legacy profile.
 */
export interface CompletedCareerLegacyEvidence {
  version: 1;
  /** Countries with at least one submitted report, bounded during archival. */
  scoutedCountryIds: string[];
}

export interface CompletedCareer {
  /** Scout display name for the career history. */
  scoutName: string;
  /** The highest career tier reached during this career. */
  finalTier: number;
  /** Total seasons played in this career. */
  seasonsPlayed: number;
  /** Total player discoveries recorded. */
  totalDiscoveries: number;
  /** Predictive hit rate: fraction of tracked reports whose players later met success criteria (0-1). */
  hitRate: number;
  /** Primary specialization used in this career. */
  specialization: Specialization;
  /** IDs of scenarios completed during this career. */
  completedScenarios: string[];
  /** The legacy score achieved at career end. */
  legacyScoreTotal: number;
  /** Bounded public milestone evidence used to rederive New Game+ entitlements. */
  legacyEvidence?: CompletedCareerLegacyEvidence;
  /** Public-evidence identity earned by this career. Optional for legacy profiles. */
  signature?: import("../../career/legacySignature").CareerSignature;
  /** Bounded closing chapter assembled from this career's visible record. */
  finalChapter?: import("../../career/legacySignature").CareerFinalChapter;
  /** In-game completion date ordinal (legacy archives may contain wall-clock timestamps). */
  completedAt: number;
}

/**
 * Bounded proof created while migrating profiles that predate per-career
 * entitlement evidence. Only Regional Memory ever used information that the
 * old completed-career archive did not retain.
 */
export interface LegacyEntitlementMigrationEvidence {
  version: 1;
  grandfatheredPerkIds: ["regional_memory"];
  /** Number of oldest archived careers covered by the one-time migration. */
  migratedCareerCount: number;
  /** Stable checksum of the profile identity and sanitized pre-migration careers. */
  careerFingerprint: string;
}

/**
 * Persistent cross-career profile that tracks cumulative achievements
 * and unlocks for New Game+ mode. Stored in localStorage, not in
 * individual game saves.
 */
export interface LegacyProfile {
  /** Unique profile identifier. */
  id: string;
  /** Present on profiles processed by the evidence-backed entitlement system. */
  entitlementSchemaVersion?: 1;
  /** One-time, narrowly scoped compatibility proof for pre-evidence profiles. */
  entitlementMigrationEvidence?: LegacyEntitlementMigrationEvidence;
  /** All completed careers, newest first. */
  completedCareers: CompletedCareer[];
  /** Scenario IDs unlocked for future playthroughs. */
  unlockedScenarios: string[];
  /** All legacy perks earned across careers. */
  legacyPerks: LegacyPerk[];
  /** Cumulative discoveries across all completed careers. */
  totalDiscoveries: number;
  /** Cumulative seasons played across all completed careers. */
  totalSeasonsPlayed: number;
  /** Best hit rate achieved in any single career (0-1). */
  bestHitRate: number;
  /** Highest legacy score achieved in any single career. */
  bestLegacyScore: number;
  /** Highest career tier reached across all careers. */
  highestTierReached: number;
}
