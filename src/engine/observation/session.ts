/**
 * Observation Session State Machine
 *
 * Manages the lifecycle of an interactive observation session:
 * SETUP → ACTIVE → REFLECTION → COMPLETE
 *
 * Pure functions — no side effects, no mutations. The gameStore
 * calls these and applies results to state.
 */

import type { RNG } from "@/engine/rng";
import type {
  ObservationSession,
  ObservationMode,
  SessionConfig,
  SessionPhase,
  SessionPlayer,
  SessionResult,
  SessionFlaggedMoment,
  FocusAllocation,
  Hypothesis,
  HypothesisEvidence,
  HypothesisState,
  LensType,
} from "@/engine/observation/types";
import type {
  AttributeDomain,
  EvidenceClassificationId,
  ObservationHalftimeApproach,
  ScoutCueReading,
  ScoutingQuestionId,
} from "@/engine/core/types";
import { ACTIVITY_MODE_MAP, VENUE_PHASE_RANGES } from "@/engine/observation/types";
import { getStrategicChoiceResolutions } from "@/engine/observation/quickInteraction";
import { createObservationSituation, createReturnGameSituation } from "@/engine/observation/situations";
import { getSupportedCueClassifications } from "@/engine/scout/cueSemantics";
import {
  buildContextualScoutingQuestions,
  resolveObservationSignalAssessment,
} from "@/engine/observation/questions";

// =============================================================================
// CONSTANTS
// =============================================================================

/**
 * Focus tokens available per half for each session mode.
 * Full Observation gets the most because it spans an entire match.
 * Quick Interaction gets none — no focus token mechanic applies.
 */
const TOKENS_PER_HALF: Record<ObservationMode, number> = {
  fullObservation: 3,
  investigation: 0,
  analysis: 1,
  quickInteraction: 0,
};

/**
 * Normalizes IP-per-phase across modes so that shorter sessions (fewer phases)
 * don't unfairly inflate quality tiers. quickInteraction (2-3 phases) needs 2x
 * raw IP/phase to match fullObservation (6-14 phases) at the same tier.
 */
const QUALITY_NORMALIZATION: Record<ObservationMode, number> = {
  fullObservation: 1.0,
  investigation: 0.8,
  analysis: 0.9,
  quickInteraction: 0.5,
};

/** Insight points awarded for specific scout actions during a session. */
export const IP_PER_FLAGGED_MOMENT = 5;
const IP_PER_HYPOTHESIS_RESOLVED = 10;

const DEFAULT_QUESTION_BY_SPECIALIZATION: Record<
  SessionConfig["specialization"],
  ScoutingQuestionId
> = {
  youth: "projection",
  firstTeam: "decisions",
  regional: "pressure",
  data: "repeatability",
};

export function getDefaultScoutingQuestion(
  specialization: SessionConfig["specialization"],
): ScoutingQuestionId {
  return DEFAULT_QUESTION_BY_SPECIALIZATION[specialization];
}

// =============================================================================
// HELPERS
// =============================================================================

/**
 * Generates a session-scoped unique id from the seed and a counter string.
 * Keeps IDs deterministic for a given seed so sessions are reproducible.
 */
function makeId(seed: string, suffix: string): string {
  // Simple deterministic ID: hash the seed and suffix into a hex-like string.
  // Not a real UUID — but unique within a session for all practical purposes.
  let h = 0x9e3779b9;
  const str = `${seed}:${suffix}`;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 0x517cc1b727220a95 & 0xffffffff);
    h ^= h >>> 16;
  }
  const hex = (h >>> 0).toString(16).padStart(8, "0");
  return `${hex}-${suffix.replace(/[^a-z0-9]/gi, "").slice(0, 8)}`;
}

/**
 * Derives the phase count from the VENUE_PHASE_RANGES lookup.
 * Falls back to a default of 6 phases if the activity type is not mapped.
 */
function resolvePhaseCount(activityType: string, rng: RNG): number {
  const range = VENUE_PHASE_RANGES[activityType];
  if (!range) {
    return rng.nextInt(4, 8);
  }
  return rng.nextInt(range[0], range[1]);
}

