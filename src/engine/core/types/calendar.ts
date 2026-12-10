/** Season events, daily results, inbox messages and weekly planning. */

import type { Activity } from "./activities";
import type { ScoutSkill, Specialization } from "./careerProfile";
import type { DiscoveryRecord } from "./discovery";
import type { GameDate } from "./player";
import type { Observation } from "./scouting";
import type { UnsignedYouth } from "./youth";

export type InboxMessageType =
  | "assignment"
  | "feedback"
  | "news"
  | "jobOffer"
  | "event"
  | "directive"
  | "clubResponse"
  | "transferUpdate"
  | "analystReport"
  | "predictionResult"
  | "warning"
  | "gossip"
  | "marketplaceBid"
  | "financial"
  | "performance"
  | "health";

export type InboxRelatedEntity = "player" | "report" | "contact" | "jobOffer" | "tool" | "narrative" | "directive" | "transfer" | "prediction" | "analyst" | "bid" | "seasonEvent" | "assignment" | "gossip" | "placementOffer" | "agencyAgreement" | "placementAftercare" | "prospectBacking";

export interface InboxMessage {
  id: string;
  week: number;
  season: number;
  type: InboxMessageType;
  title: string;
  body: string;
  read: boolean;
  actionRequired: boolean;
  /** ID of the related entity: player, report, job offer, etc. */
  relatedId?: string;
  /** What kind of entity relatedId points to, enabling action buttons. */
  relatedEntityType?: InboxRelatedEntity;
}

/**
 * A multi-week narrative storyline instance.
 * Defined in full in engine/events/storylines.ts — this minimal interface
 * is embedded here so GameState can reference it without a circular dep.
 */
export interface StorylineState {
  id: string;
  templateId: string;
  name: string;
  /** Opaque stage array — typed as unknown[] to avoid pulling in engine deps. */
  stages: unknown[];
  currentStage: number;
  nextStageWeek: number;
  nextStageSeason: number;
  startedWeek: number;
  startedSeason: number;
  resolved: boolean;
  context: Record<string, unknown>;
  /**
   * A generated choice beat blocks the storyline until the corresponding
   * NarrativeEvent is resolved. Optional for compatibility with older saves.
   */
  awaitingChoice?: {
    eventId: string;
    stageIndex: number;
    nextStageIndex: number;
    nextStageWeek?: number;
    nextStageSeason?: number;
    terminal: boolean;
  };
}

export type NarrativeEventType =
  // Original 8
  | "rivalPoach"
  | "rivalPoachBid"
  | "managerFired"
  | "exclusiveTip"
  | "debutHatTrick"
  | "targetInjured"
  | "reportCitedInBoardMeeting"
  | "rivalRecruitment"
  | "agentDeception"
  // Scout Personal Life (6)
  | "burnout"
  | "familyEmergency"
  | "scoutingConference"
  | "mentorOffer"
  | "mediaInterview"
  | "healthScare"
  // Club Drama (6)
  | "boardroomCoup"
  | "budgetCut"
  | "scoutingDeptRestructure"
  | "rivalClubPoach"
  | "managerSacked"
  | "clubFinancialTrouble"
  // Player Stories (8)
  | "wonderkidPressure"
  | "playerHomesick"
  | "hiddenGemVindication"
  | "playerControversy"
  | "youthProdigyDilemma"
  | "injurySetback"
  | "debutBrilliance"
  | "lateBloomingSurprise"
  // Network Events (6)
  | "contactBetrayal"
  | "exclusiveAccess"
  | "agentDoubleDealing"
  | "journalistExpose"
  | "networkExpansion"
  | "contactRetirement"
  // Industry Events (6)
  | "transferRuleChange"
  | "dataRevolution"
  | "youthAcademyScandal"
  | "internationalTournament"
  | "scoutingAwardNomination"
  | "financialFairPlayImpact"
  // Event-director turning points
  | "careerCrossroads"
  | "confidentialityDilemma";

