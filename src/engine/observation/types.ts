/**
 * Observation Engine Types
 *
 * Type definitions for the Universal Observation Engine — an interactive
 * scouting system that replaces background-processed activities with
 * player-driven observation sessions across all 4 specializations.
 *
 * Modes:
 *  - fullObservation:   Live match/session watching with focus token management
 *  - investigation:     Dialogue-tree based information gathering
 *  - analysis:          Data exploration and pattern recognition
 *  - quickInteraction:  Single-screen strategic decision sessions
 */

import type {
  ActivityType,
  Specialization,
  PlayerAttribute,
  AttributeDomain,
  CulturalInsight,
  TravelPosture,
  EvidenceConfidenceBand,
  ObservationHalftimeApproach,
  PlayerRole,
  ScoutCueReading,
  ScoutingEvidenceDecision,
  ScoutingQuestionId,
} from "@/engine/core/types";
import type { ObservationSituationSnapshot } from "./situations";
import type { CountryCalendarEffects } from "@/engine/world/footballCultureCalendar";

// =============================================================================
// PRIMITIVES & ENUMS
// =============================================================================

/** The four interactive session modes, each with a distinct UX pattern. */
export type ObservationMode =
  | "fullObservation"
  | "investigation"
  | "analysis"
  | "quickInteraction";

/** State machine states for an ObservationSession. */
export type SessionState = "setup" | "active" | "reflection" | "complete";

/**
 * The attribute domain lens a scout applies when focusing on a player.
 * Mirrors AttributeDomain but adds 'general' for unfocused observation.
 */
export type LensType = "technical" | "physical" | "mental" | "tactical" | "general";

/** Whether a hypothesis is open, accumulating evidence, or resolved. */
export type HypothesisState =
  | "open"
  | "supported"
  | "contradicted"
  | "confirmed"
  | "debunked";

/** The real source that produced a durable piece of hypothesis evidence. */
export type HypothesisEvidenceSource =
  | "observation"
  | "contactIntel"
  | "reflection"
  | "careerOutcome"
  | "legacy";

/** Qualitative signal carried by evidence before it is interpreted against a claim. */
export type HypothesisEvidenceSignal = "positive" | "negative" | "mixed";

/** Visible opposition descriptors used to tailor a watch without exposing team truth. */
export interface ObservationOpponentContext {
  name?: string;
  relativeStrength?: "weaker" | "even" | "stronger" | "unknown";
  tacticalFrame?: ObservationSituationSnapshot["tacticalFrame"];
  familiarity?: "known" | "unfamiliar";
}

/**
 * Save-safe context carried into one session. These are snapshots of knowledge
 * the scout already owns, never a second source of player or report truth.
 */
export interface ObservationExperienceSnapshot {
  /** Question-specific scout skills on the canonical 1-20 scale. */
  skillByQuestion?: Partial<Record<ScoutingQuestionId, number>>;
  /** Existing country knowledge on the canonical 0-100 scale. */
  regionalKnowledgeLevel?: number;
  priorObservationCount?: number;
  priorIndependentContextCount?: number;
  priorEvidenceQuality?: number;
  priorQuestionIds?: ScoutingQuestionId[];
  openQuestionIds?: ScoutingQuestionId[];
  priorContextKeys?: string[];
}

/** A contextual angle around one canonical scouting question. */
export interface ContextualScoutingQuestion {
  id: ScoutingQuestionId;
  score: number;
  recommended: boolean;
  roleAngle: string;
  contextAngle: string;
  prompt: string;
  reason: string;
}

export type ObservationSignalOutcome = "clear" | "weak" | "noSignal";

/** Player-safe explanation of what this session actually established. */
export interface ObservationSignalAssessment {
  outcome: ObservationSignalOutcome;
  score: number;
  cueCount: number;
  usableCueCount: number;
  comparisonReady: boolean;
  contextChanged: boolean;
  summary: string;
  reasons: string[];
}

// =============================================================================
// FOCUS TOKEN SYSTEM
// =============================================================================

/**
 * A single allocation of a focus token to a player for a lens + phase range.
 * Tokens spent here are deducted from FocusTokenState.available.
 */
export interface FocusAllocation {
  /** The player this focus token is assigned to. */
  playerId: string;
  /** The attribute lens active during this allocation. */
  lens: LensType;
  /** Phase index (0-based) when focus was allocated. */
  startPhase: number;
  /** How many consecutive phases this allocation has been active. */
  phasesActive: number;
}