/**
 * Builds an array of empty SessionPhase skeletons.
 * Phase content (moments, dialogueNodes, dataPoints, choices) is populated
 * later by mode-specific generators (fullObservation.ts, etc.).
 */
function buildEmptyPhases(
  phaseCount: number,
  mode: ObservationMode,
  seed: string,
): SessionPhase[] {
  const phases: SessionPhase[] = [];

  for (let i = 0; i < phaseCount; i++) {
    // Approximate match-minute for this phase (full observation maps to 90min).
    // For non-match modes this is treated as a sequential step counter.
    const minute =
      mode === "fullObservation"
        ? Math.round((i / (phaseCount - 1)) * 90)
        : i + 1;

    phases.push({
      index: i,
      minute,
      description: "",
      moments: [],
      dialogueNodes: undefined,
      dataPoints: undefined,
      choices: undefined,
      atmosphereEvent: undefined,
      isHalfTime: false,
    });
  }

  return phases;
}

/**
 * Marks the halftime phase in the phases array.
 * The halftime phase is the one closest to the 50% mark of the session.
 * Only applicable to fullObservation mode — other modes never have halftime.
 */
function markHalftimePhase(
  phases: SessionPhase[],
  mode: ObservationMode,
): SessionPhase[] {
  if (mode !== "fullObservation" || phases.length < 3) {
    return phases;
  }

  const halfIndex = Math.floor(phases.length / 2);
  return phases.map((phase, i) => ({
    ...phase,
    isHalfTime: i === halfIndex,
  }));
}

/**
 * Converts the player pool from SessionConfig into lightweight SessionPlayer
 * records, with the targeted player (if any) always included at the front.
 */
function buildSessionPlayers(config: SessionConfig): SessionPlayer[] {
  const players: SessionPlayer[] = config.playerPool.map((p) => ({
    playerId: p.playerId,
    name: p.name,
    position: p.position,
    naturalRole: p.naturalRole,
    isFocused: false,
    focusedPhases: [],
    currentLens: undefined,
    focusHistory: [],
  }));

  // Ensure targetPlayerId appears first in the list (for UI prominence).
  if (config.targetPlayerId) {
    const targetIdx = players.findIndex(
      (p) => p.playerId === config.targetPlayerId,
    );
    if (targetIdx > 0) {
      const [target] = players.splice(targetIdx, 1);
      players.unshift(target);
    }
  }

  return players;
}

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Creates a new ObservationSession from config.
 *
 * The returned session is in 'setup' state with skeleton phases ready for
 * content population by the mode-specific generator (e.g. fullObservation.ts).
 */
