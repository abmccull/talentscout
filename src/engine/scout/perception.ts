/**
 * Perception Model — three-layer scouting accuracy system.
 *
 * Layer 1 — Visibility:   Which attributes CAN be observed from a given phase/context.
 * Layer 2 — Accuracy:     How close the perceived value is to the true value.
 * Layer 3 — Confidence:   The uncertainty range the scout reports for each attribute.
 */

import { type RNG } from "@/engine/rng";
import {
  type Player,
  type Scout,
  type ScoutSkill,
  type PlayerAttribute,
  type MatchPhase,
  type MatchPhaseType,
  type Observation,
  type ObservationContext,
  type AttributeReading,
  type FlaggedMoment,
  type PersonalityTrait,
  type DifficultyLevel,
  ATTRIBUTE_DOMAINS,
  HIDDEN_ATTRIBUTES,
} from "@/engine/core/types";
import { hasOfficialFocusEvidence } from "@/engine/match/officialPassages";
import { generateAbilityReading } from "@/engine/scout/starRating";
import { buildObservedAttributeReadings, type ObservedCueEvidence } from "@/engine/scout/observedKnowledge";
import { checkPersonalityReveal } from "@/engine/players/personalityReveal";
import { progressivePersonalityReveal } from "@/engine/players/personalityEffects";
import type { ObservationSituationSnapshot } from "@/engine/observation/situations";
import { getObservationSituationAttributeModifier } from "@/engine/observation/situations";
import {
  deriveObservationContextResolution,
  getContextResolutionDomainModifier,
} from "@/engine/observation/contextResolution";

// ---------------------------------------------------------------------------
// Transaction-local evidence index
// ---------------------------------------------------------------------------

/**
 * Player-scoped observation evidence for a single simulation transaction.
 *
 * The index preserves the insertion order of the source observation record so
 * callers can replace repeated whole-world scans without changing evidence or
 * deterministic RNG consumption in the perception pipeline.
 */
export interface ObservationEvidenceIndex {
  readonly byPlayerId: Map<string, Observation[]>;
  readonly byObservationId: Map<string, Observation>;
  readonly observedPlayerIds: Set<string>;
}

export function createObservationEvidenceIndex(
  observations: Iterable<Observation>,
): ObservationEvidenceIndex {
  const index: ObservationEvidenceIndex = {
    byPlayerId: new Map<string, Observation[]>(),
    byObservationId: new Map<string, Observation>(),
    observedPlayerIds: new Set<string>(),
  };

  for (const observation of observations) {
    upsertObservationEvidence(index, observation);
  }
  return index;
}

export function createObservationEvidenceIndexFromRecord(
  observations: Record<string, Observation>,
): ObservationEvidenceIndex {
  const index: ObservationEvidenceIndex = {
    byPlayerId: new Map<string, Observation[]>(),
    byObservationId: new Map<string, Observation>(),
    observedPlayerIds: new Set<string>(),
  };

  for (const observationId in observations) {
    if (Object.prototype.hasOwnProperty.call(observations, observationId)) {
      const observation = observations[observationId];
      if (observation) {
        upsertObservationEvidence(index, observation);
      }
    }
  }

  return index;
}

/** Return ordered evidence for one player without allocating a filtered copy. */
export function getPlayerObservationEvidence(
  index: ObservationEvidenceIndex,
  playerId: string,
): Observation[] {
  return index.byPlayerId.get(playerId) ?? [];
}

/**
 * Keep an evidence index synchronized with the observation record being built
 * during a weekly transaction. Replacing an existing observation preserves its
 * player-local position, matching assignment to an existing object key.
 */