/**
 * Manages the focus token budget for a session.
 * Tokens typically refresh at half-time for match-type sessions.
 */
export interface FocusTokenState {
  /** Tokens currently available to spend. */
  available: number;
  /** Maximum tokens per half (typically 3). */
  total: number;
  /** All active and historical focus allocations in this session. */
  allocations: FocusAllocation[];
  /** Legacy serialized counter; never affected evidence. Ignored on resume. */
  warmupPhases?: Record<string, number>;
}

// =============================================================================
// PLAYER MOMENTS (Full Observation)
// =============================================================================

/**
 * A single observable moment involving a player during a session phase.
 * What the scout perceives depends on whether that player is focused.
 */
export interface PlayerMoment {
  /** Unique identifier within the session. */
  id: string;
  /** Stable action semantics; older saved moments use conservative attribute/context inference. */
  actionId?: string;
  /** The player this moment belongs to. */
  playerId: string;
  /** The opening watch gives this action a clear sightline when its player is in focus. */
  clearSightline?: boolean;
  /** Category of action this moment represents. */
  momentType:
    | "technicalAction"
    | "physicalTest"
    | "mentalResponse"
    | "tacticalDecision"
    | "characterReveal";
  /**
   * Raw quality of the moment on a 1–10 scale.
   * Feeds into attribute reading confidence calculations.
   */
  quality: number;
  /** Attributes that this moment provides evidence about. */
  attributesHinted: PlayerAttribute[];
  /** Detailed description shown when the scout is actively focusing on this player. */
  description: string;
  /** Vague description shown when the player is not focused — peripheral vision only. */
  vagueDescription: string;
  /** Whether this moment occurred under pressure (multiplies reading confidence). */
  pressureContext: boolean;
  /** True if this moment is exceptional enough to be worth flagging immediately. */
  isStandout: boolean;
}

// =============================================================================
// DIALOGUE SYSTEM (Investigation Mode)
// =============================================================================

/**
 * Consequence that flows from an explicit dialogue choice.
 */
export interface DialogueConsequence {
  /** A failed bold approach costs access and reputation, including outside the contact book. */
  reputationCost?: number;
  /** Narrative text shown to the player describing what happens. */
  narrativeText: string;
  /** Change to the contact relationship score (-5 to +5 typical range). */
  relationshipDelta?: number;
  /** Bonus insight points awarded for this outcome. */
  insightBonus?: number;
}

/** Immutable, auditable result of one investigation response. */
export interface DialogueChoiceResolution {
  reputationCost?: number;
  phaseIndex: number;
  nodeId: string;
  optionId: string;
  optionText: string;
  narrativeText: string;
  insightPointsAwarded: number;
  /** The bounded change actually applied, not merely the requested delta. */
  relationshipDeltaApplied: number;
  sourceContactId?: string;
}

/**
 * A single choice the scout can make within a DialogueNode.
 */
export interface DialogueOption {
  /** Unique identifier within the parent DialogueNode. */
  id: string;
  /** The text of the choice as shown to the player. */
  text: string;
  /**
   * Minimum relationship score required to unlock this option.
   * Undefined means no restriction.
   */
  requiresRelationship?: number;
  /** How risky this approach is — affects possible outcomes. */
  riskLevel: "safe" | "moderate" | "bold";
  /** What happens when the player picks this option. */
  outcome: DialogueConsequence;
}

/**
 * A node in the investigation dialogue tree.
 * Each node represents a conversational beat with one speaker.
 */
export interface DialogueNode {
  /** Unique identifier within the session phase. */
  id: string;
  /** Name of the person speaking (contact, player, coach, parent, etc.). */
  speaker: string;
  /** The text of what the speaker says. */
  text: string;
  /** Choices available to the scout at this node. */
  options: DialogueOption[];
}

// =============================================================================
// DATA POINTS (Analysis Mode)
// =============================================================================

/**
 * A single unit of data presented during an Analysis mode session.
 * The scout interacts by flagging, annotating, and cross-referencing points.
 */