export function createSession(
  config: SessionConfig,
  rng: RNG,
): ObservationSession {
  const mode: ObservationMode =
    config.eyeTestFollowUp || config.fieldVisitReturn || config.commissionVisitId || config.staffReferralWatch || config.mandateVisit
      ? "fullObservation" : (ACTIVITY_MODE_MAP[config.activityType] ?? "fullObservation");

  // A return visit tests one question in two independent possessions within one calendar slot.
  const returnMatch = config.eyeTestFollowUp?.match ?? config.fieldVisitReturn?.match;
  const phaseCount = returnMatch ? 2 : resolvePhaseCount(config.activityType, rng);
  const emptyPhases = buildEmptyPhases(phaseCount, mode, config.seed).map((phase) => returnMatch
    ? { ...phase, minute: (returnMatch === "smallSided" ? [8,24] : [18,66])[phase.index] }
    : phase);
  const phases = markHalftimePhase(emptyPhases, mode).map((phase,index) => {
    const ground=config.observationGround;
    if (!ground || mode!=="fullObservation") return phase;
    const duration=ground.setting==="futsal"?40:ground.setting==="street"?28:ground.playersPerSide<=7?50:90;
    if(returnMatch || phaseCount<3) return {...phase,minute:Math.max(1,Math.round(phase.minute*duration/90))};
    const halfIndex=Math.floor(phaseCount/2);
    const elapsed=index<=halfIndex?index/halfIndex:1+(index-halfIndex)/(phaseCount-1-halfIndex);
    // The board and all captured film share this clock, including exactly 20:00 at futsal half-time.
    return {...phase,minute:Math.max(1,Math.round(elapsed*duration/2))};
  });

  const tokensPerHalf = TOKENS_PER_HALF[mode];
  const identitySuffix =
    config.activityInstanceId
      ? `instance-${config.activityInstanceId}`
      : `session-${config.week}-${config.season}`;
  const sessionId = makeId(config.seed, identitySuffix);
  const situationInput = {
    activityType: config.activityType,
    seed: config.seed,
    venueType: config.venueType,
    countryId: config.countryId,
    culturalInsights: config.culturalInsights,
    calendarEffects: config.culturalCalendarEffects,
    travelPosture: config.travelPosture,
  };
  const situation = returnMatch
    ? createReturnGameSituation(situationInput, returnMatch)
    : createObservationSituation(situationInput);
  const players = buildSessionPlayers(config);
  const targetPlayer = players.find((player) => player.playerId === config.targetPlayerId)
    ?? players[0];
  const questionOptions = targetPlayer
    ? buildContextualScoutingQuestions({
        player: targetPlayer,
        activityType: config.activityType,
        situation,
        opponent: config.opponentContext,
        observer: config.observerContext,
      })
    : [];

  return {
    id: sessionId,
    activityInstanceId: config.activityInstanceId,
    ...(config.observationGround ? { observationGround: config.observationGround } : {}),
    ...(config.eyeTestFollowUp ? { eyeTestFollowUp: config.eyeTestFollowUp } : {}),
    ...(config.fieldVisitReturn ? { fieldVisitReturn: config.fieldVisitReturn } : {}),
    ...(config.commissionVisitId ? { commissionVisitId: config.commissionVisitId } : {}),
    ...(config.staffReferralWatch && { staffReferralWatch: true }),
    ...(config.mandateVisit && { mandateVisit: config.mandateVisit }),
    targetPlayerId: config.targetPlayerId,
    mode,
    activityType: config.activityType,
    specialization: config.specialization,
    state: "setup",
    phases,
    currentPhaseIndex: 0,
    focusTokens: {
      available: tokensPerHalf,
      total: tokensPerHalf,
      allocations: [],
    },
    flaggedMoments: [],
    hypotheses: (config.initialHypotheses ?? []).map((hypothesis) => ({
      ...hypothesis,
      evidence: [...hypothesis.evidence],
    })),
    insightPointsEarned: 0,
    reflectionNotes: [],
    scoutingQuestionId:
      config.scoutingQuestionId
      ?? questionOptions[0]?.id
      ?? getDefaultScoutingQuestion(config.specialization),
    questionOptions,
    cueReadings: [],
    evidenceDecisions: {},
    observerContext: config.observerContext
      ? {
          ...config.observerContext,
          skillByQuestion: { ...(config.observerContext.skillByQuestion ?? {}) },
          priorQuestionIds: [...(config.observerContext.priorQuestionIds ?? [])],
          openQuestionIds: [...(config.observerContext.openQuestionIds ?? [])],
          priorContextKeys: [...(config.observerContext.priorContextKeys ?? [])],
        }
      : undefined,
    opponentContext: config.opponentContext ? { ...config.opponentContext } : undefined,
    venueAtmosphere: undefined,
    situation,
    countryId: config.countryId,
    travelPosture: config.travelPosture,
    culturalInsights: config.culturalInsights?.map((insight) => ({
      ...insight,
      effects: insight.effects
        ? {
            ...insight.effects,
            signalByDomain: { ...insight.effects.signalByDomain },
            contextTags: [...insight.effects.contextTags],
            biasWarnings: [...insight.effects.biasWarnings],
          }
        : undefined,
    })),
    culturalCalendarEffects: config.culturalCalendarEffects
      ? {
          ...config.culturalCalendarEffects,
          activeWindowIds: [...config.culturalCalendarEffects.activeWindowIds],
          signalByDomain: { ...config.culturalCalendarEffects.signalByDomain },
          contextTags: [...config.culturalCalendarEffects.contextTags],
          biasWarnings: [...config.culturalCalendarEffects.biasWarnings],
          reasons: [...config.culturalCalendarEffects.reasons],
        }
      : undefined,
    players,
    startedAtWeek: config.week,
    startedAtSeason: config.season,
    careerPath: config.careerPath,
    sourceContactId: config.sourceContactId,
    sourceContactName: config.sourceContactName,
    sourceRelationshipScore: config.sourceContactId
      ? Math.max(0, Math.min(100, config.sourceRelationshipScore ?? 0))
      : undefined,
  };
}