/**
 * A mechanical consequence applied when a narrative event is resolved.
 * Each consequence maps to a specific game state change (reputation, trust,
 * contact relationships, budget, player form, or player market value).
 */
export interface ChainConsequence {
  type: "reputation" | "clubTrust" | "contactRelationship" | "budget" | "form" | "playerValue";
  /** Additive delta for reputation/clubTrust/form; additive for budget; percentage for playerValue. */
  value: number;
  /** Player or contact ID, required for contactRelationship/form/playerValue. */
  targetId?: string;
  /** Human-readable description of why this consequence occurred. */
  description: string;
}

export interface NarrativeEvent {
  id: string;
  type: NarrativeEventType;
  week: number;
  season: number;
  title: string;
  description: string;
  /** IDs of related entities (players, clubs, contacts). */
  relatedIds: string[];
  /** Whether this event has been acknowledged by the player. */
  acknowledged: boolean;
  /** Optional choices the player can make in response. */
  choices?: {
    label: string;
    effect: string;
    /** Player-facing costs and opportunity costs visible before selection. */
    knownTradeoffs?: string[];
  }[];
  /** Index of the choice the player selected (undefined = no choice made). */
  selectedChoice?: number;
  /** Number of weeks the offer remains open after it is generated. */
  decisionDeadlineWeeks?: number;
  /** Explicit timeout choice; omitted means the decision cannot auto-select. */
  defaultChoiceIndex?: number;
  /** Definition ID from the trait-sensitive scouting special-event deck. */
  specialEventId?: string;

  /** Storyline instance that produced this event, when applicable. */
  storylineId?: string;
  /** Zero-based stage within the producing storyline. */
  storylineStage?: number;

  // --- Event Chain fields (F2) ---

  /** Links events that belong to the same narrative chain. */
  chainId?: string;
  /** 1-based position within the chain (1, 2, 3...). */
  chainStep?: number;
  /** ID of the event that triggered this chain continuation. */
  parentEventId?: string;
  /** Absolute week when the follow-up event should fire. */
  followUpWeek?: number;
  /** Escalation level: 0=normal, 1=warning, 2=critical. */
  escalationLevel?: number;
  /** Whether this chain event has been resolved/concluded. */
  resolved?: boolean;
  /** Mechanical consequences applied when this event is resolved. */
  consequences?: ChainConsequence[];
}

export interface TransferWindowState {
  type: TransferWindowType;
  /** Whether the window is currently open. */
  isOpen: boolean;
  /** Week the window opens. */
  openWeek: number;
  /** Week the window closes. */
  closeWeek: number;
  /** How many urgent requests have been made this window. */
  urgentRequestCount: number;
}

export type TransferWindowType = "summer" | "winter";

export interface DaySchedule {
  week: number;
  season: number;
  day: number;
  /** 3 slots per day during transfer windows. */
  slots: (Activity | null)[];
}

export interface SeasonEvent {
  id: string;
  type: SeasonEventType;
  name: string;
  /** Week range when this event is active. */
  startWeek: number;
  endWeek: number;
  description: string;
  /** Mechanical effects applied each week while the event is active. */
  effects?: SeasonEventEffect[];
  /** Player-facing choices that can be resolved once per event. */
  choices?: SeasonEventChoice[];
  /** Scouting decision context for authored events with an opening notice. */
  decisionPrompt?: string;
  /** Player-visible facts fixed when this decision opens. */
  decisionContext?: SeasonalDecisionContext;
  /** The actual trust change at commitment, after applying the current contact's limits. */
  appliedContactTrust?: number;
  /** Which scout specializations should actively make a decision here. */
  relevantSpecializations?: Specialization[];
  /** Whether the player has resolved this event's choices (if any). */
  resolved?: boolean;
  /** Index of the choice the player selected (if resolved via choice). */
  choiceSelected?: number;
}

/**
 * A single mechanical effect that a season event applies to game state.
 * Effects are processed each week the event is active.
 */