export interface DataPoint {
  /** Unique identifier within the session phase. */
  id: string;
  /** Player this data point relates to. Undefined for team/league-level data. */
  playerId?: string;
  /** Display identity captured when the session is opened. */
  playerName?: string;
  /** False when the match ledger cannot support a measurement. */
  hasEvidence?: boolean;
  /** Human-readable label for the data point (e.g. "Progressive Passes / 90"). */
  label: string;
  /** The data value — numeric or categorical. */
  value: number | string;
  /** How to interpret this data point. */
  category: "statistical" | "comparison" | "trend" | "anomaly";
  /** Whether this point is visually highlighted as particularly significant. */
  isHighlighted: boolean;
  /** Attributes this data point provides indirect evidence about. */
  relatedAttributes?: PlayerAttribute[];
}

/** Immutable reward snapshot for the one analysis point selected in a phase. */
export interface DataPointSelectionResolution {
  phaseIndex: number;
  pointId: string;
  pointLabel: string;
  insightPointsAwarded: number;
}

// =============================================================================
// STRATEGIC CHOICES (Quick Interaction Mode)
// =============================================================================

/**
 * A single strategic option in a Quick Interaction session.
 * These sessions present 2–4 choices with no phase timeline.
 */
export interface StrategicChoice {
  /** Unique identifier within the session. */
  id: string;
  /** Short label for the choice. */
  text: string;
  /** Longer description of what this option entails. */
  description: string;
  /** Narrative description of what happens when this choice is selected. */
  effect: string;
  /** The category of real-world impact this choice produces. */
  outcomeType: "territory" | "priority" | "network" | "technique";
  /** Bounded, player-visible tradeoff applied exactly once when locked. */
  impact: StrategicChoiceImpact;
}

/** Mechanical consequences attached to a strategic choice. */
export interface StrategicChoiceImpact {
  /** Insight banked by completing the session after making this choice. */
  insightPoints: number;
  /** Extra fatigue banked by completing the session after making this choice. */
  fatigueDelta: number;
  /** Bonus used when deriving the completed session's quality tier. */
  qualityModifier: number;
}

/** Immutable snapshot of a strategic choice at the moment it is locked. */
export interface StrategicChoiceResolution {
  phaseIndex: number;
  choiceId: string;
  choiceText: string;
  outcomeType: StrategicChoice["outcomeType"];
  insightPointsAwarded: number;
  fatigueDelta: number;
  qualityModifier: number;
}

// =============================================================================
// ATMOSPHERE SYSTEM
// =============================================================================

/**
 * A dynamic event that occurs during a session phase, altering conditions.
 * Can amplify certain attributes (crowd noise helps spot composure),
 * dampen others (chaos obscures technical fine detail), or create distractions.
 */
export interface AtmosphereEvent {
  /** Unique identifier within the session. */
  id: string;
  /** Narrative description of the event. */
  description: string;
  /** How this event modifies the observation environment. */
  effect: "amplify" | "dampen" | "distraction" | "reveal";
  /** The attributes affected by this event (if applicable). */
  affectedAttributes?: PlayerAttribute[];
  /**
   * Change to overall observation noise for this phase.
   * Positive = more noise (harder to read), negative = clearer conditions.
   */
  noiseDelta: number;
}

/**
 * Describes the environmental and atmospheric conditions of an observation venue.
 * These modifiers apply across the entire session and shape which attributes
 * are easier or harder to observe accurately.
 */
export interface VenueAtmosphere {
  /** Whether the play takes place inside a weatherproof hall. */
  indoor?: boolean;
  /** Type identifier for the venue (maps to YouthVenueType or ActivityType). */
  venueType: string;
  /**
   * Overall chaos level on a 0–1 scale.
   * Higher chaos increases reading noise for all attributes.
   */
  chaosLevel: number;
  /** Attributes that are easier to observe in this environment. */
  amplifiedAttributes: PlayerAttribute[];
  /** Attributes that are harder to observe in this environment. */
  dampenedAttributes: PlayerAttribute[];
  /** Optional weather description affecting outdoor venues. */
  weather?: string;
  /**
   * Crowd intensity on a 0–1 scale.
   * High intensity amplifies mental and hidden attribute signals.
   */
  crowdIntensity: number;
  /** Short narrative description of the venue's atmosphere. */
  description: string;
}

// =============================================================================
// HYPOTHESIS SYSTEM (Investigation Mode)
// =============================================================================

/**
 * A single piece of evidence supporting or contradicting a hypothesis.
 */