/**
 * Transitions a session from 'setup' to 'active'.
 * Validates that the session has phases before allowing the transition.
 */
export function startSession(
  session: ObservationSession,
): ObservationSession {
  if (session.state !== "setup") {
    // Already started or past the active phase — return unchanged.
    return session;
  }

  if (session.phases.length === 0) {
    // Guard: can't start a session with no phases (generator should populate).
    return session;
  }

  return {
    ...session,
    state: "active",
  };
}

/**
 * Advances the session to the next phase.
 *
 * - If the next phase is a halftime phase, refreshes focus tokens.
 * - If this was the final phase, transitions to 'reflection'.
 * - Returns the updated session as a new object.
 */
export function advanceSessionPhase(
  session: ObservationSession,
): ObservationSession {
  if (session.state !== "active") {
    return session;
  }
  if (session.mode === "fullObservation" && !session.scoutingQuestionId) {
    return session;
  }

  if (!isCurrentSessionPhaseResolved(session)) {
    return session;
  }
  if (
    session.mode === "fullObservation"
    && !session.fieldwork
    && isHalfTimePhase(session, session.currentPhaseIndex)
    && !session.halftimeApproach
  ) {
    return session;
  }

  const nextPhaseIndex = session.currentPhaseIndex + 1;
  const isLastPhase = nextPhaseIndex >= session.phases.length;

  // Increment phasesActive on all active focus allocations before advancing.
  const updatedAllocations: FocusAllocation[] = session.focusTokens.allocations.map(
    (alloc) => ({ ...alloc, phasesActive: alloc.phasesActive + 1 }),
  );

  let updatedFocusTokens = {
    ...session.focusTokens,
    allocations: updatedAllocations,
  };

  // Refresh tokens when the upcoming phase is a halftime phase.
  // First-half allocations do not persist into the second half for free.
  const enteringHalfTime = !isLastPhase && isHalfTimePhase(session, nextPhaseIndex);
  if (enteringHalfTime) {
    updatedFocusTokens = {
      ...updatedFocusTokens,
      available: session.focusTokens.total,
      allocations: [],
    };
  }

  const activeLensByPlayer = new Map(
    updatedAllocations.map((allocation) => [allocation.playerId, allocation.lens]),
  );
  const updatedPlayers = session.players.map((player) => {
    if (enteringHalfTime) {
      return {
        ...player,
        isFocused: false,
        currentLens: undefined,
      };
    }

    const activeLens = activeLensByPlayer.get(player.playerId);
    if (!activeLens || isLastPhase) return player;

    const focusedPhases = player.focusedPhases.includes(nextPhaseIndex)
      ? player.focusedPhases
      : [...player.focusedPhases, nextPhaseIndex];
    const focusHistory = player.focusHistory.some(
      (entry) => entry.phaseIndex === nextPhaseIndex && entry.lens === activeLens,
    )
      ? player.focusHistory
      : [...player.focusHistory, { phaseIndex: nextPhaseIndex, lens: activeLens }];

    return {
      ...player,
      focusedPhases,
      focusHistory,
    };
  });

  if (isLastPhase) {
    return {
      ...session,
      state: "reflection",
      currentPhaseIndex: session.phases.length - 1,
      focusTokens: updatedFocusTokens,
      players: updatedPlayers,
    };
  }

  return {
    ...session,
    currentPhaseIndex: nextPhaseIndex,
    focusTokens: updatedFocusTokens,
    players: updatedPlayers,
  };
}

/** Lock the deliberate question and its deterministic cue preview before play starts. */
export function setSessionScoutingQuestion(
  session: ObservationSession,
  questionId: ScoutingQuestionId,
  cueReadings: ScoutCueReading[],
): ObservationSession {
  if (session.state !== "setup") return session;
  return {
    ...session,
    scoutingQuestionId: questionId,
    cueReadings,
    evidenceDecisions: {},
  };
}