export interface SeasonEventEffect {
  type: SeasonEventEffectType;
  /** Numeric value for the effect (e.g., 0.3 = +30% modifier). */
  value: number;
  /** Scope of effect application. Defaults to "global". */
  targetScope?: "global" | "league" | "club";
  /** Optional target entity ID (league or club) for scoped effects. */
  targetId?: string;
}

export type SeasonEventEffectType =
  | "transferPriceModifier"
  | "scoutingCostModifier"
  | "fatigueModifier"
  | "reputationBonus"
  | "youthIntake"
  | "playerAvailability"
  | "injuryRiskModifier"
  | "attributeRevealBonus";

/**
 * A choice presented to the player during a season event.
 * Choosing an option replaces the event's base effects with the choice's effects.
 */
export interface SeasonEventChoice {
  label: string;
  description: string;
  effects: SeasonEventEffect[];
  /** Optional cash expense charged once when the scout commits. */
  commitCost?: number;
  /** Named relationship consequence applied once when committing. */
  contactTrust?: { contactId: string; name: string; delta: number };
  posture?: "present" | "reserve" | "share";
  /** This limited briefing communicates the filed evidence to its audience. */
  sharedEvidence?: boolean;
}

export type SeasonalDecisionType = "earlySeasonAssessment" | "injuryCrisisPeriod" | "midSeasonReview" | "springRevival";

export interface SeasonalDecisionContext {
  evidence?: { playerId: string; reportId: string; name: string; independentWatches: number };
  contact?: { id: string; name: string };
  prior?: Pick<SeasonalDecisionMemory, "season" | "week" | "label" | "posture">;
  /** An exact scout-owned report that has already reached an audience or settled. */
  caseDisposition?: "shared" | "settled";
  deadline?: SeasonalDecisionDeadline;
  monthlyCashCosts?: number;
  notes: string[];
}

export type SeasonalDecisionDeadline =
  | { kind: "vacancy"; clubName: string; due: GameDate; reportAddressesVacancy: boolean }
  | { kind: "retainer"; clubName: string; due: GameDate; reportsOwed: number; fee: number };

export interface SeasonalDecisionMemory {
  season: number;
  week: number;
  label: string;
  posture: NonNullable<SeasonEventChoice["posture"]>;
  playerId?: string;
  reportId?: string;
  contactId?: string;
  sharedEvidence?: boolean;
}

export type SeasonEventType =
  | "preSeasonTournament"
  | "summerTransferWindow"
  | "winterTransferWindow"
  | "internationalBreak"
  | "endOfSeasonReview"
  | "youthCup"
  | "transferDeadlineDrama"
  | "midSeasonFormCheck"
  | "injuryCrisisPeriod"
  | "januaryWindowFrenzy"
  | "springRevival"
  | "titleRacePressure"
  | "seasonAwardsBuildUp"
  | "earlySeasonAssessment"
  | "domesticCupRounds"
  | "fixtureCongestion"
  | "midSeasonReview"
  | "relegationBattle"
  | "europeanQuarterFinals";

export interface DayInteractionOption {
  id: string;
  label: string;
  description: string;
}

export interface DayInteractionState {
  /** Prompt shown to the player for this day/activity. */
  prompt: string;
  /** Available choices for this day. */
  options: DayInteractionOption[];
  /** Choice selected by the player (if resolved). */
  selectedOptionId?: string;
  /** Optional focused youth player for focus-style choices. */
  focusedPlayerId?: string;
  /** Optional focused youth players for split-focus choices (max 3). */
  focusedPlayerIds?: string[];
  /** Maximum number of players that can be selected for focus. */
  maxFocusPlayers?: number;
  /** Whether the player made this call or a standing order resolved it. */
  resolutionMode?: "player" | "delegated";
  /** Standing order used when resolutionMode is delegated. */
  delegationPolicyId?: import("../weeklyStrategy").DelegationPolicyId;
}