export interface HypothesisEvidence {
  /** Stable deterministic id. Optional only for evidence loaded from old saves. */
  id?: string;
  /** Game week this evidence was gathered. */
  week: number;
  /** Game season this evidence was gathered. Optional for old saves. */
  season?: number;
  /** Whether the evidence supports or contradicts the hypothesis. */
  direction: "for" | "against";
  /** Narrative description of what was observed or learned. */
  description: string;
  /** How strongly this evidence affects the hypothesis state. */
  strength: "weak" | "moderate" | "strong";
  /** Kind of source that produced the evidence. */
  sourceType?: HypothesisEvidenceSource;
  /** Observation, session, contact-intel, or outcome id backing this evidence. */
  sourceId?: string;
  /** Scouting context in which the evidence was gathered. */
  context?: string;
  /**
   * Evidence with the same independence key counts as one source when a
   * hypothesis is resolved. This prevents several moments from one match from
   * masquerading as several independent confirmations.
   */
  independenceKey?: string;
  /** Raw qualitative signal before comparison with the claim's expected signal. */
  signal?: HypothesisEvidenceSignal;
}

/**
 * A working theory the scout is testing about a player's attributes.
 * Hypotheses accumulate evidence across multiple sessions before resolving.
 */
export interface Hypothesis {
  /** Unique identifier. */
  id: string;
  /** The player this hypothesis is about. */
  playerId: string;
  /** The hypothesis statement (e.g. "He struggles under high-pressure moments"). */
  text: string;
  /** The attribute domain this hypothesis relates to. */
  domain: AttributeDomain;
  /** Current resolution state of the hypothesis. */
  state: HypothesisState;
  /** Game week the hypothesis was first formed. */
  createdAtWeek: number;
  /** Game season the hypothesis was first formed. Optional for old saves. */
  createdAtSeason?: number;
  /** Last game date at which independent evidence changed the hypothesis. */
  lastUpdatedWeek?: number;
  lastUpdatedSeason?: number;
  /**
   * Signal that would support this claim. Auto-generated hypotheses always set
   * this. Legacy/manual hypotheses default to a positive signal.
   */
  expectedSignal?: Exclude<HypothesisEvidenceSignal, "mixed">;
  /** Ordered list of evidence gathered for and against this hypothesis. */
  evidence: HypothesisEvidence[];
}

// =============================================================================
// FLAGGED MOMENTS
// =============================================================================

/**
 * A moment the scout has actively flagged for follow-up or report inclusion.
 * This is an enriched version of the core FlaggedMoment — includes the full
 * PlayerMoment data, a scout reaction, and an optional annotation note.
 */
export interface SessionFlaggedMoment {
  /** Unique identifier within the session. */
  id: string;
  /** 0-based index of the phase in which this moment occurred. */
  phaseIndex: number;
  /** The underlying player moment that was flagged. */
  moment: PlayerMoment;
  /** The scout's immediate qualitative reaction to this moment. */
  reaction: "promising" | "concerning" | "interesting" | "needs_more_data";
  /** Match minute or session step number at the time of the moment. */
  minute: number;
  /** Optional free-text annotation written by the scout. */
  note?: string;
}

// =============================================================================
// SESSION PHASES
// =============================================================================

/**
 * A single phase (step) within an ObservationSession.
 * Each mode populates different optional phase fields.
 */
export interface SessionPhase {
  /** 0-based index of this phase within the session. */
  index: number;
  /**
   * The match minute or step number this phase represents.
   * For non-match sessions this is a sequential step counter.
   */
  minute: number;
  /** Narrative description of what is happening in this phase. */
  description: string;

  // --- Full Observation fields ---
  /** Observable player moments in this phase (fullObservation mode). */
  moments: PlayerMoment[];

  // --- Investigation fields ---
  /** Dialogue nodes to process in this phase (investigation mode). */
  dialogueNodes?: DialogueNode[];
  /** One immutable selected option per dialogue node, keyed by node id. */
  selectedDialogueOptionIds?: Record<string, string>;
  /** Exact applied consequences, keyed by dialogue node id. */
  dialogueChoiceResolutions?: Record<string, DialogueChoiceResolution>;

  // --- Analysis fields ---
  /** Data points presented in this phase (analysis mode). */
  dataPoints?: DataPoint[];
  /** The one immutable data point selected in this phase. */
  selectedDataPointId?: string;
  /** Exact reward applied for the selected data point. */
  dataPointResolution?: DataPointSelectionResolution;