/** Lock one mid-session attention adjustment. */
export function setSessionHalftimeApproach(
  session: ObservationSession,
  approach: ObservationHalftimeApproach,
  cueReadings: ScoutCueReading[],
): ObservationSession {
  if (
    session.state !== "active"
    || !isHalfTimePhase(session, session.currentPhaseIndex)
  ) {
    return session;
  }
  if (session.halftimeApproach) return session;
  return { ...session, halftimeApproach: approach, cueReadings };
}

/** Record the player's football interpretation of one saved cue. */
export function classifySessionEvidence(
  session: ObservationSession,
  cueId: string,
  classification: EvidenceClassificationId,
): ObservationSession {
  if (session.state !== "reflection" || session.eyeTestVersion === 1) return session;
  const cue = session.cueReadings?.find((candidate) => candidate.id === cueId);
  if (!cue || !getSupportedCueClassifications(cue).includes(classification)
    || (classification !== "noConclusion" && !cue.suggestedClassifications.includes(classification))) return session;
  return {
    ...session,
    evidenceDecisions: {
      ...(session.evidenceDecisions ?? {}),
      [cueId]: { cueId, classification },
    },
  };
}

/** Quick-interaction phases cannot be skipped before their required choice. */
export function isCurrentSessionPhaseResolved(session: ObservationSession): boolean {
  if (session.mode !== "quickInteraction") return true;
  const phase = session.phases[session.currentPhaseIndex];
  return Boolean(
    phase?.choices?.length
    && phase.selectedChoiceId
    && phase.choiceResolution,
  );
}

/**
 * Transitions the session from 'reflection' to 'complete'.
 * Should be called after the player finishes writing hypotheses and notes.
 */
export function completeSession(
  session: ObservationSession,
): ObservationSession {
  if (session.state !== "reflection") {
    return session;
  }

  return {
    ...session,
    state: "complete",
  };
}

/**
 * Allocates a focus token to a player with a specific attribute lens.
 *
 * - Decrements available tokens by 1.
 * - Records the allocation in focusTokens.allocations.
 * - Initializes warmup tracking for the new lens (lens switches start at 0
 *   warmup phases, producing partial attribute reads on the first phase).
 * - Updates the SessionPlayer's isFocused and currentLens.
 *
 * Returns the session unchanged if no tokens are available or the session is
 * not in 'active' state.
 */
export function allocateFocus(
  session: ObservationSession,
  playerId: string,
  lens: LensType,
): ObservationSession {
  if (session.state !== "active") {
    return session;
  }

  if (session.focusTokens.available <= 0) {
    return session;
  }

  const player = session.players.find((p) => p.playerId === playerId);
  if (!player || player.isFocused) {
    return session;
  }

  const newAllocation: FocusAllocation = {
    playerId,
    lens,
    startPhase: session.currentPhaseIndex,
    phasesActive: 0,
  };

  const updatedFocusTokens = {
    ...session.focusTokens,
    available: session.focusTokens.available - 1,
    allocations: [...session.focusTokens.allocations, newAllocation],
  };

  const updatedPlayers = session.players.map((p) =>
    p.playerId === playerId
      ? {
          ...p,
          isFocused: true,
          currentLens: lens,
          focusedPhases: p.focusedPhases.includes(session.currentPhaseIndex)
            ? p.focusedPhases
            : [...p.focusedPhases, session.currentPhaseIndex],
          focusHistory: p.focusHistory.some(
            (entry) => entry.phaseIndex === session.currentPhaseIndex && entry.lens === lens,
          )
            ? p.focusHistory
            : [...p.focusHistory, { phaseIndex: session.currentPhaseIndex, lens }],
        }
      : p,
  );

  return {
    ...session,
    focusTokens: updatedFocusTokens,
    players: updatedPlayers,
  };
}

/**
 * Removes focus from a player.
 *
 * The focus token is NOT refunded — this is an intentional design decision
 * to make token allocation feel meaningful and irreversible within a half.
 */