export interface DayResult {
  /** Day index 0-6 (Mon-Sun). */
  dayIndex: number;
  /** "Monday", "Tuesday", etc. */
  dayName: string;
  /** The activity for this day (null = rest/free day). */
  activity: Activity | null;
  /** Players observed during this day's activity. */
  observations: { playerId: string; playerName: string; topAttributes: string; age?: number; position?: string }[];
  /** Number of new players discovered. */
  playersDiscovered: number;
  /** Names of reports written. */
  reportsWritten: string[];
  /** Statistical profiles generated (data activities). */
  profilesGenerated: number;
  /** Anomalies flagged (data activities). */
  anomaliesFound: number;
  /** XP gained per scout skill from this day's activity. */
  xpGained: Partial<Record<ScoutSkill, number>>;
  /** Fatigue change from this day's activity. */
  fatigueChange: number;
  /** Quality tier narrative for this activity. */
  narrative: string;
  /** Inbox messages generated by this day's activity. */
  inboxMessages: InboxMessage[];
  /** Optional interactive choice state for this day. */
  interaction?: DayInteractionState;
  /** Optional rare, high-stakes pitch-side encounter with permanent state consequences. */
  touchlineEncounter?: import("../touchlineEncounters").TouchlineEncounterState;
}

export interface WeekSimulationState {
  /** Resolve unattended fixtures in the normal weekly simulation. */
  settleFixturesWithStandingInstructions?: true;
  /** Results for each day processed so far. */
  dayResults: DayResult[];
  /** Current day: -1 = not started, 0-6 = in progress, 7 = all days done. */
  currentDay: number;
  /** True when all days are done but the world tick hasn't run yet. */
  pendingWorldTick: boolean;
  /** Focus-pinned youth target selected during simulation (if any). */
  focusedYouthPlayerId?: string;
  /** Focus-pinned youth targets selected during simulation (if any). */
  focusedYouthPlayerIds?: string[];
  /** Pre-computed youth venue results — applied during advanceWeek to avoid double-processing. */
  youthVenueResults?: {
    visitEffects?: Record<string, {
      buzzIncrease: number;
      visibilityIncrease: number;
      priorEvidenceCount: number;
      priorPreviewIds: string[];
    }>;
    updatedUnsignedYouth: Record<string, UnsignedYouth>;
    newObservations: Record<string, Observation>;
    newDiscoveries: DiscoveryRecord[];
    totalObservations: number;
    totalDiscoveries: number;
  };
}

/** A fixture that features a player of interest to the scout. */
export interface PreviewMatch {
  fixtureId: string;
  homeClubId: string;
  awayClubId: string;
  leagueId: string;
  /** Player IDs from the scout's watchlist appearing in this fixture. */
  watchlistPlayerIds: string[];
  /** Player IDs relevant to active manager directives in this fixture. */
  directivePlayerIds: string[];
  /** Combined relevance score (higher = more important to attend). */
  relevanceScore: number;
}

/** Congestion level for the week. */
export type CongestionLevel = "light" | "moderate" | "heavy";

/** A suggestion for a single day slot in the schedule. */
export interface ScheduleSuggestion {
  dayIndex: number;
  activity: Activity;
  reason: string;
}

/** Priority weights the player can set for schedule suggestions. */
export interface SchedulePriorities {
  /** Weight given to watching tracked/targeted players (0-1). */
  watchlistWeight: number;
  /** Weight given to fulfilling manager directives (0-1). */
  directiveWeight: number;
  /** Weight given to rest/fatigue recovery (0-1). */
  restWeight: number;
}

/** Complete week preview result from generateWeekPreview. */
export interface WeekPreview {
  /** Fixtures featuring players of interest, sorted by relevance. */
  relevantMatches: PreviewMatch[];
  /** Total number of fixtures this week across all leagues. */
  totalFixtures: number;
  /** Congestion level based on fixture density. */
  congestion: CongestionLevel;
  /** Whether the scout should consider resting based on fatigue. */
  fatigueWarning: boolean;
  /** Whether the scout is abroad this week. */
  isAbroad: boolean;
  /** Suggested schedule with reasons. */
  suggestions: ScheduleSuggestion[];
}