  // --- Quick Interaction fields ---
  /** Strategic choices presented in this phase (quickInteraction mode). */
  choices?: StrategicChoice[];
  /** The one immutable choice locked for this phase, when resolved. */
  selectedChoiceId?: string;
  /** Snapshot used to preserve exact rewards and costs across serialization. */
  choiceResolution?: StrategicChoiceResolution;

  // --- Shared optional fields ---
  /** An atmosphere event that fires at the start of this phase. */
  atmosphereEvent?: AtmosphereEvent;
  /**
   * True when this phase represents a half-time break in a match session.
   * Focus tokens refresh when this is true.
   */
  isHalfTime?: boolean;
}

// =============================================================================
// SESSION PLAYER
// =============================================================================

/**
 * A player who is visible and trackable within a session.
 * The full PlayerProfile lives in GameState; this is a lightweight session view.
 */
export interface SessionPlayer {
  clubId?: string;
  age?: number;
  /** Reference to the PlayerProfile id in GameState. */
  playerId: string;
  /** Display name for the session UI. */
  name: string;
  /** Playing position (e.g. "CAM", "CB"). */
  position: string;
  /** Optional tactical role snapshot used only to tailor observation questions. */
  naturalRole?: PlayerRole;
  /** Private, blended first-touch and decision skill for generating visible play. */
  receivingCraft?: number;
  /** Private performance inputs for new internal recordings. Never copied onto a shirt, mark or film. */
  footballSkills?: {
    firstTouch: number; anticipation: number; decisionMaking: number; passing: number;
    finishing: number; marking: number; tackling: number; agility: number;
  };
  /** Inputs at kick-off. The recording keeps visible touches and runs only. */
  playingFoot?: "left" | "right" | "both";
  matchForm?: number;
  runningPace?: number;
  clubStyle?: { pressingIntensity: number; width: number };
  /** Whether the scout currently has a focus token allocated to this player. */
  isFocused: boolean;
  /** Phase indices (0-based) during which the scout focused on this player. */
  focusedPhases: number[];
  /** The lens currently active for this player, if focused. */
  currentLens?: LensType;
  /** Durable per-phase focus history used to resolve evidence at session end. */
  focusHistory: Array<{ phaseIndex: number; lens: LensType }>;
}

// =============================================================================
// CORE SESSION TYPE
// =============================================================================

/**
 * The primary state machine for an interactive observation session.
 * Created by the session factory, mutated by player actions, and resolved
 * into a SessionResult when state reaches 'complete'.
 */