export function removeFocus(
  session: ObservationSession,
  playerId: string,
): ObservationSession {
  const updatedPlayers = session.players.map((p) =>
    p.playerId === playerId
      ? { ...p, isFocused: false, currentLens: undefined }
      : p,
  );

  return {
    ...session,
    focusTokens: {
      ...session.focusTokens,
      allocations: session.focusTokens.allocations.filter(
        (allocation) => allocation.playerId !== playerId,
      ),
    },
    players: updatedPlayers,
  };
}

/**
 * Flags a moment from the current phase for follow-up or report inclusion.
 *
 * Rules:
 * - Only allowed during 'active' state.
 * - Maximum 1 flag per phase (prevents spamming flags as a high-score mechanic).
 * - The moment must exist in the current phase's moments array.
 */
export function flagMoment(
  session: ObservationSession,
  momentId: string,
  reaction: SessionFlaggedMoment["reaction"],
): ObservationSession {
  if (session.state !== "active") {
    return session;
  }

  // Enforce max 1 flag per phase.
  const alreadyFlaggedThisPhase = session.flaggedMoments.some(
    (fm) => fm.phaseIndex === session.currentPhaseIndex,
  );
  if (alreadyFlaggedThisPhase) {
    return session;
  }

  const currentPhase = session.phases[session.currentPhaseIndex];
  if (!currentPhase) {
    return session;
  }

  const moment = currentPhase.moments.find((m) => m.id === momentId);
  if (!moment) {
    return session;
  }

  const flaggedMoment: SessionFlaggedMoment = {
    id: makeId(session.id, `flag-${session.currentPhaseIndex}-${momentId}`),
    phaseIndex: session.currentPhaseIndex,
    moment,
    reaction,
    minute: currentPhase.minute,
  };

  return {
    ...session,
    flaggedMoments: [...session.flaggedMoments, flaggedMoment],
    insightPointsEarned: session.insightPointsEarned + IP_PER_FLAGGED_MOMENT,
  };
}

/**
 * Creates a new open hypothesis the scout will gather evidence for.
 * Only callable during 'reflection' state, when the scout reviews the session.
 */
export function addHypothesis(
  session: ObservationSession,
  playerId: string,
  text: string,
  domain: AttributeDomain,
  week: number,
  season = session.startedAtSeason,
): ObservationSession {
  if (session.state !== "reflection") {
    return session;
  }

  const hypothesis: Hypothesis = {
    id: makeId(session.id, `hyp-${playerId}-${week}-${session.hypotheses.length}`),
    playerId,
    text,
    domain,
    state: "open",
    createdAtWeek: week,
    createdAtSeason: season,
    lastUpdatedWeek: week,
    lastUpdatedSeason: season,
    expectedSignal: "positive",
    evidence: [],
  };

  return {
    ...session,
    hypotheses: [...session.hypotheses, hypothesis],
  };
}

/**
 * Accept a fully-formed reflection hypothesis without discarding the evidence
 * that caused it to be suggested. The existing UI identifies suggestions by
 * player/text/domain; the store resolves that identity and passes the complete
 * object here.
 */
export function acceptHypothesis(
  session: ObservationSession,
  suggested: Hypothesis,
  week = session.startedAtWeek,
  season = session.startedAtSeason,
): ObservationSession {
  if (session.state !== "reflection") return session;
  if (
    session.hypotheses.some(
      (hypothesis) =>
        hypothesis.id === suggested.id
        || (
          hypothesis.playerId === suggested.playerId
          && hypothesis.domain === suggested.domain
          && hypothesis.text === suggested.text
        ),
    )
  ) {
    return session;
  }

  const evidence = suggested.evidence.map((item, index) => ({
    ...item,
    id: item.id ?? `evidence_${suggested.id}_${index}`,
    season: item.season ?? season,
    sourceType: item.sourceType ?? "reflection" as const,
    sourceId: item.sourceId ?? session.id,
    context: item.context ?? session.activityType,
    independenceKey:
      item.independenceKey
      ?? `session:${session.id}:${suggested.playerId}:${suggested.domain}`,
  }));
  const hypothesis: Hypothesis = {
    ...suggested,
    createdAtWeek: suggested.createdAtWeek ?? week,
    createdAtSeason: suggested.createdAtSeason ?? season,
    lastUpdatedWeek: suggested.lastUpdatedWeek ?? week,
    lastUpdatedSeason: suggested.lastUpdatedSeason ?? season,
    expectedSignal: suggested.expectedSignal ?? "positive",
    evidence,
  };

  return { ...session, hypotheses: [...session.hypotheses, hypothesis] };
}