export function upsertObservationEvidence(
  index: ObservationEvidenceIndex,
  observation: Observation,
): void {
  const existing = index.byObservationId.get(observation.id);
  if (existing) {
    const existingPlayerEvidence = index.byPlayerId.get(existing.playerId);
    const existingIndex = existingPlayerEvidence?.findIndex(
      (candidate) => candidate.id === observation.id,
    ) ?? -1;

    if (
      existingPlayerEvidence
      && existing.playerId === observation.playerId
      && existingIndex >= 0
    ) {
      existingPlayerEvidence[existingIndex] = observation;
      index.byObservationId.set(observation.id, observation);
      return;
    }

    if (existingPlayerEvidence && existingIndex >= 0) {
      existingPlayerEvidence.splice(existingIndex, 1);
      if (existingPlayerEvidence.length === 0) {
        index.byPlayerId.delete(existing.playerId);
        index.observedPlayerIds.delete(existing.playerId);
      }
    }
  }

  const playerEvidence = index.byPlayerId.get(observation.playerId) ?? [];
  playerEvidence.push(observation);
  index.byPlayerId.set(observation.playerId, playerEvidence);
  index.byObservationId.set(observation.id, observation);
  index.observedPlayerIds.add(observation.playerId);
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Map each attribute domain to the scout skill that governs its accuracy. */
const DOMAIN_SKILL_MAP: Record<string, ScoutSkill> = {
  technical: "technicalEye",
  physical: "physicalAssessment",
  mental: "psychologicalRead",
  tactical: "tacticalUnderstanding",
  hidden: "psychologicalRead",
};

/** Attributes naturally visible per match phase type. */
const PHASE_VISIBLE_ATTRIBUTES: Record<MatchPhaseType, PlayerAttribute[]> = {
  buildUp: ["passing", "firstTouch", "dribbling", "composure", "positioning", "decisionMaking", "vision", "teamwork", "balance"],
  transition: ["pace", "stamina", "agility", "decisionMaking", "passing", "offTheBall", "anticipation", "balance"],
  setpiece: ["heading", "strength", "crossing", "composure", "positioning", "defensiveAwareness", "jumping", "marking"],
  pressingSequence: ["stamina", "workRate", "pressing", "defensiveAwareness", "agility", "decisionMaking", "tackling", "anticipation", "teamwork"],
  counterAttack: ["pace", "agility", "dribbling", "shooting", "composure", "offTheBall", "finishing", "anticipation"],
  possession: ["passing", "firstTouch", "positioning", "decisionMaking", "offTheBall", "composure", "vision", "teamwork"],
};

/** Noise multiplier per observation context. Lower = more accurate. */
const CONTEXT_NOISE: Record<ObservationContext, number> = {
  liveMatch: 1.0,
  videoAnalysis: 1.5,
  trainingGround: 0.7,
  youthTournament: 1.1,
  academyVisit: 0.8,
  schoolMatch: 1.2,
  grassrootsTournament: 1.3,
  streetFootball: 1.4,
  academyTrialDay: 0.9,
  youthFestival: 1.2,
  followUpSession: 0.85,
  parentCoachMeeting: 2.0,
  // First-team exclusive
  reserveMatch: 0.9,         // controlled environment, good accuracy
  oppositionAnalysis: 1.1,   // studying from distance, slightly noisy
  agentShowcase: 1.2,        // players performing under agent pressure
  trialMatch: 0.75,          // best first-team context — close controlled observation
  // Data-exclusive
  databaseQuery: 1.8,        // pure stats, no live observation
  statsBriefing: 1.6,        // summary data, limited direct reads
  deepVideoAnalysis: 1.1,    // enhanced video with statistical overlay
};

/** Bonus visibility: attributes only detectable by skilled scouts. */
const BONUS_VISIBILITY: { attribute: PlayerAttribute; skill: ScoutSkill; minLevel: number }[] = [
  { attribute: "firstTouch", skill: "technicalEye", minLevel: 12 },
  { attribute: "offTheBall", skill: "tacticalUnderstanding", minLevel: 10 },
  { attribute: "composure", skill: "psychologicalRead", minLevel: 11 },
  { attribute: "leadership", skill: "psychologicalRead", minLevel: 13 },
  { attribute: "pressing", skill: "tacticalUnderstanding", minLevel: 11 },
  { attribute: "decisionMaking", skill: "psychologicalRead", minLevel: 10 },
  // New attributes — require decent scout skill to spot
  { attribute: "vision", skill: "tacticalUnderstanding", minLevel: 12 },
  { attribute: "anticipation", skill: "psychologicalRead", minLevel: 11 },
  { attribute: "marking", skill: "tacticalUnderstanding", minLevel: 10 },
  { attribute: "teamwork", skill: "tacticalUnderstanding", minLevel: 9 },
  { attribute: "finishing", skill: "technicalEye", minLevel: 10 },
  { attribute: "tackling", skill: "technicalEye", minLevel: 9 },
  { attribute: "jumping", skill: "physicalAssessment", minLevel: 8 },
  { attribute: "balance", skill: "physicalAssessment", minLevel: 10 },
];

const HIDDEN_SET = new Set<string>(HIDDEN_ATTRIBUTES);

// ---------------------------------------------------------------------------
// Layer 1 — Visibility
// ---------------------------------------------------------------------------

export function getVisibleAttributes(
  phase: MatchPhase,
  context: ObservationContext,
  scoutSkills: Record<ScoutSkill, number>,
  focusedPlayerId?: string,
): PlayerAttribute[] {
  if (phase.endMinute !== undefined && focusedPlayerId) {
    // Only the subject's identifiable actions support a technical reading in a recorded passage.
    const personal = phase.events.filter(e => e.playerId === focusedPlayerId);
    return [...new Set(personal.flatMap(e => e.attributesRevealed))].filter(attr => !HIDDEN_SET.has(attr));
  }
  const visible = new Set<PlayerAttribute>(PHASE_VISIBLE_ATTRIBUTES[phase.type]);

  // Add attributes revealed by individual events
  for (const event of phase.events) {
    for (const attr of event.attributesRevealed) {
      visible.add(attr);
    }
  }

  // Scout skill bonus visibility
  for (const { attribute, skill, minLevel } of BONUS_VISIBILITY) {
    if (!visible.has(attribute) && scoutSkills[skill] >= minLevel) {
      visible.add(attribute);
    }
  }

  // Remove hidden attributes — never observable from matches
  for (const attr of HIDDEN_SET) {
    visible.delete(attr as PlayerAttribute);
  }

  return Array.from(visible);
}

// ---------------------------------------------------------------------------
// Layer 2 — Accuracy
// ---------------------------------------------------------------------------

export function perceiveAttribute(
  rng: RNG,
  trueValue: number,
  scoutSkill: number,
  observationCount: number,
  contextDiversity: number,
  playerForm: number,
  context: ObservationContext,
  /** Scout fatigue (0–100). Values above 50 widen the error range. */
  scoutFatigue = 0,
  /** Breakthrough bonus from diverse contexts / focused lenses. Applied on top of the plateau. */
  breakthroughBonus = 0,
  /** Visible session conditions such as weather, stakes, and competition level. */
  situationNoiseMultiplier = 1,
  /** Small explainable confidence adjustment from those conditions. */
  situationConfidenceDelta = 0,
  playerJudgment = scoutSkill,
  regionalAccuracy = 1,
): { perceivedValue: number; confidence: number } {
  const skill = Math.max(1, Math.min(20, scoutSkill));
  const obsCount = Math.max(1, observationCount);

  // Base stddev: skill 5 → 5.0, skill 15 → 1.7, skill 20 → 0.4
  const baseStddev = Math.max(0.4, (20 - skill) / 3);
  const observationReduction = Math.sqrt(obsCount);
  const diversityFactor = 1 - Math.min(0.3, contextDiversity * 0.3);
  const methodMultiplier = CONTEXT_NOISE[context];

  // Fatigue widens error: above 50 fatigue adds up to 100% extra stddev
  const fatigueError = Math.max(0, (scoutFatigue - 50) / 100);

  const boundedSituationNoise = Math.max(0.65, Math.min(1.75, situationNoiseMultiplier));
  const stddev = (baseStddev / observationReduction)
    * diversityFactor
    * methodMultiplier
    * (1 + fatigueError)
    * boundedSituationNoise / regionalAccuracy;

  // Form shifts perception
  const formBias = playerForm * 1.5 * (1 - Math.min(0.7, Math.max(0, playerJudgment / 25))) / observationReduction;
  const rawPerceived = rng.gaussian(trueValue + formBias, stddev);
  const perceivedValue = Math.min(20, Math.max(1, Math.round(rawPerceived)));

  // ── Confidence 0–1 (with revelation plateau at 0.65) ──────────────
  //
  // The base confidence uses a logarithmic curve that plateaus at 0.65:
  //   baseConfidence = min(0.65, 0.30 + 0.15 * ln(obsCount + 1))
  //
  // Skill still matters: it scales the observation-based component.
  // A skill-20 scout reaches the plateau faster than a skill-5 scout.
  //
  // To break through the 0.65 plateau, scouts need diverse observation
  // contexts and/or focused lens usage (applied via breakthroughBonus).

  const skillFactor = 0.5 + (skill / 20) * 0.5; // 0.5 at skill 1, 1.0 at skill 20
  const logComponent = 0.15 * Math.log(obsCount + 1);
  const baseConfidence = Math.min(0.65, 0.30 + logComponent * skillFactor);

  // Context bonus (small, within the plateau)
  const contextBonus =
    context === "trainingGround" ? 0.02 : context === "videoAnalysis" ? -0.02 : 0;

  // Breakthrough bonus pushes beyond the 0.65 plateau
  const rawConfidence = baseConfidence
    + contextBonus
    + breakthroughBonus
    + Math.max(-0.08, Math.min(0.08, situationConfidenceDelta));

  const confidence = Math.min(1, Math.max(0, rawConfidence));

  return { perceivedValue, confidence };
}

// ---------------------------------------------------------------------------
// Scouting Revelation Plateau — Breakthrough Bonus Calculation
// ---------------------------------------------------------------------------

/**
 * Compute the breakthrough bonus that allows a scout to push past the 65%
 * confidence plateau for a specific player.
 *
 * Breakthroughs are earned by:
 *  1. Observing the player in 3+ different contexts (match, training, video, etc.)
 *     -> +0.10 at 3 unique contexts, +0.05 more at 4+
 *  2. Using a focused lens on this player in 2+ separate observations
 *     -> +0.08
 *
 * Returns { bonus, isBreakthrough } where isBreakthrough is true if this
 * observation would push the player past the plateau for the first time.
 */
export function computeScoutingBreakthroughBonus(
  existingObservations: Observation[],
  playerId: string,
  currentContext: ObservationContext,
  currentFocusLens?: string,
  playerObservations?: readonly Observation[],
): { bonus: number; isBreakthrough: boolean; previousMaxConfidence: number } {
  const playerObs = playerObservations ?? getPlayerObservations(existingObservations, playerId);
  const history = summarizePlayerObservationHistory(playerObs);

  // ── Context diversity ──────────────────────────────────────────────
  // Count unique context types across all existing observations + the current one
  const contextSet = new Set<ObservationContext>(playerObs.map((o) => o.context));
  contextSet.add(currentContext);
  const uniqueContexts = contextSet.size;

  let bonus = 0;
  if (uniqueContexts >= 3) {
    bonus += 0.10; // Breaks through 65% to 75%
  }
  if (uniqueContexts >= 4) {
    bonus += 0.05; // Up to 80%
  }

  // ── Focused lens breakthrough ──────────────────────────────────────
  // Count how many existing observations used a focused (non-general) lens
  let focusedLensCount = history.focusedLensCount;
  if (currentFocusLens && currentFocusLens !== "general") {
    focusedLensCount += 1;
  }
  if (focusedLensCount >= 2) {
    bonus += 0.08; // Focused observation breaks plateau further
  }

  // ── Determine if this is a breakthrough moment ─────────────────────
  // Check the previous max confidence across all readings for this player
  const previousMaxConfidence = history.previousMaxConfidence;

  // A breakthrough occurs when:
  // 1. The player's previous max confidence was below the plateau (0.65)
  // 2. The bonus would push them past it
  const isBreakthrough = previousMaxConfidence < 0.65 && bonus > 0;

  return { bonus, isBreakthrough, previousMaxConfidence };
}

// ---------------------------------------------------------------------------
// Layer 3 — Confidence Range
// ---------------------------------------------------------------------------

export function calculateConfidenceRange(
  perceivedValue: number,
  confidence: number,
  scoutSkill: number,
  observationCount = 1,
): [number, number] {
  const skill = Math.max(1, Math.min(20, scoutSkill));
  const rawWidth = (20 - skill) / (1 + Math.max(1, observationCount) * 0.3);
  const confidenceNarrow = 1 - confidence * 0.4;
  const finalWidth = Math.max(2, rawWidth * confidenceNarrow);

  const half = finalWidth / 2;
  const low = Math.max(1, Math.round(perceivedValue - half));
  const high = Math.min(20, Math.round(perceivedValue + half));

  if (high <= low) return [low, Math.min(20, low + 1)];
  return [low, high];
}

// ---------------------------------------------------------------------------
// Context-specific attribute visibility (for non-match observations)
// ---------------------------------------------------------------------------

/** Attributes naturally observable per non-match context. */
const CONTEXT_VISIBLE_ATTRIBUTES: Record<ObservationContext, PlayerAttribute[]> = {
  trainingGround: ["firstTouch", "passing", "dribbling", "shooting", "pace", "strength", "stamina", "agility", "composure", "workRate", "tackling", "finishing", "balance", "teamwork"],
  videoAnalysis: ["passing", "shooting", "crossing", "positioning", "decisionMaking", "offTheBall", "pressing", "defensiveAwareness", "vision", "marking", "anticipation"],
  youthTournament: ["pace", "dribbling", "shooting", "agility", "composure", "heading", "strength", "balance", "jumping", "finishing"],
  academyVisit: ["firstTouch", "passing", "dribbling", "pace", "agility", "composure", "workRate", "balance", "teamwork"],
  liveMatch: [], // not used by light observation — full pipeline uses PHASE_VISIBLE_ATTRIBUTES
  schoolMatch: ["pace", "dribbling", "agility", "shooting", "composure", "balance", "finishing"],
  grassrootsTournament: ["pace", "dribbling", "shooting", "agility", "strength", "workRate", "tackling", "jumping", "balance"],
  streetFootball: ["dribbling", "firstTouch", "agility", "composure", "decisionMaking", "balance"],
  academyTrialDay: ["firstTouch", "passing", "dribbling", "pace", "agility", "composure", "workRate", "positioning", "tackling", "finishing", "teamwork"],
  youthFestival: ["pace", "dribbling", "shooting", "agility", "composure", "heading", "passing", "jumping", "balance"],
  followUpSession: ["firstTouch", "passing", "composure", "workRate", "agility", "decisionMaking", "vision", "anticipation", "pace", "dribbling", "shooting", "strength", "stamina", "finishing", "heading", "jumping", "balance", "tackling", "pressing", "positioning", "offTheBall", "teamwork", "crossing", "defensiveAwareness"],
  parentCoachMeeting: [],
  // First-team exclusive
  reserveMatch: ["firstTouch", "passing", "shooting", "pace", "strength", "composure", "positioning", "workRate", "offTheBall", "tackling", "finishing", "anticipation", "teamwork", "marking"],
  oppositionAnalysis: ["positioning", "decisionMaking", "pressing", "defensiveAwareness", "offTheBall", "marking", "anticipation", "vision"],
  agentShowcase: ["dribbling", "shooting", "pace", "agility", "composure", "firstTouch", "finishing", "balance"],
  trialMatch: ["firstTouch", "passing", "dribbling", "shooting", "pace", "strength", "stamina", "composure", "positioning", "workRate", "offTheBall", "pressing", "tackling", "finishing", "jumping", "balance", "anticipation", "vision", "marking", "teamwork"],
  // Data-exclusive
  databaseQuery: ["shooting", "passing", "crossing", "finishing"],
  statsBriefing: ["shooting", "passing"],
  deepVideoAnalysis: ["passing", "shooting", "crossing", "positioning", "decisionMaking", "offTheBall", "pressing", "defensiveAwareness", "composure", "vision", "marking", "anticipation", "teamwork"],
};

// ---------------------------------------------------------------------------
// Light Observation Pipeline (non-match contexts)
// ---------------------------------------------------------------------------

export interface LightObservationEvidenceOptions {
  /** Several chargeable working days or camera angles may describe one fixture. */
  watchSourceId?: string;
  /** Actual noticed cues; interactive sessions never supplement them with truth reads. */
  observedCues?: readonly ObservedCueEvidence[];
  /** Attributes made visible by concrete moments in an interactive session. */
  evidenceAttributes?: PlayerAttribute[];
  /** Dominant direct-focus lens used by the scout. */
  focusLens?: Observation["focusLens"];
  /** Small confidence lift earned through sustained direct focus. */
  confidenceBonus?: number;
  /** Additional readings for attributes backed by repeated focused moments. */
  evidencePasses?: number;
  /** Player-tagged moments the scout deliberately preserved. */
  flaggedMoments?: FlaggedMoment[];
  sourceSessionId?: string;
  activityInstanceId?: string;
  /** Persisted, player-visible situation that modifies evidence quality. */
  situation?: ObservationSituationSnapshot;
  /** Changes evidence clarity only; canonical player truth is never altered. */
  difficulty?: DifficultyLevel;
  /** Venue familiarity multiplier for observation accuracy (one is neutral). */
  regionalAccuracy?: number;
}

interface PlayerObservationHistorySummary {
  observationCount: number;
  uniqueContextCount: number;
  focusedLensCount: number;
  previousMaxConfidence: number;
  priorAttributeCounts: Map<PlayerAttribute, number>;
}

function getPlayerObservations(
  observations: readonly Observation[],
  playerId: string,
): Observation[] {
  return observations.filter((observation) => observation.playerId === playerId);
}

/**
 * Count distinct prior observation records that contain a reading for each
 * attribute. AttributeReading.observationCount is cumulative display state,
 * so summing it would compound history (1, 2, 4, 8...) instead of counting
 * the underlying evidence records (1, 2, 3, 4...).
 */
function summarizePlayerObservationHistory(
  observations: readonly Observation[],
): PlayerObservationHistorySummary {
  const counts = new Map<PlayerAttribute, number>();
  const contexts = new Set<ObservationContext>();
  const seenObservationIds = new Set<string>();
  let focusedLensCount = 0;
  let previousMaxConfidence = 0;

  for (const observation of observations) {
    contexts.add(observation.context);
    if (observation.focusLens != null) {
      focusedLensCount += 1;
    }

    for (const reading of observation.attributeReadings) {
      if (reading.confidence > previousMaxConfidence) {
        previousMaxConfidence = reading.confidence;
      }
    }

    if (!seenObservationIds.has(observation.id)) {
      seenObservationIds.add(observation.id);
      const attributesInObservation = new Set(
        observation.attributeReadings.map((reading) => reading.attribute),
      );
      for (const attribute of attributesInObservation) {
        counts.set(attribute, (counts.get(attribute) ?? 0) + 1);
      }
    }
  }

  return {
    observationCount: observations.length,
    uniqueContextCount: contexts.size,
    focusedLensCount,
    previousMaxConfidence,
    priorAttributeCounts: counts,
  };
}

/**
 * Generate an observation without match phases.
 * Used by calendar activities: academy visits, youth tournaments,
 * training visits, and video analysis.
 */
export function observePlayerLight(
  rng: RNG,
  player: Player,
  scout: Scout,
  context: ObservationContext,
  existingObservations: Observation[],
  /** Additional attributes to observe per session (from equipment bonuses). */
  extraAttributes?: number,
  evidenceOptions?: LightObservationEvidenceOptions,
): Observation {
  const playerObservations = getPlayerObservations(existingObservations, player.id);
  if (evidenceOptions?.observedCues !== undefined || evidenceOptions?.sourceSessionId !== undefined) {
    const priorWatches = playerObservations.filter((observation) => observation.scoutId === scout.id
      && (!evidenceOptions.sourceSessionId || observation.sourceSessionId !== evidenceOptions.sourceSessionId)
      && (!evidenceOptions.activityInstanceId || observation.activityInstanceId !== evidenceOptions.activityInstanceId));
    const attributeReadings = buildObservedAttributeReadings(
      rng, player.id, evidenceOptions.observedCues ?? [], priorWatches,
      { ...evidenceOptions, fatigue: scout.fatigue, extraAttributes },
    );
    const supportedTraits = (evidenceOptions.observedCues ?? []).flatMap(({ cue, moment }): PersonalityTrait[] => {
      if (cue.playerId !== player.id || moment.playerId !== player.id || cue.momentId !== moment.id
        || cue.clarity === "missed" || cue.clarity === "glimpse" || moment.momentType !== "characterReveal") return [];
      if (moment.quality >= 7) return ["professional", "determined", ...(moment.pressureContext ? ["pressurePlayer" as const] : [])];
      return moment.quality <= 4 ? ["temperamental", "inconsistent"] : [];
    });
    const revealedPersonalityTrait = supportedTraits.length
      ? checkPersonalityReveal(rng, scout, player, { activityType: context, lens: evidenceOptions.focusLens, supportedTraits }) ?? undefined
      : undefined;
    const suffix = rng.nextInt(100000, 999999).toString(16);
    return {
      id: `obs_${player.id.slice(0, 8)}_${suffix}`,
      playerId: player.id,
      scoutId: scout.id,
      sourceSessionId: evidenceOptions.sourceSessionId,
      ...(evidenceOptions.watchSourceId && { watchSourceId: evidenceOptions.watchSourceId }),
      activityInstanceId: evidenceOptions.activityInstanceId,
      week: 0,
      season: 0,
      context,
      situation: evidenceOptions.situation,
      attributeReadings,
      flaggedMoments: evidenceOptions.flaggedMoments ?? [],
      focusLens: evidenceOptions.focusLens,
      revealedPersonalityTrait,
      notes: attributeReadings.length > 0
        ? [`${attributeReadings.length} provisional attribute readings retained from noticed football actions. One session is not a repeatable pattern.`]
        : ["No usable first-hand cue was retained; this sighting does not establish player ability or personality."],
      abilityReading: attributeReadings.length > 0
        ? generateAbilityReading(rng, player, scout, existingObservations, context, priorWatches, attributeReadings, evidenceOptions)
        : undefined,
    };
  }
  const history = summarizePlayerObservationHistory(playerObservations);
  // Count distinct prior evidence records, never cumulative display values.
  const priorCounts = history.priorAttributeCounts;

  // Context diversity: count distinct context types seen for this player
  const contextDiversity = history.uniqueContextCount / 6;
  const contextResolution = deriveObservationContextResolution({
    player: {
      id: player.id,
      position: player.position,
      secondaryPositions: player.secondaryPositions,
      naturalRole: player.naturalRole,
    },
    context,
    existingObservations,
    playerObservations,
    situation: evidenceOptions?.situation,
  });

  // Build visible attribute set from context + scout skill bonuses
  const baseVisible = new Set<PlayerAttribute>(CONTEXT_VISIBLE_ATTRIBUTES[context]);

  for (const { attribute, skill, minLevel } of BONUS_VISIBILITY) {
    if (!baseVisible.has(attribute) && scout.skills[skill] >= minLevel) {
      baseVisible.add(attribute);
    }
  }

  // Remove hidden attributes
  for (const attr of HIDDEN_SET) {
    baseVisible.delete(attr as PlayerAttribute);
  }

  // Concrete live moments can expose attributes that are uncommon for the
  // venue. Hidden attributes still require indirect, multi-session inference.
  for (const attribute of evidenceOptions?.evidenceAttributes ?? []) {
    if (!HIDDEN_SET.has(attribute)) baseVisible.add(attribute);
  }

  const visibleArray = Array.from(baseVisible);

  // Select 4–7 attributes to observe (fewer than a full match), plus equipment bonus
  const baseCount = rng.nextInt(4, 7);
  const attrCount = Math.min(visibleArray.length, baseCount + (extraAttributes ?? 0));
  const selected: PlayerAttribute[] = [];

  // Prioritize unobserved attributes — split pool into unseen and seen
  const unseen = visibleArray.filter((a) => !priorCounts.has(a));
  const seen = visibleArray.filter((a) => priorCounts.has(a));

  // Pick from unseen first (shuffled), then seen (shuffled) to fill remaining slots
  const shuffled = [...unseen];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = rng.nextInt(0, i);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const shuffledSeen = [...seen];
  for (let i = shuffledSeen.length - 1; i > 0; i--) {
    const j = rng.nextInt(0, i);
    [shuffledSeen[i], shuffledSeen[j]] = [shuffledSeen[j], shuffledSeen[i]];
  }
  const evidenceSet = new Set(evidenceOptions?.evidenceAttributes ?? []);
  const lens = evidenceOptions?.focusLens;
  const priorityScore = (attribute: PlayerAttribute): number => {
    const domain = ATTRIBUTE_DOMAINS[attribute];
    let score = 0;
    if (evidenceSet.has(attribute)) score += 2;
    if (lens && ATTRIBUTE_DOMAINS[attribute] === lens) score += 1;
    score += contextResolution.priorityByDomain[domain] ?? 0;
    return score;
  };
  const prioritized = [...shuffled, ...shuffledSeen].sort(
    (a, b) => priorityScore(b) - priorityScore(a),
  );
  const resolvedAttrCount = Math.max(
    1,
    Math.min(
      prioritized.length,
      (contextResolution.attributeCap ?? Number.POSITIVE_INFINITY),
      attrCount + contextResolution.attributeBudgetDelta,
    ),
  );
  for (let i = 0; i < resolvedAttrCount && i < prioritized.length; i++) {
    selected.push(prioritized[i]);
  }

  // Generate readings
  const sessionReadings = new Map<PlayerAttribute, { values: number[]; confidences: number[] }>();
  for (const attr of selected) {
    const focusedEvidence = evidenceSet.has(attr) || (
      lens !== undefined && ATTRIBUTE_DOMAINS[attr] === lens
    );
    const passes = focusedEvidence
      ? Math.max(1, Math.min(3, evidenceOptions?.evidencePasses ?? 1))
      : 1;
    const domain = ATTRIBUTE_DOMAINS[attr];
    const situationModifier = getObservationSituationAttributeModifier(
      evidenceOptions?.situation,
      attr,
      evidenceOptions?.difficulty,
    );
    const resolutionModifier = getContextResolutionDomainModifier(
      contextResolution,
      attr,
      domain,
    );
    const combinedNoiseMultiplier = situationModifier.noiseMultiplier * resolutionModifier.noiseMultiplier;
    const combinedConfidenceDelta = situationModifier.confidenceDelta + resolutionModifier.confidenceDelta;
    const totalPasses = focusedEvidence
      ? Math.max(
          1,
          Math.min(
            3,
            passes + contextResolution.evidencePassBonus,
          ),
        )
      : 1;
    for (let pass = 0; pass < totalPasses; pass++) {
      addReading(
        rng,
        sessionReadings,
        attr,
        player.attributes[attr],
        scout,
        (priorCounts.get(attr) ?? 0) + pass,
        contextDiversity,
        player.form,
        context,
        1.0,
        0,
        evidenceOptions?.regionalAccuracy,
        combinedNoiseMultiplier,
        combinedConfidenceDelta,
      );
    }
  }

  // Convert to AttributeReading[]
  const attributeReadings: AttributeReading[] = [];
  for (const [attr, bucket] of sessionReadings) {
    const avgPerceived = Math.round(bucket.values.reduce((s, v) => s + v, 0) / bucket.values.length);
    const receivesFocusBonus = evidenceSet.has(attr) || (
      lens !== undefined && ATTRIBUTE_DOMAINS[attr] === lens
    );
    const avgConfidence = Math.min(
      1,
      bucket.confidences.reduce((s, c) => s + c, 0) / bucket.confidences.length
        + (receivesFocusBonus ? Math.max(0, evidenceOptions?.confidenceBonus ?? 0) : 0),
    );
    // Multiple focused moments can refine this session's estimate, but this is
    // still one observation record for longitudinal knowledge depth.
    const totalCount = (priorCounts.get(attr) ?? 0) + 1;
    const domain = ATTRIBUTE_DOMAINS[attr];
    const skillKey = DOMAIN_SKILL_MAP[domain] ?? "technicalEye";
    const skillLevel = scout.skills[skillKey as ScoutSkill];
    const [rangeLow, rangeHigh] = calculateConfidenceRange(
      avgPerceived, avgConfidence, skillLevel, totalCount,
    );
    attributeReadings.push({
      attribute: attr,
      perceivedValue: avgPerceived,
      confidence: avgConfidence,
      observationCount: totalCount,
      rangeLow,
      rangeHigh,
    });
  }

  const suffix = rng.nextInt(100000, 999999).toString(16);
  const CONTEXT_LABELS: Partial<Record<ObservationContext, string>> = {
    trainingGround: "training",
    videoAnalysis: "video analysis",
    youthTournament: "a youth tournament",
    academyVisit: "an academy visit",
    reserveMatch: "a reserve match",
    oppositionAnalysis: "opposition analysis",
    agentShowcase: "an agent showcase",
    trialMatch: "a trial match",
    databaseQuery: "a database query",
    statsBriefing: "a stats briefing",
    deepVideoAnalysis: "deep video analysis",
  };
  const contextLabel = CONTEXT_LABELS[context] ?? "observation";
  const notes = [`Observed ${player.firstName} ${player.lastName} during ${contextLabel} — ${attributeReadings.length} attributes assessed.`];

  if (evidenceOptions?.focusLens) {
    notes.push(`Direct ${evidenceOptions.focusLens} focus deepened the session evidence.`);
  }
  notes.push(...contextResolution.notes);
  const preservedMomentCount = evidenceOptions?.flaggedMoments?.length ?? 0;
  if (preservedMomentCount > 0) {
    notes.push(
      `${preservedMomentCount} moment${preservedMomentCount === 1 ? "" : "s"} preserved in the scout dossier.`,
    );
  }

  const abilityReading = generateAbilityReading(
    rng,
    player,
    scout,
    existingObservations,
    context,
    playerObservations,
    attributeReadings,
    evidenceOptions,
  );

  // Personality reveal check — uses scout skills as raw numbers (Record<ScoutSkill, number>)
  const revealedPersonalityTrait = checkPersonalityReveal(
    rng,
    {
      skills: scout.skills as unknown as Record<string, number>,
      primarySpecialization: scout.primarySpecialization,
    },
    player,
    { activityType: context },
  ) ?? undefined;

  if (revealedPersonalityTrait !== undefined) {
    notes.push(`Personality insight: "${revealedPersonalityTrait}" — noted in the scout's journal.`);
  }

  // Progressive personality profile reveal
  const playerObsCount = history.observationCount + 1;
  const psychoSkill = scout.skills.psychologicalRead;
  let updatedPersonalityProfile: import("@/engine/core/types").PersonalityProfile | undefined;
  if (player.personalityProfile) {
    const updated = progressivePersonalityReveal(rng, player.personalityProfile, playerObsCount, psychoSkill, revealedPersonalityTrait ? [revealedPersonalityTrait] : []);
    if (updated !== player.personalityProfile) {
      updatedPersonalityProfile = updated;
      if (!updated.hiddenUntilRevealed && player.personalityProfile.hiddenUntilRevealed) {
        notes.push(`Character profile emerging: this player appears to be a "${updated.archetype}" personality type.`);
      }
    }
  }

  return {
    id: `obs_${player.id.slice(0, 8)}_${suffix}`,
    playerId: player.id,
    scoutId: scout.id,
    sourceSessionId: evidenceOptions?.sourceSessionId,
    ...(evidenceOptions?.watchSourceId && { watchSourceId: evidenceOptions.watchSourceId }),
    activityInstanceId: evidenceOptions?.activityInstanceId,
    matchId: undefined,
    week: 0, // Set by caller
    season: 0, // Set by caller
    context,
    situation: evidenceOptions?.situation,
    attributeReadings,
    notes,
    flaggedMoments: evidenceOptions?.flaggedMoments ?? [],
    focusLens: evidenceOptions?.focusLens,
    abilityReading,
    revealedPersonalityTrait,
    updatedPersonalityProfile,
  };
}

// ---------------------------------------------------------------------------
// Full Observation Pipeline
// ---------------------------------------------------------------------------

export function observePlayer(
  rng: RNG,
  player: Player,
  scout: Scout,
  matchPhases: MatchPhase[],
  focusedPhases: number[],
  context: ObservationContext,
  existingObservations: Observation[],
  /** The focus lens used for this observation, if any. Pass undefined for general/unfocused. */
  focusLens?: string,
  regionalAccuracy = 1,
): Observation {
  // Count distinct prior evidence records, never cumulative display values.
  const playerObservations = getPlayerObservations(existingObservations, player.id);
  const history = summarizePlayerObservationHistory(playerObservations);
  const priorCounts = history.priorAttributeCounts;

  // Context diversity: normalized count of unique context types for this player (0–1)
  const uniqueContextTypes = new Set<ObservationContext>(playerObservations.map((o) => o.context));
  uniqueContextTypes.add(context);
  const contextDiversity = Math.min(1, uniqueContextTypes.size / 5); // 5 possible context types

  // Compute breakthrough bonus (breaks the 65% plateau)
  const { bonus: breakthroughBonus } = computeScoutingBreakthroughBonus(
    existingObservations,
    player.id,
    context,
    focusLens,
    playerObservations,
  );

  // Accumulate readings
  const sessionReadings = new Map<PlayerAttribute, { values: number[]; confidences: number[] }>();
  const flaggedMoments: FlaggedMoment[] = [];

  for (const phaseIdx of focusedPhases) {
    const phase = matchPhases[phaseIdx];
    if (!phase) continue;

    const playerInvolved = phase.involvedPlayerIds.includes(player.id);

    if (!hasOfficialFocusEvidence(phase, player.id)) continue;
    const visibleAttrs = getVisibleAttributes(phase, context, scout.skills, player.id);
    if (!playerInvolved || (phase.endMinute !== undefined && !visibleAttrs.length)) {
      // A nearby player can be watched off the ball even during another player’s action.
      for (const attr of ["positioning", "workRate", "offTheBall"] as PlayerAttribute[]) {
        if (HIDDEN_SET.has(attr)) continue;
        addReading(rng, sessionReadings, attr, player.attributes[attr], scout, priorCounts.get(attr) ?? 0, contextDiversity, player.form, context, 1.5, breakthroughBonus, regionalAccuracy);
      }
      continue;
    }

    for (const attr of visibleAttrs) {
      addReading(rng, sessionReadings, attr, player.attributes[attr], scout, priorCounts.get(attr) ?? 0, contextDiversity, player.form, context, 1.0, breakthroughBonus, regionalAccuracy);
    }

    // Flag notable events
    for (const event of phase.events) {
      if (event.playerId !== player.id) continue;
      if (event.quality >= 8) {
        flaggedMoments.push({ phase: phaseIdx, description: event.description, attribute: event.attributesRevealed[0] ?? "composure", positive: true });
      } else if (event.quality <= 2) {
        flaggedMoments.push({ phase: phaseIdx, description: event.description, attribute: event.attributesRevealed[0] ?? "composure", positive: false });
      }
    }
  }

  // Convert to final AttributeReading[]
  const attributeReadings: AttributeReading[] = [];
  for (const [attr, bucket] of sessionReadings) {
    const avgPerceived = Math.round(bucket.values.reduce((s, v) => s + v, 0) / bucket.values.length);
    const avgConfidence = bucket.confidences.reduce((s, c) => s + c, 0) / bucket.confidences.length;
    // A match may expose the same attribute in several phases, but it remains
    // one longitudinal observation record.
    const totalCount = (priorCounts.get(attr) ?? 0) + 1;
    const domain = ATTRIBUTE_DOMAINS[attr];
    const skillKey = DOMAIN_SKILL_MAP[domain] ?? "technicalEye";
    const skillLevel = scout.skills[skillKey as ScoutSkill];
    const [rangeLow, rangeHigh] = calculateConfidenceRange(
      avgPerceived, avgConfidence, skillLevel, totalCount,
    );

    attributeReadings.push({
      attribute: attr,
      perceivedValue: avgPerceived,
      confidence: avgConfidence,
      observationCount: totalCount,
      rangeLow,
      rangeHigh,
    });
  }

  const suffix = rng.nextInt(100000, 999999).toString(16);
  const notes = [`Observed ${player.firstName} ${player.lastName} — ${attributeReadings.length} attributes assessed.`];
  if (flaggedMoments.length > 0) {
    const pos = flaggedMoments.filter((m) => m.positive).length;
    const neg = flaggedMoments.filter((m) => !m.positive).length;
    if (pos > 0) notes.push(`${pos} standout moment${pos > 1 ? "s" : ""}.`);
    if (neg > 0) notes.push(`${neg} concern${neg > 1 ? "s" : ""}.`);
  }

  const abilityReading = generateAbilityReading(
    rng,
    player,
    scout,
    existingObservations,
    context,
    playerObservations,
    attributeReadings,
  );

  // Personality reveal check — match contexts expose character under pressure
  const revealedPersonalityTrait = checkPersonalityReveal(
    rng,
    {
      skills: scout.skills as unknown as Record<string, number>,
      primarySpecialization: scout.primarySpecialization,
    },
    player,
    { activityType: context },
  ) ?? undefined;

  if (revealedPersonalityTrait !== undefined) {
    notes.push(`Personality insight: "${revealedPersonalityTrait}" — noted in the scout's journal.`);
  }

  // Progressive personality profile reveal
  const matchObsCount = history.observationCount + 1;
  const matchPsychoSkill = scout.skills.psychologicalRead;
  let updatedPersonalityProfile: import("@/engine/core/types").PersonalityProfile | undefined;
  if (player.personalityProfile) {
    const updated = progressivePersonalityReveal(rng, player.personalityProfile, matchObsCount, matchPsychoSkill, revealedPersonalityTrait ? [revealedPersonalityTrait] : []);
    if (updated !== player.personalityProfile) {
      updatedPersonalityProfile = updated;
      if (!updated.hiddenUntilRevealed && player.personalityProfile.hiddenUntilRevealed) {
        notes.push(`Character profile emerging: this player appears to be a "${updated.archetype}" personality type.`);
      }
    }
  }

  // Determine the stored focus lens (only non-general lenses are stored)
  const storedLens = focusLens && focusLens !== "general"
    ? focusLens as Observation["focusLens"]
    : undefined;

  return {
    id: `obs_${player.id.slice(0, 8)}_${suffix}`,
    playerId: player.id,
    scoutId: scout.id,
    matchId: undefined,
    week: 0, // Set by caller
    season: 0, // Set by caller
    context,
    attributeReadings,
    notes,
    flaggedMoments,
    abilityReading,
    revealedPersonalityTrait,
    updatedPersonalityProfile,
    focusLens: storedLens,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function addReading(
  rng: RNG,
  readings: Map<PlayerAttribute, { values: number[]; confidences: number[] }>,
  attr: PlayerAttribute,
  trueValue: number,
  scout: Scout,
  priorCount: number,
  contextDiversity: number,
  playerForm: number,
  context: ObservationContext,
  extraNoise: number,
  breakthroughBonus = 0,
  regionalAccuracy = 1,
  situationNoiseMultiplier = 1,
  situationConfidenceDelta = 0,
): void {
  const domain = ATTRIBUTE_DOMAINS[attr];
  const skillKey = DOMAIN_SKILL_MAP[domain] ?? "technicalEye";
  const skillLevel = scout.skills[skillKey as ScoutSkill];
  const effectiveSkill = extraNoise > 1 ? Math.max(1, skillLevel - Math.round((extraNoise - 1) * 5)) : skillLevel;

  const { perceivedValue, confidence } = perceiveAttribute(
    rng,
    trueValue,
    effectiveSkill,
    priorCount + 1,
    contextDiversity,
    playerForm,
    context,
    scout.fatigue,
    breakthroughBonus,
    situationNoiseMultiplier,
    situationConfidenceDelta,
    scout.skills.playerJudgment,
    regionalAccuracy,
  );

  const bucket = readings.get(attr) ?? { values: [], confidences: [] };
  bucket.values.push(perceivedValue);
  bucket.confidences.push(confidence);
  readings.set(attr, bucket);
}