export interface ObservationSession {
  /** Staff can review only evidence gathered with a kit present when the visit began. */
  fieldKitAtArrival?: boolean;
  fieldAccount?: import("../fieldwork/account").FieldVisitAccount;
  fieldReadingDraft?: {factId:string; reading:import("../fieldwork/account").FieldReading};
  /** Other simultaneously booked tournament pitches; a switch takes effect at the next window. */
  fieldPitches?: {id:string; ground:import("../world/observationGroundTypes").GroundSnapshot; account:import("../fieldwork/account").FieldVisitAccount}[];
  nextFieldPitchId?: string;
  /** Recorded once for a new watch. An earlier save can still finish its original film. */
  recordedFilm?: import("./touchlineFilmTypes").PhysicalEyeTestClip[];
  observationGround?: import("../world/observationGrounds").GroundSnapshot;
  /** Absent on a legacy watch in progress: finish using its original evidence rules. */
  eyeTestVersion?: 1;
  /** Fieldwork interactions are frozen with a visit so earlier saves keep their original flow. */
  fieldwork?: { subjectId?: string; completedPassages?: number[]; finishedAtTouchline?: true };
  commissionVisitId?: string;
  fieldVisitReturn?: import("../core/types/activities").Activity["fieldVisitReturn"];
  staffReferralWatch?: true;
  mandateVisit?: import("../core/types/activities").Activity["mandateVisit"];
  fieldVisitOpponent?: import("../core/types/activities").Activity["returnOpponent"];
  /** Missing on older in-progress watches, whose original footage must stay reproducible. */
  contextualFilm?: true;
  /** The itinerary day for this particular watch, if it was actually booked. */
  watchedDayIndex?: number;
  eyeTestFollowUp?: import("../core/types/scouting").PlannedEyeTest;
  watchSourceId?: string;
  eyeTestMarks?: import("../core/types/scouting").EyeTestMark[];
  /** Phases which have contributed observation insight, including previously awarded legacy marks. */
  eyeTestInsightPhases?: number[];
  touchlineDecision?: import("../core/types/youth").TouchlineDecision;
  /** Prospect explicitly associated with the activity. General briefings have no subject. */
  targetPlayerId?: string;
  /** Unique session identifier (UUID). */
  id: string;
  /**
   * Scheduled activity instance key that spawned this session.
   * Uses calendar `instanceId` where available, with a deterministic fallback.
   */
  activityInstanceId?: string;
  /** The interactive mode for this session. */
  mode: ObservationMode;
  /** The activity type that spawned this session. */
  activityType: ActivityType;
  /** Scout specialization active for this session. */
  specialization: Specialization;
  /** Current state machine state. */
  state: SessionState;
  /** All phases in this session, in order. */
  phases: SessionPhase[];
  /** Index of the phase currently being processed (0-based). */
  currentPhaseIndex: number;
  /** Focus token budget and allocation tracking. */
  focusTokens: FocusTokenState;
  /** Moments the scout has explicitly flagged during the session. */
  flaggedMoments: SessionFlaggedMoment[];
  /** Active hypotheses the scout is investigating. */
  hypotheses: Hypothesis[];
  /** Insight points accumulated during this session. */
  insightPointsEarned: number;
  /** Reflection notes written by the scout (populated in 'reflection' state). */
  reflectionNotes: string[];
  /** Deliberate question chosen before the session begins. */
  scoutingQuestionId?: ScoutingQuestionId;
  /** Contextual variants of the canonical question set. Optional on old saves. */
  questionOptions?: ContextualScoutingQuestion[];
  /** Deterministically resolved, player-safe cue reads for live moments. */
  cueReadings?: ScoutCueReading[];
  /** Player interpretations locked during reflection. */
  evidenceDecisions?: Record<string, ScoutingEvidenceDecision>;
  /** Mid-session adjustment used to shape second-half attention. */
  halftimeApproach?: ObservationHalftimeApproach;
  /** Knowledge snapshot used to calibrate novelty and weak-signal outcomes. */
  observerContext?: ObservationExperienceSnapshot;
  /** Visible opponent descriptors used to tailor this watch. */
  opponentContext?: ObservationOpponentContext;
  /** Internal session performance draws; never part of scout knowledge. */
  performanceOffsets?: Record<string, number>;
  /** Environmental/atmospheric context for this session. */
  venueAtmosphere?: VenueAtmosphere;
  /** Persisted context that explains what this specific watch could reveal. */
  situation?: ObservationSituationSnapshot;
  /** Country whose football environment is being interpreted. */
  countryId?: string;
  /** Earned insights used to construct the situation. Optional on legacy sessions. */
  culturalInsights?: CulturalInsight[];
  /** Persisted country-season context used to construct this session. */
  culturalCalendarEffects?: CountryCalendarEffects;
  /** Purpose selected for the active international trip, if any. */
  travelPosture?: TravelPosture;
  /** All players visible in this session. */
  players: SessionPlayer[];
  /** Game week this session started. */
  startedAtWeek: number;
  /** Season this session started. */
  startedAtSeason: number;
  /** Scout's career path for dialogue text resolution. */
  careerPath?: "club" | "independent";
  /** Persistent contact whose relationship can be changed by investigation choices. */
  sourceContactId?: string;
  /** Snapshot used to explain the relationship affected by this session. */
  sourceContactName?: string;
  /** Authoritative in-session relationship after resolved dialogue choices. */
  sourceRelationshipScore?: number;
}

// =============================================================================
// SESSION CONFIG & RESULT
// =============================================================================

/**
 * Input configuration for creating a new ObservationSession.
 * Passed to the session factory function.
 */