/**
 * Adds a piece of evidence to an existing hypothesis and recalculates its state.
 *
 * Evidence resolution rules:
 *   3+ 'for' evidence       → 'confirmed'
 *   3+ 'against' evidence   → 'debunked'
 *   2   'for' evidence      → 'supported'
 *   2   'against' evidence  → 'contradicted'
 *   anything else           → remains 'open'
 */
export function updateHypothesis(
  session: ObservationSession,
  hypothesisId: string,
  direction: "for" | "against",
  description: string,
  week: number,
): ObservationSession {
  const hypothesisIdx = session.hypotheses.findIndex(
    (h) => h.id === hypothesisId,
  );
  if (hypothesisIdx === -1) {
    return session;
  }

  const hypothesis = session.hypotheses[hypothesisIdx];

  // Resolved hypotheses do not accumulate further evidence.
  if (hypothesis.state === "confirmed" || hypothesis.state === "debunked") {
    return session;
  }

  // Snapshot the pre-update state as a full HypothesisState for the
  // wasResolved comparison below. Using a cast keeps the type wide so
  // TypeScript's control-flow narrowing (from the guard above) does not
  // restrict the comparison when newState is 'confirmed' or 'debunked'.
  const priorState = hypothesis.state as HypothesisState;

  const newEvidence: HypothesisEvidence = {
    week,
    direction,
    description,
    strength: "moderate",
  };

  const updatedEvidence = [...hypothesis.evidence, newEvidence];

  const forCount = updatedEvidence.filter((e) => e.direction === "for").length;
  const againstCount = updatedEvidence.filter(
    (e) => e.direction === "against",
  ).length;

  let newState: HypothesisState = hypothesis.state;
  if (forCount >= 3) {
    newState = "confirmed";
  } else if (againstCount >= 3) {
    newState = "debunked";
  } else if (forCount >= 2) {
    newState = "supported";
  } else if (againstCount >= 2) {
    newState = "contradicted";
  } else {
    newState = "open";
  }

  const wasResolved =
    (newState === "confirmed" || newState === "debunked") &&
    priorState !== newState;

  const updatedHypothesis: Hypothesis = {
    ...hypothesis,
    state: newState,
    evidence: updatedEvidence,
  };

  const updatedHypotheses = session.hypotheses.map((h, i) =>
    i === hypothesisIdx ? updatedHypothesis : h,
  );

  return {
    ...session,
    hypotheses: updatedHypotheses,
    insightPointsEarned: wasResolved
      ? session.insightPointsEarned + IP_PER_HYPOTHESIS_RESOLVED
      : session.insightPointsEarned,
  };
}

/** Append an optional private note. Notes are persisted but never scored. */
export function addReflectionNote(
  session: ObservationSession,
  note: string,
): ObservationSession {
  if (session.state !== "reflection") {
    return session;
  }

  const trimmed = note.trim();
  if (!trimmed) {
    return session;
  }

  return {
    ...session,
    reflectionNotes: [...session.reflectionNotes, trimmed],
  };
}

/**
 * Computes the final SessionResult from a completed session.
 *
 * Should only be called when session.state === 'complete', but is deliberately
 * not gated — callers can derive a partial result at any state if needed for
 * autosave or preview purposes.
 */
export function getSessionResult(session: ObservationSession): SessionResult {
  const focusedPlayerIds = session.eyeTestVersion === 1
    ? [...new Set((session.eyeTestMarks ?? []).filter((mark) => !mark.contextual).map((mark) => mark.playerId))]
    : Array.from(new Set(
      session.players
        .filter((player) => player.focusedPhases.length > 0)
        .map((player) => player.playerId),
    ),
  );

  const phasesCompleted = session.fieldwork?.finishedAtTouchline ? session.fieldwork.completedPassages?.length ?? 0 :
    session.state === "complete" || session.state === "reflection"
      ? session.phases.length
      : session.currentPhaseIndex + 1;
  const strategicChoices = getStrategicChoiceResolutions(session);
  const fatigueDelta = strategicChoices.reduce(
    (total, choice) => total + choice.fatigueDelta,
    0,
  );
  const qualityModifier = strategicChoices.reduce(
    (total, choice) => total + choice.qualityModifier,
    0,
  );

  // Derive a quality tier from insight points earned relative to session length.
  // Normalized so shorter modes don't get inflated tiers from fewer phases.
  const rawIpPerPhase =
    phasesCompleted > 0
      ? (session.insightPointsEarned + qualityModifier) / phasesCompleted
      : 0;
  const ipPerPhase = rawIpPerPhase * (QUALITY_NORMALIZATION[session.mode] ?? 1.0);
  let qualityTier: string;
  if (ipPerPhase >= 12) {
    qualityTier = "exceptional";
  } else if (ipPerPhase >= 8) {
    qualityTier = "excellent";
  } else if (ipPerPhase >= 5) {
    qualityTier = "good";
  } else if (ipPerPhase >= 2) {
    qualityTier = "average";
  } else {
    qualityTier = "poor";
  }

  // Only hypotheses that were added or updated in this session are included.
  // For now, include all hypotheses tracked on this session object.
  const hypothesesUpdated = session.hypotheses;
  const signalAssessment = session.mode === "fullObservation"
    ? resolveObservationSignalAssessment(session)
    : undefined;

  return {
    sessionId: session.id,
    activityInstanceId: session.activityInstanceId,
    mode: session.mode,
    activityType: session.activityType,
    flaggedMoments: session.flaggedMoments,
    hypothesesUpdated,
    insightPointsEarned: session.insightPointsEarned,
    strategicChoices,
    fatigueDelta,
    qualityModifier,
    reflectionNotes: session.reflectionNotes,
    scoutingQuestionId: session.scoutingQuestionId,
    evidenceConfidence: (() => {
      const flaggedIds = new Set(session.flaggedMoments.map((flagged) => flagged.moment.id));
      const cues = (session.cueReadings ?? []).filter((cue) => flaggedIds.has(cue.momentId));
      if (cues.length === 0) return undefined;
      const average = cues.reduce((sum, cue) => sum + cue.confidence, 0) / cues.length;
      if (average < 0.38) return "tentative" as const;
      if (average < 0.58) return "working" as const;
      if (average < 0.76) return "supported" as const;
      return "robust" as const;
    })(),
    signalAssessment,
    qualityTier,
    phasesCompleted,
    totalPhases: session.phases.length,
    focusedPlayerIds,
  };
}

// =============================================================================
// UTILITY QUERIES
// =============================================================================

/**
 * Returns the number of focus tokens refreshed at half-time for a given mode.
 *
 * fullObservation → 3
 * investigation   → 2
 * analysis        → 1
 * quickInteraction → 0
 */
export function getPhaseTokenRefresh(mode: ObservationMode): number {
  return TOKENS_PER_HALF[mode];
}

/**
 * Returns true if the phase at phaseIndex is the half-time phase of the session.
 *
 * The half-time phase is the one closest to the midpoint of the session
 * (i.e. index === Math.floor(phases.length / 2)).
 *
 * This check relies on the SessionPhase.isHalfTime flag that is set by
 * markHalftimePhase during session construction, falling back to the index
 * calculation if the flag is absent (e.g. phases added dynamically after creation).
 */
export function isHalfTimePhase(
  session: ObservationSession,
  phaseIndex: number,
): boolean {
  const phase = session.phases[phaseIndex];
  if (!phase) {
    return false;
  }

  // Prefer the canonical flag set at creation time.
  if (phase.isHalfTime === true) {
    return true;
  }

  // A short practice visit has two passages and no halftime decision.
  // Older full-match saves can still infer their missing halftime flag.
  if (session.mode !== "fullObservation" || session.phases.length < 3) {
    return false;
  }

  return phaseIndex === Math.floor(session.phases.length / 2);
}