export interface SessionConfig {
  /** A booked client second watch is played on its actual pitch. */
  commissionVisitId?: string;
  staffReferralWatch?: true;
  mandateVisit?: import("../core/types/activities").Activity["mandateVisit"];
  fieldVisitReturn?: import("../core/types/activities").Activity["fieldVisitReturn"];
  observationGround?: import("../world/observationGrounds").GroundSnapshot;
  eyeTestFollowUp?: import("../core/types/scouting").PlannedEyeTest;
  /** The scheduled activity type determining mode and phase count. */
  activityType: ActivityType;
  /** Scheduled activity instance key (calendar instanceId or deterministic fallback). */
  activityInstanceId?: string;
  /** The scout's active specialization for this session. */
  specialization: Specialization;
  /** Optional deliberate question; a specialization-aligned default is used when omitted. */
  scoutingQuestionId?: ScoutingQuestionId;
  /** Optional player-safe knowledge snapshot for contextual question selection. */
  observerContext?: ObservationExperienceSnapshot;
  /** Optional visible match/opponent context. */
  opponentContext?: ObservationOpponentContext;
  /** Venue type string for atmosphere generation. Defaults to activityType. */
  venueType?: string;
  /** Country whose football environment shapes this session. */
  countryId?: string;
  /** Cultural knowledge already earned by the scout in that country. */
  culturalInsights?: CulturalInsight[];
  /** Persisted country-season context resolved from authoritative save state. */
  culturalCalendarEffects?: CountryCalendarEffects;
  /** Purpose selected for the active international trip, if any. */
  travelPosture?: TravelPosture;
  /** If set, this session is a follow-up focused on a specific player. */
  targetPlayerId?: string;
  /** The pool of players available to observe in this session. */
  playerPool: {
    playerId: string;
    name: string;
    position: string;
    naturalRole?: PlayerRole;
  }[];
  /** Unresolved hypotheses carried forward from earlier sessions. */
  initialHypotheses?: Hypothesis[];
  /** RNG seed for deterministic session generation. */
  seed: string;
  /** Current game week. */
  week: number;
  /** Current season. */
  season: number;
  /** Scout's career path — affects dialogue text (e.g. "your club" vs "the interested parties"). */
  careerPath?: "club" | "independent";
  /** Contact whose persistent relationship is at stake in this investigation. */
  sourceContactId?: string;
  sourceContactName?: string;
  sourceRelationshipScore?: number;
}

/**
 * The resolved output of a completed ObservationSession.
 * Consumed by the report generation and attribute update pipeline.
 */
export interface SessionResult {
  /** ID of the session that produced this result. */
  sessionId: string;
  /** Scheduled activity instance key resolved for this session, if supplied. */
  activityInstanceId?: string;
  /** The mode the session ran in. */
  mode: ObservationMode;
  /** The activity type that was completed. */
  activityType: ActivityType;
  /** All moments the scout flagged during the session. */
  flaggedMoments: SessionFlaggedMoment[];
  /** Hypotheses that were updated during this session. */
  hypothesesUpdated: Hypothesis[];
  /** Total insight points earned. */
  insightPointsEarned: number;
  /** Strategic decisions locked during a quick-interaction session. */
  strategicChoices: StrategicChoiceResolution[];
  /** Extra fatigue created by those decisions. Applied only on completion. */
  fatigueDelta: number;
  /** Durable quick-interaction modifier used to derive session quality. */
  qualityModifier: number;
  /** Reflection notes written during the reflection phase. */
  reflectionNotes: string[];
  /** Question and calibration state that produced the structured evidence. */
  scoutingQuestionId?: ScoutingQuestionId;
  evidenceConfidence?: EvidenceConfidenceBand;
  signalAssessment?: ObservationSignalAssessment;
  /** Quality tier label from the activity quality system (e.g. "elite", "good"). */
  qualityTier: string;
  /** Number of phases the scout completed before ending the session. */
  phasesCompleted: number;
  /** Total number of phases in the session. */
  totalPhases: number;
  /** IDs of players that received at least one focus token during the session. */
  focusedPlayerIds: string[];
}

// =============================================================================
// ACTIVITY → MODE MAP
// =============================================================================

/**
 * Maps every interactive ActivityType to its ObservationMode.
 * Non-interactive activities (rest, travel, study, writeReport, etc.) are
 * deliberately excluded — they are handled by the background processing pipeline.
 */
export const ACTIVITY_MODE_MAP: Record<string, ObservationMode> = {
  // --- Full Observation ---
  schoolMatch: "fullObservation",
  grassrootsTournament: "fullObservation",
  streetFootball: "fullObservation",
  academyTrialDay: "fullObservation",
  youthFestival: "fullObservation",
  academyVisit: "fullObservation",
  youthTournament: "fullObservation",
  attendMatch: "fullObservation",
  reserveMatch: "fullObservation",
  trainingVisit: "fullObservation",
  trialMatch: "fullObservation",
  scoutingMission: "fullObservation",

  // --- Investigation ---
  followUpSession: "investigation",
  parentCoachMeeting: "investigation",
  contractNegotiation: "investigation",
  networkMeeting: "investigation",
  agentShowcase: "investigation",
  freeAgentOutreach: "investigation",
  loanMonitoring: "investigation",

  // --- Analysis ---
  databaseQuery: "analysis",
  watchVideo: "analysis",
  deepVideoAnalysis: "analysis",
  algorithmCalibration: "analysis",
  marketInefficiency: "analysis",
  oppositionAnalysis: "analysis",
  loanRecommendation: "analysis",

  // --- Quick Interaction ---
  statsBriefing: "quickInteraction",
  dataConference: "quickInteraction",
  assignTerritory: "quickInteraction",
  analyticsTeamMeeting: "quickInteraction",
} satisfies Partial<Record<ActivityType, ObservationMode>>;

// =============================================================================
// PHASE COUNT RANGES
// =============================================================================

/**
 * Maps each interactive activity/venue type to a [minPhases, maxPhases] tuple.
 * The session factory picks a random count within this range using the session seed.
 */
export const VENUE_PHASE_RANGES: Record<string, [number, number]> = {
  // Youth / Full Observation
  // Early Access tuning: youth live-observation loops should feel complete in
  // roughly 5-8 meaningful beats, not 8-14 mostly passive phase advances.
  schoolMatch: [5, 8],
  grassrootsTournament: [6, 8],
  streetFootball: [6, 8],
  academyTrialDay: [5, 7],
  youthFestival: [6, 8],

  // Youth / Full Observation (continued)
  academyVisit: [5, 7],
  youthTournament: [6, 8],

  // Investigation
  followUpSession: [4, 6],
  parentCoachMeeting: [3, 5],

  // First-team / Full Observation
  attendMatch: [12, 18],
  reserveMatch: [8, 12],
  trainingVisit: [6, 8],
  trialMatch: [8, 12],
  scoutingMission: [10, 14],

  // Investigation (first-team)
  contractNegotiation: [4, 8],
  networkMeeting: [3, 5],
  agentShowcase: [3, 5],
  freeAgentOutreach: [4, 6],
  loanMonitoring: [3, 5],

  // Analysis
  databaseQuery: [3, 5],
  watchVideo: [6, 8],
  deepVideoAnalysis: [8, 10],
  algorithmCalibration: [3, 4],
  marketInefficiency: [4, 6],
  oppositionAnalysis: [4, 6],
  loanRecommendation: [3, 4],

  // Quick Interaction
  statsBriefing: [2, 3],
  dataConference: [2, 3],
  assignTerritory: [2, 3],
  analyticsTeamMeeting: [2, 3],
} satisfies Partial<Record<ActivityType, [number, number]>>;

// =============================================================================
// INTERACTIVE ACTIVITY SET
// =============================================================================

/**
 * The set of all ActivityType values that have interactive observation sessions.
 * Use this to gate the interactive session launcher in the UI layer.
 */
export const INTERACTIVE_ACTIVITIES = new Set<ActivityType>(
  Object.keys(ACTIVITY_MODE_MAP) as ActivityType[],
);

// =============================================================================
// MODE-AWARE LABELS
// =============================================================================

/** Full heading for the flagged-items section in reflection screens. */
export const MODE_FLAGGED_LABEL: Record<ObservationMode, string> = {
  fullObservation: "Moments You Flagged",
  investigation: "Key Intelligence Gathered",
  analysis: "Data Points Flagged",
  quickInteraction: "Decisions Made",
};

/** Short label for compact UI (e.g. stat cards). */
export const MODE_FLAGGED_SHORT_LABEL: Record<ObservationMode, string> = {
  fullObservation: "Moments Flagged",
  investigation: "Intel Gathered",
  analysis: "Points Flagged",
  quickInteraction: "Decisions Made",
};

/** Singular/plural noun for flagged items, used in narrative text. */
export const MODE_FLAGGED_NOUN: Record<ObservationMode, { singular: string; plural: string }> = {
  fullObservation: { singular: "moment", plural: "moments" },
  investigation: { singular: "piece of intelligence", plural: "pieces of intelligence" },
  analysis: { singular: "data anomaly", plural: "data anomalies" },
  quickInteraction: { singular: "key decision", plural: "key decisions" },
};
