import { getInteractiveObservationContext } from "@/engine/observation/activityContext";
import { fieldworkWritesEnabled } from "@/lib/fieldworkRollout";
/**
 * Observation session & insight actions extracted from gameStore.
 *
 * Handles interactive observation sessions (fullObservation, analysis,
 * investigation, quickInteraction), focus allocation, moment flagging,
 * reflection generation, insight spending, and session lifecycle.
 */
import { careerDate, recordReputationChange } from "@/engine/career/reputationJournal";
import { ownsRecordingKit } from "@/engine/finance/colleagueFilm";
import { recordOwnerFollowUps } from "@/engine/observation/followUpQuestions";
import { canAttendTerritoryEdition, hasTerritoryAccess } from "@/engine/finance/territoryTrials";
import { isCurrentOwnerCommissionSlot } from "@/engine/finance/clientCoverage";
import { canAttendBookedMandateVisit } from "@/engine/world/mandateBooking";
import { canAttendBookedStaffReferral } from "@/engine/finance/staffReferralWatch";
import { canRunEmployerTrial } from "@/engine/youth/employerVacancy";
import { revealGamePortraits } from "@/engine/players/portraits/portraitRuntime";
import type { GetState, SetState } from "./types";
import {
  queueGameplayAutosave,
  snapshotPersistedGameState,
} from "./persistGameplayAutosave";
import { createSessionReflectionResult } from "./createSessionReflectionResult";
import type { GameScreen } from "../gameStoreTypes";
import type {
  LensType,
  ObservationExperienceSnapshot,
  ObservationSession,
  SessionFlaggedMoment,
} from "@/engine/observation/types";
import type { InsightActionId } from "@/engine/insight/types";
import { ACTIVITY_MODE_MAP } from "@/engine/observation/types";
import { notebookInsightBlockReason, notebookInsightScope } from "@/engine/insight/notebookInsight";
import { INSIGHT_FATIGUE_COST } from "@/engine/insight/types";
import type {
  ActivityType,
  EvidenceClassificationId,
  FlaggedMoment,
  GameState,
  GutFeeling,
  Observation,
  Player,
  PlayerAttribute,
  ReflectionFlaggedMomentRecord,
  ReflectionJournalEntry,
  ReflectionHypothesisRecord,
  ScoutingEvidenceCard,
  ScoutingQuestionId,
  ObservationHalftimeApproach,
  UnsignedYouth,
} from "@/engine/core/types";
import {
  IP_PER_FLAGGED_MOMENT,
  addReflectionNote,
  advanceSessionPhase,
  allocateFocus,
  completeSession,
  createSession,
  flagMoment,
  getDefaultScoutingQuestion,
  getSessionResult,
  removeFocus,
  classifySessionEvidence,
  setSessionHalftimeApproach,
  setSessionScoutingQuestion,
  startSession,
} from "@/engine/observation/session";
import { collectIndirectSessionNotes, indirectSessionObservation } from "@/engine/observation/sessionDossier";
import { processParentCoachMeeting } from "@/engine/youth/venues";
import { projectAfterHandwrittenWatch } from "@/engine/scout/abilityProjection";
import { recordPersonalityReveal } from "@/engine/players/personalityReveal";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { getCountryDataSync } from "@/data/countryRegistry";
import {
  resolveDataPointSelection,
  resolveDialogueOptionSelection,
} from "@/engine/observation/interactionSelection";
import {
  inquiryDecisionKey, recordInquiryDecision,
  restoreInquiryDecisions,
} from "@/engine/observation/inquiryConsequences";
import type { ReflectionResult } from "@/engine/observation/reflection";
import { applySessionEvidenceToHypotheses } from "@/engine/observation/evidence";
import { chooseTouchlineAction, findTouchlineEncounter } from "@/engine/rivals/touchlineEncounter";
import { checkContactClaim } from "@/engine/scout/footageReview";
import { createInsightState, accumulateInsight, calculateCapacity, canUseInsight, spendInsight } from "@/engine/insight/insight";
import {
  applyInsightActionResult,
  normalizeInsightState,
} from "@/engine/insight/effects";
import { createRNG } from "@/engine/rng";
import { useTutorialStore } from "@/stores/tutorialStore";
import { observePlayerLight } from "@/engine/scout/perception";
import {
  buildSessionEvidenceCards,
  calculateEvidencePracticeXp,
  resolveSessionCueReadings,
} from "@/engine/scout/evidenceModel";
import { buildObservationExperienceSnapshot } from "@/engine/observation/questions";
import { applyScoutSkillXp } from "@/engine/scout/progression";
import {
  applyRegionalPresenceToObservation,
  getObservationVenueCountry,
  getPlayerScoutingCountry,
} from "@/engine/world/regionalPresence";
import { getResolvedPlayerIds, resolvePlayerEntity } from "@/lib/playerResolution";
import { synchronizeInternationalAssignmentProgress } from "@/engine/world/internationalDeliverables";
import { getScoutHomeCountry, isScoutAbroad } from "@/engine/world/travel";
import { resolveObservationActivity } from "@/engine/observation/backgroundSituation";
import { getObservationRegionalAccuracy, getObservationRegionalKnowledge } from "@/engine/world/regions";
import { resolveStateCountrySeasonCalendar } from "@/engine/world/culturalCalendarState";
import { resolvePersistedCountryCalendarEffects } from "@/engine/world/footballCultureCalendar";
import { countryKeyFromNationality, normalizeCountryKey } from "@/lib/country";
import {
  claimOpeningDiscovery,
  claimMarkedOpeningDiscovery,
  isOpeningDiscoverySession,
  resolveOpeningCaseChoice as resolveOpeningCaseChoiceEngine,
  shapeOpeningObservationSession,
  type OpeningCaseChoiceId,
} from "@/engine/youth/openingCase";
import { shapeVeteranPrologueSession } from "@/engine/youth/veteranPrologueSession";
import { deriveScoutingCaseObservationFocus } from "@/engine/reports/caseQuestions";
import { isFieldArea, type FieldArea } from "@/engine/fieldwork/areas";
import { buildFieldVisit, revealFieldVisit, fileFieldFact, witnessedFact, type FieldVisitPlayer } from "@/engine/fieldwork/account";
import { recentFieldworkProblems, recordFieldworkExposure } from "@/engine/fieldwork/history";


import { resolveActivityGround } from "@/engine/world/observationBooking";
import { localReturnMatchSource } from "@/engine/observation/eyeTestFollowUp";
import { canScheduleFieldworkPlan, isVisitChoice } from "@/engine/observation/fieldworkPlanning";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { witnessedReturnQuestion } from "@/engine/fieldwork/returnQuestion";
import { recordFieldVisit } from "./fieldVisitRoster";
import { describeFieldVisitResult, plannedEyeTest, reviewEyeTestFollowUp } from "@/engine/observation/eyeTestRetest";
import { eyeTestCard, eyeTestPractice, hasRecordedFilmSource, skillForEyeTestMark } from "@/engine/observation/eyeTestNotebookCore";
import { recordJudgmentPractice } from "@/engine/scout/development";
import type { EyeTestMarkInput } from "@/engine/core/types";
import { describeFlaggedMoment } from "@/engine/observation/momentReading";

const INVESTIGATION_CONTACT_TYPES: Partial<
  Record<ActivityType, GameState["contacts"][string]["type"][]>
> = {
  followUpSession: ["academyCoach", "schoolCoach", "grassrootsOrganizer", "localScout"],
  parentCoachMeeting: ["schoolCoach", "academyCoach", "academyDirector"],
  contractNegotiation: ["agent", "youthAgent"],
  networkMeeting: [
    "agent",
    "scout",
    "clubStaff",
    "journalist",
    "academyCoach",
    "sportingDirector",
    "grassrootsOrganizer",
    "schoolCoach",
    "youthAgent",
    "academyDirector",
    "localScout",
  ],
  agentShowcase: ["agent", "youthAgent"],
  freeAgentOutreach: ["agent", "youthAgent"],
  loanMonitoring: ["clubStaff", "academyCoach", "sportingDirector"],
};

function resolveInvestigationContact(
  gameState: GameState,
  activityType: ActivityType,
  targetPlayerId: string | undefined,
  requestedContactId: string | undefined,
): GameState["contacts"][string] | undefined {
  if (requestedContactId && gameState.contacts[requestedContactId]) {
    return gameState.contacts[requestedContactId];
  }

  const allowedTypes = INVESTIGATION_CONTACT_TYPES[activityType];
  if (!allowedTypes?.length) return undefined;
  const allowed = new Set(allowedTypes);

  return Object.values(gameState.contacts)
    .filter((contact) => allowed.has(contact.type))
    .sort((left, right) => {
      const leftKnowsTarget = targetPlayerId && left.knownPlayerIds.includes(targetPlayerId) ? 1 : 0;
      const rightKnowsTarget = targetPlayerId && right.knownPlayerIds.includes(targetPlayerId) ? 1 : 0;
      return rightKnowsTarget - leftKnowsTarget
        || right.relationship - left.relationship
        || left.id.localeCompare(right.id);
    })[0];
}

function serializeReflectionHypotheses(
  session: ObservationSession,
): ReflectionHypothesisRecord[] {
  const hypotheses = session.eyeTestVersion === 1 ? session.hypotheses.filter((hypothesis) =>
    hypothesis.evidence.some((evidence) => evidence.sourceId === session.id)) : session.hypotheses;
  return hypotheses.map((hypothesis) => ({
    ...hypothesis,
    evidence: hypothesis.evidence.map((item) => ({ ...item })),
  }));
}

function loadOpenHypotheses(
  journal: Record<string, ReflectionJournalEntry>,
  playerIds: Set<string>,
): ObservationSession["hypotheses"] {
  const latestById = new Map<string, ReflectionHypothesisRecord>();
  const entries = Object.values(journal).sort((a, b) => a.createdAt - b.createdAt);

  for (const entry of entries) {
    for (const hypothesis of entry.hypotheses) {
      if (playerIds.has(hypothesis.playerId)) {
        latestById.set(hypothesis.id, hypothesis);
      }
    }
  }

  return [...latestById.values()]
    .filter((hypothesis) => hypothesis.state !== "confirmed" && hypothesis.state !== "debunked")
    .map((hypothesis) => ({
      ...hypothesis,
      evidence: (hypothesis.evidence ?? []).map((item) => ({ ...item })),
    }));
}

function serializeFlaggedMoments(
  session: ObservationSession,
): ReflectionFlaggedMomentRecord[] {
  return session.flaggedMoments.map((flagged) => ({
    id: flagged.id,
    playerId: flagged.moment.playerId,
    phaseIndex: flagged.phaseIndex,
    minute: flagged.minute,
    description: retainedMomentDescription(session, flagged),
    reaction: flagged.reaction,
    momentType: flagged.moment.momentType,
    attributesHinted: session.mode === "fullObservation"
      ? [...(retainedMomentCue(session, flagged)?.attributesHinted ?? [])]
      : [...flagged.moment.attributesHinted],
    pressureContext: flagged.moment.pressureContext,
    note: flagged.note,
  }));
}

function retainedMomentCue(session: ObservationSession, flagged: SessionFlaggedMoment) {
  const focused = session.players.some((player) => player.playerId === flagged.moment.playerId
    && player.focusedPhases.includes(flagged.phaseIndex));
  return focused || session.eyeTestVersion === 1 ? session.cueReadings?.find((cue) => cue.momentId === flagged.moment.id
    && cue.playerId === flagged.moment.playerId) : undefined;
}

function retainedMomentDescription(session: ObservationSession, flagged: SessionFlaggedMoment): string {
  return session.mode === "fullObservation"
    ? retainedMomentCue(session, flagged)?.detail ?? flagged.moment.vagueDescription
    : describeFlaggedMoment(session, flagged);
}

function getDominantFocusLens(
  player: ObservationSession["players"][number],
): Observation["focusLens"] | undefined {
  const counts = new Map<Observation["focusLens"], number>();
  for (const entry of player.focusHistory ?? []) {
    if (entry.lens === "general") continue;
    const lens = entry.lens as Observation["focusLens"];
    counts.set(lens, (counts.get(lens) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function toObservationFlaggedMoments(
  session: ObservationSession,
  playerId: string,
): FlaggedMoment[] {
  return session.flaggedMoments
    .filter((flagged) => flagged.moment.playerId === playerId)
    .map((flagged) => ({
      phase: flagged.phaseIndex,
      description: retainedMomentDescription(session, flagged),
      attribute: flagged.moment.attributesHinted[0] ?? "composure",
      positive: flagged.reaction === "promising"
        || (flagged.reaction === "interesting" && flagged.moment.quality >= 6),
    }));
}

function resolveSessionPlayerProfile(
  gameState: Pick<GameState, "players" | "unsignedYouth">,
  simulatedYouth: Record<string, UnsignedYouth> | undefined,
  playerId: string,
): Player | null {
  const resolved = resolvePlayerEntity(gameState, playerId);
  if (resolved) return resolved.player;
  return Object.values(simulatedYouth ?? {}).find(
    (youth) => youth.player.id === playerId || youth.id === playerId,
  )?.player ?? null;
}

function buildInteractiveObservationBatch(
  gameState: GameState,
  session: ObservationSession,
  simulatedYouth: Record<string, UnsignedYouth> | undefined,
): {
  observations: Record<string, Observation>;
  contactIntel: GameState["contactIntel"];
  observationIds: string[];
  players: GameState["players"];
  unsignedYouth: GameState["unsignedYouth"];
  simulatedYouth?: Record<string, UnsignedYouth>;
} {
  const context = session.situation?.observationContext
    ?? getInteractiveObservationContext(session.activityType)
    ?? (session.mode === "analysis" ? "databaseQuery" : session.mode === "quickInteraction"
      ? "statsBriefing" : session.mode === "investigation" ? "followUpSession" : null);
  const observations: Record<string, Observation> = {};
  const contactIntel = { ...gameState.contactIntel };
  const observationIds: string[] = [];
  const players = { ...gameState.players };
  const unsignedYouth = { ...gameState.unsignedYouth };
  const nextSimulatedYouth = simulatedYouth ? { ...simulatedYouth } : undefined;
  const venueCountry = session.situation?.countryId ?? session.countryId;
  const regionalAccuracy = getObservationRegionalAccuracy(gameState.scout, venueCountry, gameState.regionalKnowledge);

  if (!context) {
    return { observations, contactIntel, observationIds, players, unsignedYouth, simulatedYouth: nextSimulatedYouth };
  }

  const existingObservations = Object.values(gameState.observations);
  for (const sessionPlayer of session.players) {
    const player = resolveSessionPlayerProfile(
      gameState,
      nextSimulatedYouth,
      sessionPlayer.playerId,
    );
    if (!player) continue;

    if (session.mode !== "fullObservation") {
      const notes = collectIndirectSessionNotes(session, sessionPlayer.playerId);
      if (!notes.length) continue;
      const youth = Object.values(unsignedYouth).find((entry) => entry.player.id === player.id)
        ?? Object.values(nextSimulatedYouth ?? {}).find((entry) => entry.player.id === player.id);
      if (session.activityType === "parentCoachMeeting" && youth) {
        const meeting = processParentCoachMeeting(
          createRNG(`${gameState.seed}-meeting-${session.id}-${player.id}`), gameState.scout, youth,
          { week: session.startedAtWeek, season: session.startedAtSeason },
          session.sourceContactName ? { id: session.sourceContactId, name: session.sourceContactName } : undefined,
        );
        contactIntel[player.id] = [...(contactIntel[player.id] ?? []), ...meeting.contactIntel];
        notes.push(...meeting.hiddenIntel, ...meeting.characterNotes);
        if (unsignedYouth[youth.id]) unsignedYouth[youth.id] = meeting.updatedYouth;
        const preview = nextSimulatedYouth?.[youth.id];
        if (nextSimulatedYouth && preview) nextSimulatedYouth[youth.id] = {
          ...preview,
          player: { ...preview.player, personalityRevealed: meeting.updatedYouth.player.personalityRevealed },
        };
        if (players[player.id]) players[player.id] = meeting.updatedYouth.player;
      }
      const observation = indirectSessionObservation(session, player, gameState.scout, context, notes);
      observations[observation.id] = observation;
      observationIds.push(observation.id);
      continue;
    }
    if (session.eyeTestVersion === 1) {
      const marked = (session.eyeTestMarks ?? []).filter((mark) => !mark.contextual && mark.playerId === sessionPlayer.playerId);
      if (!marked.length) continue;
      const id = `observation:${session.id}:${player.id}`;
      const sourceId=witnessedFact(session,marked[0].factId)?.sourceId ?? session.watchSourceId;
      const taggedReadings: Observation["attributeReadings"] = [];
      const seenAttrs = new Set<string>();
      for (const mark of marked) {
        const attr = mark.taggedAttribute;
        if (!attr || seenAttrs.has(attr)) continue;
        seenAttrs.add(attr);
        const trueVal = player.attributes[attr] ?? 10;
        const polarityAligned =
          mark.clipOutcome === undefined
          || (mark.clipOutcome === 0 && mark.reaction === "promising")
          || (mark.clipOutcome === 1 && mark.reaction === "concerning")
          || mark.reaction === "interesting";
        const skillAligned = !mark.clipTestedAttribute || mark.clipTestedAttribute === attr;
        const scoutEye = gameState.scout.skills.playerJudgment ?? 10;
        const baseSpread = polarityAligned && skillAligned ? 2 : polarityAligned ? 3 : 4;
        const spread = Math.max(1, Math.min(5, baseSpread - (scoutEye >= 14 ? 1 : 0)));
        const bias = polarityAligned ? 0 : (mark.reaction === "promising" ? 2 : -2);
        const perceivedValue = Math.max(1, Math.min(20, trueVal + bias));
        taggedReadings.push({
          attribute: attr,
          perceivedValue,
          confidence: polarityAligned && skillAligned ? 0.68 : polarityAligned ? 0.54 : 0.36,
          observationCount: 1,
          rangeLow: Math.max(1, perceivedValue - spread),
          rangeHigh: Math.min(20, perceivedValue + spread),
        });
      }
      const observation: Observation = {
        id, playerId: player.id, scoutId: gameState.scout.id,
        sourceSessionId: session.id, activityInstanceId: session.activityInstanceId,
        week: session.startedAtWeek, season: session.startedAtSeason, context, situation: session.situation,
        watchSourceId: sourceId,
        ...(sourceId?.startsWith("fixture:") ? { matchId: sourceId.slice(8) } : {}),
        eyeTestMarkIds: marked.map((mark) => mark.id),
        ...(session.fieldAccount ? {fieldworkMarkIds:marked.map(mark=>mark.id)} : {}),
        firsthandSkills: [...new Set(marked.filter((mark) => mark.interpretation !== "noConclusion"
          && mark.supported.includes(mark.interpretation)).map(skillForEyeTestMark))],
        notes: marked.map((mark) => mark.description),
        attributeReadings: taggedReadings,
        flaggedMoments: marked
          .filter((mark) => Boolean(mark.taggedAttribute))
          .map((mark) => ({
            phase: mark.phaseIndex,
            attribute: mark.taggedAttribute!,
            description: mark.note?.trim() ? `${mark.note} — ${mark.description}` : mark.description,
            positive: mark.reaction !== "concerning",
          })),
      };
      const abilityReading = projectAfterHandwrittenWatch(player, gameState.scout, existingObservations, observation);
      observations[id] = abilityReading ? { ...observation, abilityReading } : observation;
      observationIds.push(id);
      const youth = Object.values(unsignedYouth).find((entry) => entry.player.id === player.id);
      if (youth && !youth.discoveredBy.includes(gameState.scout.id)) {
        unsignedYouth[youth.id] = { ...youth, discoveredBy: [...youth.discoveredBy, gameState.scout.id] };
      }
      const preview = Object.values(nextSimulatedYouth ?? {}).find((entry) => entry.player.id === player.id);
      if (nextSimulatedYouth && preview && !preview.discoveredBy.includes(gameState.scout.id)) {
        nextSimulatedYouth[preview.id] = { ...preview, discoveredBy: [...preview.discoveredBy, gameState.scout.id] };
      }
      continue;
    }
    const focusedPhases = new Set(sessionPlayer.focusedPhases);
    const flaggedMoments = toObservationFlaggedMoments(session, sessionPlayer.playerId);
    const observedCues = (session.cueReadings ?? []).flatMap((cue) => {
      if (cue.playerId !== player.id || !focusedPhases.has(cue.phaseIndex)
        || cue.clarity === "missed") return [];
      const moment = session.phases.find((phase) => phase.index === cue.phaseIndex)
        ?.moments.find((candidate) => candidate.id === cue.momentId && candidate.playerId === player.id);
      return moment ? [{ cue, moment }] : [];
    });
    // A focused glimpse records a real visit, even when it cannot support a
    // numeric reading. The perception boundary keeps its readings and ability
    // empty; missed or peripheral passages cannot create this first-hand record.
    if (observedCues.length === 0) continue;
    const evidenceAttributes = [...new Set(observedCues.flatMap(({ cue }) => cue.attributesHinted))];
    const focusLens = getDominantFocusLens(sessionPlayer);
    const focusDepth = focusedPhases.size;
    const extraAttributes = Math.min(
      4,
      Math.ceil(focusDepth / 2) + (flaggedMoments.length > 0 ? 1 : 0),
    );
    const evidencePasses = focusDepth >= 4 ? 3 : focusDepth >= 2 ? 2 : 1;
    const confidenceBonus = Math.min(
      0.1,
      focusDepth * 0.015 + flaggedMoments.length * 0.01,
    );
    const rng = createRNG(
      `${gameState.seed}-interactive-evidence-${session.id}-${player.id}`,
    );
    const generated = observePlayerLight(
      rng,
      player,
      gameState.scout,
      context,
      existingObservations,
      extraAttributes > 0 ? extraAttributes : undefined,
      {
        observedCues,
        evidenceAttributes,
        focusLens,
        confidenceBonus,
        evidencePasses,
        flaggedMoments,
        sourceSessionId: session.id,
        regionalAccuracy,
        activityInstanceId: session.activityInstanceId,
        situation: session.situation,
        difficulty: gameState.difficulty,
      },
    );
    const observation = applyRegionalPresenceToObservation(gameState, {
      ...generated,
      week: session.startedAtWeek,
      season: session.startedAtSeason,
    } satisfies Observation);

    observations[observation.id] = observation;
    observationIds.push(observation.id);
    existingObservations.push(observation);

    const revealedPlayer = recordPersonalityReveal(player, observation.revealedPersonalityTrait);
    if (players[player.id]) players[player.id] = revealedPlayer;
    for (const [youthId, youth] of Object.entries(unsignedYouth)) {
      if (youth.player.id === player.id) {
        unsignedYouth[youthId] = {
          ...youth,
          player: revealedPlayer,
          discoveredBy: youth.discoveredBy.includes(gameState.scout.id)
            ? youth.discoveredBy
            : [...youth.discoveredBy, gameState.scout.id],
        };
        break;
      }
    }
    if (nextSimulatedYouth) {
      for (const [youthId, youth] of Object.entries(nextSimulatedYouth)) {
        if (youth.player.id === player.id) {
          nextSimulatedYouth[youthId] = {
            ...youth,
            player: revealedPlayer,
            discoveredBy: youth.discoveredBy.includes(gameState.scout.id)
              ? youth.discoveredBy
              : [...youth.discoveredBy, gameState.scout.id],
          };
          break;
        }
      }
    }
  }

  return {
    observations,
    contactIntel,
    observationIds,
    players,
    unsignedYouth,
    simulatedYouth: nextSimulatedYouth,
  };
}

function persistGutFeeling(
  session: ObservationSession,
  reflectionResult: ReflectionResult | null,
  existingGutFeelings: GutFeeling[],
): { gutFeelings: GutFeeling[]; gutFeelingId?: string } {
  const candidate = reflectionResult?.gutFeelingCandidate;
  if (!candidate) {
    return { gutFeelings: existingGutFeelings };
  }

  const existing = existingGutFeelings.find((gutFeeling) =>
    gutFeeling.playerId === candidate.playerId &&
    gutFeeling.narrative === candidate.narrative &&
    gutFeeling.triggerDomain === candidate.domain &&
    gutFeeling.week === session.startedAtWeek &&
    gutFeeling.season === session.startedAtSeason,
  );

  if (existing) {
    return {
      gutFeelings: existingGutFeelings,
      gutFeelingId: existing.id,
    };
  }

  const persistedGutFeeling: GutFeeling = {
    id: `gut_${session.id}_${candidate.playerId}_${candidate.domain}`,
    playerId: candidate.playerId,
    perceivedTier: candidate.perceivedTier,
    narrative: candidate.narrative,
    triggerDomain: candidate.domain,
    reliability: candidate.reliability,
    week: session.startedAtWeek,
    season: session.startedAtSeason,
  };

  return {
    gutFeelings: [...existingGutFeelings, persistedGutFeeling],
    gutFeelingId: persistedGutFeeling.id,
  };
}

function buildReflectionJournalEntry(
  session: ObservationSession,
  reflectionResult: ReflectionResult | null,
  gutFeelingId: string | undefined,
  observationIds: string[],
  observedPlayerIds: string[],
  evidenceCards: ScoutingEvidenceCard[],
  captureClip: ObservationRuntime["captureEyeTestClip"],
  namedPlayers: ObservationRuntime["fieldworkNamedPlayers"],
): ReflectionJournalEntry | null {
  const notes = session.reflectionNotes
    .map((note) => note.trim())
    .filter((note) => note.length > 0);
  const hypotheses = serializeReflectionHypotheses(session);
  const flaggedMoments = serializeFlaggedMoments(session);
  const summary = describeFieldVisitResult(session) ?? reflectionResult?.sessionSummary?.trim();
  const attendedPassages = session.fieldwork?.completedPassages ?? [];
  const fieldworkRoster = session.fieldwork ? namedPlayers(session) : undefined;
  const accounts = session.fieldAccount ? [session.fieldAccount,...(session.fieldPitches ?? []).map(p=>p.account)] : [];
  const fieldAccounts = accounts.flatMap(a=>a.witnessed.flatMap(w=>w.facts)).sort((a,b)=>a.phaseIndex-b.phaseIndex);
  const fieldSources = Object.fromEntries(accounts.flatMap(a=>a.witnessed.length && a.source ? [[a.sourceId,a.source] as const] : []));
  const fieldIdentityIndex = Object.fromEntries(accounts.flatMap(a=>a.witnessed.flatMap(w=>w.facts.flatMap(f=>{
    const alias=f.subject?.alias, id=alias && a.fieldIdentityIndex?.[alias];
    return id ? [[a.sourceId+"#"+alias,id] as const] : [];
  }))));
  const gutFeelingPlayerId = reflectionResult?.gutFeelingCandidate?.playerId;
  const playerIds = Array.from(new Set([
    ...observedPlayerIds,
    ...(session.eyeTestVersion === 1 ? [] : session.focusTokens.allocations.map((allocation) => allocation.playerId)),
    ...session.flaggedMoments.map((flaggedMoment) => flaggedMoment.moment.playerId),
    ...hypotheses.map((hypothesis) => hypothesis.playerId),
    ...(gutFeelingPlayerId ? [gutFeelingPlayerId] : []),
  ]));

  if (
    notes.length === 0 &&
    hypotheses.length === 0 &&
    flaggedMoments.length === 0 &&
    observationIds.length === 0 &&
    !gutFeelingId &&
    !summary && !fieldworkRoster?.length && !attendedPassages.length
  ) {
    return null;
  }

  return {
    id: session.id,
    sessionId: session.id,
    activityType: session.activityType,
    week: session.startedAtWeek,
    season: session.startedAtSeason,
    playerIds,
    ...(fieldworkRoster && { fieldworkRoster, attendedPassages }),
    ...(session.fieldAccount && session.activityInstanceId && { activityInstanceId: session.activityInstanceId }),
    notes,
    hypotheses,
    flaggedMoments,
    observationIds,
    evidenceVersion: 1,
    ...(session.eyeTestVersion === 1 ? {
      watchSourceId: session.watchSourceId,
      ...(session.watchedDayIndex !== undefined ? { watchedDayIndex: session.watchedDayIndex } : {}),
      ...(session.eyeTestFollowUp ? { eyeTestFollowUp: reviewEyeTestFollowUp(session) } : {}),
      eyeTestMarks: session.eyeTestMarks ?? [],
      ...(session.fieldAccount ? {fieldAccounts,fieldSources,fieldIdentityIndex} :
        {eyeTestClips:[...new Set((session.eyeTestMarks ?? []).map((mark) => mark.phaseIndex))].flatMap((index) => captureClip(session, index) ?? [])}),
    } : {}),
    touchlineDecision: session.touchlineDecision,
    scoutingQuestionId: session.scoutingQuestionId,
    evidenceCards,
    evidenceDecisions: session.evidenceDecisions,
    gutFeelingId,
    summary: summary || undefined,
    createdAt: gameDateOrdinal({ season: session.startedAtSeason, week: session.startedAtWeek }),
  };
}

function sessionRegionalKnowledgeLevel(
  gameState: GameState,
  session: ObservationSession,
): number {
  return getObservationRegionalKnowledge(gameState.regionalKnowledge, session.situation?.countryId ?? session.countryId)?.knowledgeLevel ?? 0;
}

function resolveCuesForSession(
  gameState: GameState,
  session: ObservationSession,
  questionId = session.scoutingQuestionId ?? getDefaultScoutingQuestion(session.specialization),
) {
  return resolveSessionCueReadings({
    session,
    scout: gameState.scout,
    questionId,
    regionalKnowledgeLevel: sessionRegionalKnowledgeLevel(gameState, session),
  });
}

function buildInsightPlayerIndex(
  gameState: GameState,
  simulatedYouth?: Record<string, UnsignedYouth>,
): Record<string, Player> {
  const players: Record<string, Player> = { ...gameState.players };
  const addYouth = (youth: UnsignedYouth) => {
    players[youth.id] = youth.player;
    players[youth.player.id] = youth.player;
  };
  Object.values(gameState.unsignedYouth).forEach(addYouth);
  Object.values(simulatedYouth ?? {}).forEach(addYouth);
  return players;
}

function resolveInsightTargetPlayerId(session: ObservationSession): string | undefined {
  if (session.eyeTestVersion === 1) return session.eyeTestMarks?.filter((mark) => !mark.contextual).at(-1)?.playerId;
  return session.focusTokens.allocations[0]?.playerId
    ?? session.players.find((player) => player.isFocused)?.playerId
    ?? session.players[0]?.playerId;
}

function resolveInsightLeagueContext(
  gameState: GameState,
  session: ObservationSession,
  players: Record<string, Player>,
  targetPlayerId?: string,
): { leagueId?: string; leaguePlayers?: Player[] } {
  const sessionPlayerIds = [
    ...(targetPlayerId ? [targetPlayerId] : []),
    ...session.players.map((player) => player.playerId),
  ];
  let leagueId = sessionPlayerIds
    .map((playerId) => players[playerId])
    .map((player) => player && gameState.clubs[player.clubId]?.leagueId)
    .find((candidate): candidate is string => !!candidate && !!gameState.leagues[candidate]);

  if (!leagueId && session.countryId) {
    const countryId = normalizeCountryKey(session.countryId);
    leagueId = Object.values(gameState.leagues)
      .filter((league) => normalizeCountryKey(league.country) === countryId)
      .sort((left, right) => left.tier - right.tier || left.id.localeCompare(right.id))[0]?.id;
  }
  if (!leagueId && session.mode === "analysis") {
    leagueId = Object.values(gameState.leagues)
      .sort((left, right) => left.tier - right.tier || left.id.localeCompare(right.id))[0]?.id;
  }
  if (!leagueId) return {};

  const league = gameState.leagues[leagueId];
  const clubIds = new Set(league.clubIds);
  const leaguePlayers = Array.from(
    new Map(
      Object.values(players)
        .filter((player) => clubIds.has(player.clubId))
        .map((player) => [player.id, player] as const),
    ).values(),
  );
  return { leagueId, leaguePlayers };
}

function resolveInsightSubRegionId(
  gameState: GameState,
  session: ObservationSession,
  targetPlayerId?: string,
): string | undefined {
  const visitedRegionId = session.observationGround?.subRegionId;
  if (visitedRegionId && gameState.subRegions[visitedRegionId]) return visitedRegionId;

  const activityInstanceId = session.activityInstanceId?.replace(/:d\d+$/, "");
  const scheduledActivity = activityInstanceId
    ? gameState.schedule?.activities.find(
        (activity) => activity?.instanceId === activityInstanceId,
      )
    : undefined;
  const scheduledTargetId = scheduledActivity?.targetId;
  if (scheduledTargetId && gameState.subRegions[scheduledTargetId]) {
    return scheduledTargetId;
  }
  const tournamentSubRegionId = scheduledTargetId
    ? gameState.youthTournaments[scheduledTargetId]?.subRegionId
    : undefined;
  if (tournamentSubRegionId && gameState.subRegions[tournamentSubRegionId]) {
    return tournamentSubRegionId;
  }

  const targetYouth = Object.values(gameState.unsignedYouth).find(
    (youth) =>
      youth.id === targetPlayerId
      || youth.player.id === targetPlayerId
      || youth.id === scheduledTargetId
      || youth.player.id === scheduledTargetId,
  );
  if (targetYouth?.regionId && gameState.subRegions[targetYouth.regionId]) {
    return targetYouth.regionId;
  }

  const countryId = normalizeCountryKey(session.countryId);
  return Object.values(gameState.subRegions)
    .filter((subRegion) =>
      normalizeCountryKey(subRegion.countryKey ?? subRegion.country) === countryId,
    )
    .sort((left, right) => right.familiarity - left.familiarity || left.id.localeCompare(right.id))[0]?.id;
}

function buildSessionObserverContext(
  gameState: GameState,
  targetPlayerId: string | undefined,
  regionalKnowledgeLevel: number | undefined,
  briefId?: string,
  plannedQuestionIds?: readonly ScoutingQuestionId[],
): ObservationExperienceSnapshot | undefined {
  if (!targetPlayerId) return undefined;

  const resolvedIds = new Set(getResolvedPlayerIds(gameState, targetPlayerId));
  const observations = Object.values(gameState.observations)
    .filter((observation) => resolvedIds.has(observation.playerId))
    .map((observation) => observation.playerId === targetPlayerId
      ? observation
      : { ...observation, playerId: targetPlayerId });
  const reflectionEntries = Object.values(gameState.reflectionJournal ?? {})
    .filter((entry) => entry.playerIds.some((playerId) => resolvedIds.has(playerId)))
    .map((entry) => ({
      ...entry,
      playerIds: entry.playerIds.includes(targetPlayerId)
        ? entry.playerIds
        : [...entry.playerIds, targetPlayerId],
      evidenceCards: entry.evidenceCards?.map((card) =>
        resolvedIds.has(card.playerId) && card.playerId !== targetPlayerId
          ? { ...card, playerId: targetPlayerId }
          : card),
    }));
  const latestReport = Object.values(gameState.reports)
    .filter((report) => resolvedIds.has(report.playerId) && report.evidenceAssessment)
    .sort((left, right) =>
      right.submittedSeason - left.submittedSeason
      || right.submittedWeek - left.submittedWeek
      || right.id.localeCompare(left.id),
    )[0];
  const caseFocus = deriveScoutingCaseObservationFocus(gameState, {
    playerId: targetPlayerId,
    briefId,
  });
  const openQuestionIds = Array.from(new Set([
    ...(plannedQuestionIds ?? []),
    ...(caseFocus?.scoutingQuestionIds ?? []),
    ...(latestReport?.evidenceAssessment?.nextTest.questionId
      ? [latestReport.evidenceAssessment.nextTest.questionId]
      : []),
  ]));

  return buildObservationExperienceSnapshot({
    scout: gameState.scout,
    playerId: targetPlayerId,
    observations,
    reflectionEntries,
    regionalKnowledgeLevel,
    openQuestionIds,
  });
}

export interface ObservationRuntime {
  populateQuickInteractionPhases: typeof import("@/engine/observation/quickInteraction").populateQuickInteractionPhases;
  migrateQuickInteractionSession: typeof import("@/engine/observation/quickInteraction").migrateQuickInteractionSession;
  resolveQuickInteractionChoice: typeof import("@/engine/observation/quickInteraction").resolveQuickInteractionChoice;
  populateFullObservationPhases: typeof import("@/engine/observation/fullObservation").populateFullObservationPhases;
  collectAnalysisSubjects: typeof import("@/engine/observation/analysis").collectAnalysisSubjects;
  populateAnalysisPhases: typeof import("@/engine/observation/analysis").populateAnalysisPhases;
  populateInvestigationPhases: typeof import("@/engine/observation/investigation").populateInvestigationPhases;
  executeInsightAction: typeof import("@/engine/insight/actions").executeInsightAction;
  resolveOfficialFixture: typeof import("@/engine/core/gameLoop").resolveOfficialFixture;
  captureEyeTestClip: typeof import("@/engine/observation/eyeTestPossessions").captureEyeTestClip;
  fieldworkNamedPlayers: typeof import("@/engine/observation/eyeTestPossessions").fieldworkNamedPlayers;
  recordEyeTestMark: typeof import("@/engine/observation/eyeTestNotebook").recordEyeTestMark;
}

export function createObservationActionFactory(get: GetState, set: SetState, runtime: () => ObservationRuntime) {
  function commitSessionUpdate(session: ObservationSession, source: GameState | null, visitParent?: GameState | null) {
    const current = get();
    if (session === current.activeSession && source === current.gameState) return;
    const nextState = source ? { ...source, activeObservationSession: session } : source;
    set({ activeSession: session, gameState: nextState });
    // Browser unload cannot reliably finish IndexedDB I/O. Save each decision
    // through the existing coalesced queue while the page is still active.
    if (nextState) {
      const parent = visitParent === current.gameState ? visitParent : source === current.gameState ? source : undefined;
      queueGameplayAutosave(nextState, set, parent ?? undefined);
    }
  }

  function commitFieldReveal(session:ObservationSession, source:GameState | null) {
    let current=session;
    const pitch=session.fieldPitches?.find(p=>p.id===session.nextFieldPitchId);
    if(pitch && session.fieldAccount && session.observationGround) {
      current={...session,fieldAccount:pitch.account,observationGround:pitch.ground,nextFieldPitchId:undefined,
        fieldPitches:[...session.fieldPitches!.filter(p=>p.id!==pitch.id), {id:session.observationGround.pitchId,ground:session.observationGround,account:session.fieldAccount}]};
    }
    const subject = current.fieldAccount?.participants.find(p=>p.alias===current.fieldAccount?.nextFocus);
    const recent=source && !current.fieldVisitReturn && !current.eyeTestFollowUp ? recentFieldworkProblems(source,subject?.playerId,current.fieldAccount?.sourceId) : [];
    const read=revealFieldVisit(current,recent);
    let next=source;
    const facts=read.fieldAccount?.witnessed.find(w=>w.phaseIndex===read.currentPhaseIndex)?.facts ?? [];
    if(source && next) for(const fact of facts) {

      const ids=fact.subject?.playerId ? [fact.subject.playerId] : [];
      next=recordFieldworkExposure(next,{sourceId:fact.sourceId,problemId:fact.problemId,subjectIds:ids});
    }
    if(next) next=revealGamePortraits(next,facts.flatMap(f=>f.subject?.playerId ? [f.subject.playerId] : []),"observed");
    commitSessionUpdate(read,next,source);
  }
  return {
    startObservationSession: (
      activityType: string,
      playerPool: Array<{ playerId: string; name: string; position: string }>,
      targetPlayerId?: string,
      options?: {
        activityInstanceId?: string;
        returnScreen?: GameScreen;
        contactId?: string;
      },
    ) => {
      const { gameState, weekSimulation, activeSession: existing } = get();
      if (!gameState) return;
      if (existing?.fieldAccount && existing.id===gameState.activeObservationSession?.id && existing.state !== "complete") {
        set({currentScreen:"observation"});
        return;
      }

      const dedupedPool = Array.from(
        playerPool.reduce((map, player) => {
          if (!player.playerId) return map;
          if (!map.has(player.playerId)) {
            map.set(player.playerId, player);
          }
          return map;
        }, new Map<string, { playerId: string; name: string; position: string }>())
        .values(),
      );
      const mode = ACTIVITY_MODE_MAP[activityType] ?? "fullObservation";


      const activityInstanceId = options?.activityInstanceId;
      const targetId = (
        targetPlayerId && dedupedPool.some((p) => p.playerId === targetPlayerId)
      )
        ? targetPlayerId
        : mode === "fullObservation" ? dedupedPool[0]?.playerId : undefined;

      const seedKey =
        activityInstanceId
        ?? `${activityType}-${gameState.currentWeek}-${gameState.currentSeason}`;
      const playerIds = new Set(dedupedPool.map((player) => player.playerId));
      const initialHypotheses = loadOpenHypotheses(
        gameState.reflectionJournal ?? {},
        playerIds,
      );
      const simulatedYouth = weekSimulation?.youthVenueResults?.updatedUnsignedYouth;
      const canonicalTargetId = targetId
        ? resolveSessionPlayerProfile(gameState, simulatedYouth, targetId)?.id ?? targetId
        : undefined;
      const playerProfiles = Object.fromEntries(
        dedupedPool.flatMap((entry) => {
          const profile = resolveSessionPlayerProfile(
            gameState,
            simulatedYouth,
            entry.playerId,
          );
          return profile ? [[entry.playerId, profile] as const] : [];
        }),
      );
      const sourceContact = resolveInvestigationContact(
        gameState,
        activityType as ActivityType,
        targetId,
        options?.contactId,
      );
      const scheduled = activityInstanceId
        ? resolveObservationActivity(gameState, activityType as ActivityType, targetId, activityInstanceId)
        : undefined;
      const scheduledActivity = scheduled?.activity;
      if (scheduledActivity && !canRunEmployerTrial(gameState, scheduledActivity)) return;
      const watchedDayIndex = scheduled?.slotIndexes.find(day =>
        getInteractiveActivityCompletionKey(scheduled.activity, day) === activityInstanceId)
        ?? scheduled?.dayIndex;
      const dailyActivity = watchedDayIndex == null ? scheduledActivity : gameState.schedule.activities[watchedDayIndex] ?? scheduledActivity;
      if (dailyActivity && watchedDayIndex !== undefined && !isCurrentOwnerCommissionSlot(gameState, dailyActivity, watchedDayIndex)) return;
      if (dailyActivity && !canAttendBookedStaffReferral(gameState, dailyActivity)) return;
      const edition = dailyActivity?.targetId ? gameState.youthTournaments?.[dailyActivity.targetId] : undefined;
      if (edition && hasTerritoryAccess(gameState, edition.id) && !canAttendTerritoryEdition(gameState, edition)) return;
      if (dailyActivity && watchedDayIndex !== undefined && !canAttendBookedMandateVisit(gameState, dailyActivity, watchedDayIndex)) return;
      const fixtureGround = dailyActivity?.fieldFixtureSourceId ? scheduledActivity?.observationGround : undefined;
      const observationGround = fixtureGround ?? dailyActivity?.observationGround
        ?? resolveActivityGround(gameState, dailyActivity ?? { type: activityType as ActivityType, slots: 1, description: "" }, watchedDayIndex);
      const countryId = observationGround?.country ?? getObservationVenueCountry(gameState, scheduledActivity?.targetId)
        ?? (targetId ? getPlayerScoutingCountry(gameState, canonicalTargetId ?? targetId) : undefined)
        ?? (isScoutAbroad(gameState.scout, gameState.currentWeek)
          ? normalizeCountryKey(gameState.scout.travelBooking?.destinationCountry)
          : getScoutHomeCountry(gameState.scout));
      const caseFocus = canonicalTargetId
        ? deriveScoutingCaseObservationFocus(gameState, {
            playerId: canonicalTargetId,
            briefId: scheduledActivity?.briefId,
          })
        : null;
      const regionalKnowledge = getObservationRegionalKnowledge(gameState.regionalKnowledge, countryId);
      const culturalCalendar = resolveStateCountrySeasonCalendar(
        gameState,
        countryId,
        gameState.currentSeason,
      );
      const culturalCalendarEffects = resolvePersistedCountryCalendarEffects(
        culturalCalendar,
        gameState.currentWeek,
      );
      const activeTravelPosture = gameState.scout.travelBooking
        && isScoutAbroad(gameState.scout, gameState.currentWeek, gameState.currentSeason)
        && normalizeCountryKey(gameState.scout.travelBooking.destinationCountry) === countryId
        ? gameState.scout.travelBooking.posture
        : undefined;
      const observerContext = buildSessionObserverContext(
        gameState,
        canonicalTargetId ?? targetId,
        regionalKnowledge?.knowledgeLevel,
        scheduledActivity?.briefId,
        scheduledActivity?.scoutingQuestionIds ?? caseFocus?.scoutingQuestionIds,
      );

      const bookedPlayer = (scheduledActivity?.eyeTestFollowUp || scheduledActivity?.fieldVisitReturn || scheduledActivity?.commissionVisitId || scheduledActivity?.staffReferralWatch || scheduledActivity?.mandateVisit) && scheduledActivity.targetId
        ? resolveSessionPlayerProfile(gameState, simulatedYouth, scheduledActivity.targetId) : undefined;
      const followUp = bookedPlayer && scheduledActivity ? plannedEyeTest(gameState, scheduledActivity, bookedPlayer.id) : undefined;
      if (scheduledActivity?.eyeTestFollowUp && !followUp) return;
      const fixtureId = scheduledActivity?.targetId && gameState.fixtures[scheduledActivity.targetId]?.id;
      const returnSource = followUp && (dailyActivity?.observationGround
        ? ["return-game", gameState.seed, gameState.currentSeason, gameState.currentWeek, watchedDayIndex,
          dailyActivity.observationGround.pitchId, followUp.match, followUp.opponent?.clubId ?? "local-bibs"].join(":")
        : localReturnMatchSource(followUp, gameState.currentSeason, gameState.currentWeek));
      const ordinaryReturn = scheduledActivity?.fieldVisitReturn;
      const ordinarySource = ordinaryReturn && observationGround ? ["return-game", gameState.seed, gameState.currentSeason,
        gameState.currentWeek, watchedDayIndex, observationGround.pitchId, ordinaryReturn.match, dailyActivity?.returnOpponent?.clubId ?? "local-bibs"].join(":") : undefined;
      const footballSource = ordinarySource ?? dailyActivity?.fieldFixtureSourceId ?? (followUp ? returnSource
        : fixtureId ? "fixture:" + fixtureId : observationGround
          ? ["ground", gameState.seed, observationGround.pitchId, gameState.currentSeason, gameState.currentWeek,
            watchedDayIndex ?? 0, scheduledActivity?.targetId && gameState.youthTournaments?.[scheduledActivity.targetId] ? scheduledActivity.targetId : activityType].join(":")
          : undefined);
      // Existing perception, question and setup rolls keep their original seeds. Physical clips use the independent football source.
      const sessionSeed = `${gameState.seed}-session-${(fixtureId || followUp || dailyActivity?.fieldFixtureSourceId ? footballSource : undefined) ?? seedKey}`;
      const rng = createRNG(sessionSeed);
      const config = {
        eyeTestFollowUp: followUp,
        commissionVisitId: dailyActivity?.commissionVisitId,
        staffReferralWatch: dailyActivity?.staffReferralWatch,
        mandateVisit: dailyActivity?.mandateVisit,
        fieldVisitReturn: scheduledActivity?.fieldVisitReturn,
        observationGround, venueType: observationGround?.setting,
        activityType: activityType as ActivityType,
        activityInstanceId,
        specialization: gameState.scout.primarySpecialization,
        playerPool: dedupedPool,
        initialHypotheses,
        targetPlayerId: bookedPlayer?.id ?? targetId,
        seed: sessionSeed,
        week: gameState.currentWeek,
        season: gameState.currentSeason,
        countryId,
        culturalInsights: regionalKnowledge?.culturalInsights,
        culturalCalendarEffects,
        observerContext,
        travelPosture: activeTravelPosture,
        careerPath: gameState.scout.careerPath as "club" | "independent" | undefined,
        sourceContactId: sourceContact?.id,
        sourceContactName: sourceContact?.name,
        sourceRelationshipScore: sourceContact?.relationship,
        scoutingQuestionId: scheduledActivity?.scoutingQuestionId ?? caseFocus?.scoutingQuestionId,
      };

      let session = createSession(config, rng);
      const writeFieldAccount = session.mode === "fullObservation" && fieldworkWritesEnabled();

      // Populate phases for the session's observation mode
      switch (session.mode) {
        case "fullObservation":
          if (!writeFieldAccount) {
            session = runtime().populateFullObservationPhases(session, rng, playerProfiles,
              Object.values(gameState.reflectionJournal ?? {}).slice(-12).flatMap(entry =>
                entry.flaggedMoments?.map(moment => moment.description) ?? []));
          }
          break;
        case "analysis": {
          const { collectAnalysisSubjects, populateAnalysisPhases } = runtime();
          session = populateAnalysisPhases(session, rng, collectAnalysisSubjects(gameState, playerProfiles));
          break;
        }
        case "investigation": {
          if (!sourceContact && session.players.length) {
            const subject = session.players[0];
            const profile = playerProfiles[subject.playerId];
            const sourceCountry = countryId ?? countryKeyFromNationality(profile?.nationality);
            const pool = sourceCountry ? getCountryDataSync(sourceCountry)?.nativeNamePool : undefined;
            const nameRng = createRNG(`${gameState.seed}-speaker-${activityType}-${subject.playerId}`);
            const name = pool?.firstNames.length && pool.lastNames.length
              ? `${nameRng.pick(pool.firstNames)} ${activityType === "parentCoachMeeting" && profile ? profile.lastName : nameRng.pick(pool.lastNames)}`
              : undefined;
            if (name) session = { ...session, sourceContactName: name };
          }
          const ledger = sourceContact ? sourceContact.inquiryDecisions : gameState.scout.unconnectedInquiries;
          const currentLedger = ledger?.occurredAt.week === gameState.currentWeek && ledger.occurredAt.season === gameState.currentSeason;
          const setbacks = currentLedger ? Object.values(ledger.resolutions).filter((choice) => choice.reputationCost).length : 0;
          session = runtime().populateInvestigationPhases(session, rng, {
            networking: gameState.scout.attributes.networking, psychology: gameState.scout.skills.psychologicalRead,
            trust: sourceContact?.trustLevel ?? sourceContact?.relationship ?? 35,
            accessFriction: Math.min(0.15, setbacks * 0.03),
          });
          break;
        }
        case "quickInteraction":
          session = runtime().populateQuickInteractionPhases(session, rng);
          break;
      }

      const openingLead = targetId ? playerProfiles[targetId] : undefined;
      if (!writeFieldAccount && openingLead && isOpeningDiscoverySession(session)) {
        const veteranPrologue = gameState.veteranPrologue;
        session = veteranPrologue
          && veteranPrologue.activityInstanceId === session.activityInstanceId
          ? shapeVeteranPrologueSession(session, openingLead, veteranPrologue)
          : shapeOpeningObservationSession(session, openingLead);
      }

      const completionId = session.activityInstanceId ?? session.id;
      if ((gameState.completedInteractiveSessions ?? []).includes(completionId)) return;
      const observedState = session.mode === "fullObservation" ? gameState : revealGamePortraits(gameState, [
        ...(canonicalTargetId ? [canonicalTargetId] : []),
        ...session.players.map((player) => player.playerId).sort(),
      ], "observed", Object.values(playerProfiles));
      if (writeFieldAccount) {
        const watchSourceId = footballSource ?? (scheduledActivity
          ? ["activity", gameState.currentSeason, gameState.currentWeek, scheduledActivity.instanceId ?? activityInstanceId].join(":")
          : "session:" + session.id);
        const bookedSubject = followUp?.playerId ?? (isOpeningDiscoverySession(session) && !gameState.veteranPrologue
          ? undefined : resolvePlayerEntity(gameState, scheduledActivity?.targetId ?? (!scheduledActivity ? targetPlayerId ?? "" : ""))?.player.id);
        const fixture = fixtureId ? gameState.fixtures[fixtureId] : undefined;
        const ratings = fixture ? (fixture.played ? gameState.matchRatings?.[fixture.id] : runtime().resolveOfficialFixture(gameState, fixture).playerRatings) : undefined;
        const publicPool = new Set(dedupedPool.map(p=>p.playerId));
        const timetable = session.phases.map(phase => phase.minute);
        const available = new Map(session.players.map(p=>[p.playerId,p]));
        const makeVisit = (ids: readonly string[], publicIds: ReadonlySet<string>, ground=observationGround, sourceId=watchSourceId) => {
          const roster = ids.flatMap((id):FieldVisitPlayer[] => {
            const p = resolveSessionPlayerProfile(gameState, simulatedYouth,id);
            if (!p) return [];
            const name=publicIds.has(id) ? [p.firstName,p.lastName].join(" ") : undefined;
            if(name && !available.has(id)) available.set(id,{playerId:id,name,position:p.position,focusedPhases:[],focusHistory:[],isFocused:false});
            const club=gameState.clubs[p.clubId];
            return [{id:p.id,position:ratings?.[p.id]?.fixturePosition ?? p.position,name,clubId:p.clubId,
              team:club && {formation:gameState.managerProfiles?.[p.clubId]?.preferredFormation,style:club.tacticalStyle?.tacticalIdentity},
              profile:{attributes:p.attributes,naturalRole:p.naturalRole,traits:p.playerTraits}}];
          });
          return buildFieldVisit({sourceId,roster,periods:timetable,ground,fixture,ratings,awayClubId:dailyActivity?.returnOpponent?.clubId,
            publishedSheet:edition && (edition.prestige==="national" || edition.prestige==="international") && edition.discovered && dailyActivity?.groundRoster?.length ? edition.name : undefined});
        };
        const pitchPlan=dailyActivity?.tournamentPitches?.pitches ?? [];
        const baseIds=fixture ? Object.keys(ratings ?? {}) : dailyActivity?.groundRoster ?? dedupedPool.map(p=>p.playerId);
        const fieldAccount=makeVisit(baseIds,publicPool);
        const fieldPitches=pitchPlan.filter(p=>p.ground.pitchId!==observationGround?.pitchId).map(p=>({
          id:p.id,ground:p.ground,account:makeVisit(p.participantIds,new Set(p.identifiableIds),p.ground,["ground", gameState.seed, p.ground.pitchId, gameState.currentSeason, gameState.currentWeek, watchedDayIndex ?? 0,edition?.id ?? activityType].join(":")),
        }));
        const initialFocus=bookedSubject && fieldAccount.participants.find(p=>p.playerId===bookedSubject);
        session = {...session, eyeTestVersion:1, eyeTestMarks:[], watchSourceId, watchedDayIndex,
          fieldwork:{subjectId:bookedSubject},fieldVisitOpponent:dailyActivity?.returnOpponent,players:[...available.values()],
          fieldKitAtArrival: ownsRecordingKit(gameState),
          fieldAccount:{...fieldAccount,nextFocus:initialFocus ? initialFocus.alias : null},
          ...(fieldPitches.length ? {fieldPitches} : {}),
        };
      }
      const initialQuestion = session.scoutingQuestionId
        ?? session.questionOptions?.[0]?.id
        ?? getDefaultScoutingQuestion(session.specialization);
      session = setSessionScoutingQuestion(
        session,
        initialQuestion,
        resolveCuesForSession(gameState, session, initialQuestion),
      );

      session = restoreInquiryDecisions(session, sourceContact, gameState.scout.unconnectedInquiries);

      const nextState = { ...observedState, activeObservationSession: session };
      set({
        activeSession: session,
        gameState: nextState,
        sessionReturnScreen: options?.returnScreen
          ?? (get().weekSimulation ? "weekSimulation" : "dashboard"),
        currentScreen: "observation" as GameScreen,
      });
      const repeatBooking = session.fieldAccount && dailyActivity && !isOpeningDiscoverySession(session)
        && !dailyActivity.mandateVisit && !dailyActivity.commissionVisitId && !dailyActivity.staffReferralWatch
        && Object.values(gameState.reflectionJournal ?? {}).some(entry => entry.fieldAccounts?.length);
      if (repeatBooking) get().beginSession();
      else queueGameplayAutosave(nextState, set);
    },

    beginSession: () => {
      const { activeSession, gameState } = get();
      if (!activeSession) return;
      const sessionForStart = activeSession.mode === "quickInteraction"
        ? runtime().migrateQuickInteractionSession(
            activeSession,
            createRNG(`${gameState?.seed ?? activeSession.id}-quick-branch-${activeSession.id}`),
          )
        : activeSession;
      const updatedSession = startSession(sessionForStart);
      if (updatedSession.fieldAccount && updatedSession !== activeSession) commitFieldReveal(updatedSession,gameState);
      else commitSessionUpdate(updatedSession, gameState);
      if (
        gameState?.scout.primarySpecialization === "youth" &&
        activeSession.state === "setup" &&
        updatedSession.state === "active"
      ) {
        useTutorialStore.getState().completeMilestone("attendedMatch");
      }
    },

    setSessionScoutingQuestion: (questionId: ScoutingQuestionId) => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState || activeSession.state !== "setup") return;
      const updatedSession = setSessionScoutingQuestion(
        activeSession,
        questionId,
        resolveCuesForSession(gameState, activeSession, questionId),
      );
      commitSessionUpdate(updatedSession, gameState);
    },

    chooseTouchlineAction: (choice: "introduction" | "stay") => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState) return;
      const result = chooseTouchlineAction(gameState, activeSession, choice);
      if (!result) return;
      if (choice === "introduction" && result.session.fieldAccount) {
        commitSessionUpdate({...result.session,fieldwork:{...result.session.fieldwork,finishedAtTouchline:true}}, result.state);
        set({lastReflectionResult:null});
        get().endObservationSession();
        return;
      }
      commitSessionUpdate(result.session, result.state);
      if (choice === "introduction") set({ lastReflectionResult: createSessionReflectionResult(result.state, result.session) });
    },

    checkContactClaim: (playerId: string, claimId: string) => {
      const { gameState } = get();
      if (!gameState) return;
      const next = checkContactClaim(gameState, playerId, claimId);
      if (next === gameState) return;
      set({ gameState: next });
      queueGameplayAutosave(next, set);
    },

    draftFieldReading: (factId:string,reading:import("@/engine/fieldwork/account").FieldReading) => {
      const {activeSession,gameState}=get();
      if(!activeSession?.fieldAccount || activeSession.state!=="active") return;
      const currentWitnessed = activeSession.fieldAccount.witnessed.find(w=>w.phaseIndex===activeSession.currentPhaseIndex);
      const validFact = Boolean(
        activeSession.eyeTestMarks?.some(m=>m.factId===factId && m.phaseIndex===activeSession.currentPhaseIndex)
        || currentWitnessed?.facts.some(f=>f.factId===factId && f.subject),
      );
      if(!validFact) return;
      if(typeof reading.note!=="string" || typeof reading.nextTest!=="string") return;
      commitSessionUpdate({...activeSession,fieldReadingDraft:{factId,reading:{...reading,note:reading.note.slice(0,500),nextTest:reading.nextTest.slice(0,300)}}},gameState);
    },
    addFieldReading: (factId:string, reading:import("@/engine/fieldwork/account").FieldReading) => {
      const {activeSession,gameState}=get();
      const visit=activeSession?.fieldAccount;
      if(!activeSession || !visit || activeSession.state!=="active" || !["promising","concerning","interesting","needs_more_data"].includes(reading.reaction)
        || !["decisionMaking","offBallMovement","technicalExecution","physicalExecution","pressureResponse","preReceiveDecision","physicalRepeatability","noConclusion"].includes(reading.interpretation) || typeof reading.note!=="string" || typeof reading.nextTest!=="string") return false;
      const receipt=visit.witnessed.find(w=>w.phaseIndex===activeSession.currentPhaseIndex);
      if(!receipt?.facts.some(f=>f.factId===factId && f.subject) || !activeSession.eyeTestMarks?.some(m=>m.factId===factId)) return false;
      const prediction = activeSession.eyeTestFollowUp;
      const comparison = reading.comparedPrediction && ["held", "changed", "uncertain"].includes(reading.comparedPrediction)
        && prediction?.hypothesis && witnessedReturnQuestion(prediction.hypothesis.question, prediction.playerId, witnessedFact(activeSession, factId))
        ? reading.comparedPrediction : undefined;
      const clipDescription = reading.clipSummary?.trim().slice(0, 500);
      const marks=activeSession.eyeTestMarks.map(m=>m.factId!==factId ? m : {
        ...m,
        ...(clipDescription ? { description: clipDescription } : {}),
        comparedPrediction:comparison,
        reaction:reading.reaction,
        interpretation:reading.reaction==="needs_more_data" ? "noConclusion" as const : reading.interpretation,
        ...(reading.taggedAttribute !== undefined ? { taggedAttribute: reading.taggedAttribute } : {}),
        ...(reading.clipOutcome !== undefined ? { clipOutcome: reading.clipOutcome } : {}),
        ...(reading.clipTestedAttribute !== undefined ? { clipTestedAttribute: reading.clipTestedAttribute } : {}),
        ...(reading.witnessedArea !== undefined ? { witnessedArea: reading.witnessedArea } : {}),
        note:reading.note.trim().slice(0,500),
        nextTest:reading.nextTest.trim().slice(0,300),
      });
      const known=marks.filter(m=>!m.contextual);
      const cards=known.map(m=>eyeTestCard({...activeSession,watchSourceId:witnessedFact(activeSession,m.factId)?.sourceId ?? activeSession.watchSourceId},m));
      commitSessionUpdate({
        ...activeSession,
        fieldReadingDraft:undefined,
        eyeTestMarks:marks,
        cueReadings:cards,
        flaggedMoments:activeSession.flaggedMoments.map(f=>{
          const matched = marks.find(m=>m.id===f.id && m.factId===factId);
          if (!matched) return f;
          return {
            ...f,
            reaction:reading.reaction,
            note:reading.note.trim().slice(0,500),
            moment: {
              ...f.moment,
              ...(clipDescription ? { description: clipDescription, vagueDescription: clipDescription } : {}),
              ...(reading.taggedAttribute ? { attributesHinted: [reading.taggedAttribute] } : {}),
            },
          };
        }),
        evidenceDecisions:Object.fromEntries(cards.map(c=>[c.id,{cueId:c.id,classification:c.classification}])),
      },gameState);
      return true;
    },
    undoFieldMark: (factId:string) => {
      const {activeSession,gameState}=get();
      if(!activeSession?.fieldAccount || activeSession.state!=="active") return false;
      const mark=activeSession.eyeTestMarks?.find(m=>m.factId===factId);
      if(!mark) return false;
      const decisions={...activeSession.evidenceDecisions};
      delete decisions[mark.id];
      commitSessionUpdate({...activeSession,
        fieldReadingDraft:activeSession.fieldReadingDraft?.factId===factId ? undefined : activeSession.fieldReadingDraft,
        eyeTestMarks:activeSession.eyeTestMarks!.filter(m=>m.id!==mark.id),
        cueReadings:activeSession.cueReadings?.filter(c=>c.id!==mark.id),
        flaggedMoments:activeSession.flaggedMoments.filter(f=>f.id!==mark.id),
        evidenceDecisions:decisions,
      },gameState);
      return true;
    },
    fileFieldFact: (factId:string) => {
      const {activeSession,gameState}=get();
      if(!activeSession?.fieldAccount || !gameState) return false;
      const next=fileFieldFact(activeSession,factId);
      if(next===activeSession) return false;
      const added=next.eyeTestMarks?.find(m=>m.factId===factId && !m.contextual);
      const card=added && eyeTestCard({...next,watchSourceId:witnessedFact(next,added.factId)?.sourceId ?? next.watchSourceId},added);
      const subject=(added && next.players.some(p=>p.playerId===added.playerId)) ? added.playerId : undefined;
      const flagged=added && subject ? {id:added.id,phaseIndex:added.phaseIndex,minute:next.phases[added.phaseIndex].minute,reaction:added.reaction,moment:{
        id:added.id,playerId:subject,momentType:"tacticalDecision" as const,quality:5,attributesHinted:[],description:added.description,vagueDescription:added.description,isStandout:false,pressureContext:false}} : undefined;
      commitSessionUpdate({...next,cueReadings:card ? [...(next.cueReadings ?? []),card] : next.cueReadings,
        flaggedMoments:flagged ? [...next.flaggedMoments,flagged] : next.flaggedMoments},gameState);
      if (isOpeningDiscoverySession(next)) {
        const guide = useTutorialStore.getState();
        // Keeping a wide account is also a valid choice of attention.
        guide.completeMilestone("focusedPlayer");
        guide.completeMilestone("flaggedBreakthrough");
      }
      return true;
    },
    chooseFieldFocus: (alias:number | null, area?:FieldArea) => {
      const {activeSession,gameState}=get();
      const visit=activeSession?.fieldAccount;
      if(!activeSession || !visit || activeSession.state!=="active" || (alias===visit.nextFocus && area===visit.nextArea) ||
        (area!==undefined && (!isFieldArea(area) || alias!==null)) ||
        (alias!==null && !visit.participants.some(p=>p.alias===alias))) return;
      const subject=visit.participants.find(p=>p.alias===alias);
      commitSessionUpdate({...activeSession,fieldAccount:{...visit,nextFocus:alias,nextArea:area},fieldwork:{...activeSession.fieldwork,subjectId:subject?.playerId}},gameState);
      if(isOpeningDiscoverySession(activeSession)) useTutorialStore.getState().completeMilestone("focusedPlayer");
    },
    chooseFieldPitch: (pitchId:string) => {
      const {activeSession,gameState}=get();
      if(!activeSession?.fieldAccount || !activeSession.fieldPitches?.length || activeSession.state!=="active") return;
      if(pitchId!==activeSession.observationGround?.pitchId && !activeSession.fieldPitches?.some(p=>p.id===pitchId)) return;
      const nextFieldPitchId=pitchId===activeSession.observationGround?.pitchId ? undefined : pitchId;
      if(nextFieldPitchId!==activeSession.nextFieldPitchId) commitSessionUpdate({...activeSession,nextFieldPitchId},gameState);
    },
    selectFieldworkSubject: (playerId: string) => {
      const { activeSession, gameState } = get();
      if (!activeSession?.fieldwork || activeSession.fieldAccount || activeSession.state !== "active" || activeSession.fieldwork.subjectId === playerId) return;
      const clip = runtime().captureEyeTestClip(activeSession, activeSession.currentPhaseIndex);
      if (!clip?.actors.some(actor => actor.id === playerId)) return;
      commitSessionUpdate({ ...activeSession, fieldwork: { ...activeSession.fieldwork, subjectId: playerId } }, gameState);
    },

    completeFieldworkPassage: (sessionId: string, phaseIndex: number) => {
      const { activeSession, gameState } = get();
      if (!activeSession?.fieldwork || activeSession.fieldAccount || activeSession.id !== sessionId || activeSession.state !== "active"
        || activeSession.currentPhaseIndex !== phaseIndex || activeSession.fieldwork.completedPassages?.includes(phaseIndex)) return;
      commitSessionUpdate({ ...activeSession, fieldwork: { ...activeSession.fieldwork,
        completedPassages: [...activeSession.fieldwork.completedPassages ?? [], phaseIndex] } }, gameState);
    },

    keepFieldworkPlan: (sessionId: string, activity: import("@/engine/core/types").Activity) => {
      const { gameState } = get();
      if (!gameState || !isVisitChoice(gameState, sessionId, activity) || !canScheduleFieldworkPlan(gameState, activity, get().getAvailableCalendarActivities())
        || gameState.fieldworkPlans?.some(plan => plan.sessionId === sessionId)) return;
      const next = { ...gameState, fieldworkPlans: [...gameState.fieldworkPlans ?? [], { sessionId, activity }] };
      set({ gameState: next });
      queueGameplayAutosave(next, set);
    },
    dismissFieldworkPlan: (sessionId: string) => {
      const { gameState } = get();
      if (!gameState?.fieldworkPlans?.some(plan => plan.sessionId === sessionId)) return;
      const next = { ...gameState, fieldworkPlans: gameState.fieldworkPlans.filter(plan => plan.sessionId !== sessionId) };
      set({ gameState: next });
      queueGameplayAutosave(next, set);
    },

    finishFieldwork: (subject?: string | null) => {
      const { activeSession, gameState } = get();
      if (!gameState || !activeSession?.fieldwork?.completedPassages?.length
        || activeSession.state !== "active" || activeSession.eyeTestVersion !== 1) return false;
      // Keep original indices for marks and archived clips. A completed passage can follow a skipped one.
      const attended: ObservationSession = { ...activeSession, state: "reflection",
        fieldwork: { ...activeSession.fieldwork, finishedAtTouchline: true },
        cueReadings: activeSession.cueReadings?.filter(cue => activeSession.fieldwork?.completedPassages?.includes(cue.phaseIndex)) };
      commitSessionUpdate(attended, gameState);
      set({ lastReflectionResult: null });
      get().endObservationSession(subject);
      return !get().activeSession;
    },

    advanceSessionPhase: () => {
      const { activeSession, gameState } = get();
      if (!activeSession) return;
      if (gameState && findTouchlineEncounter(gameState, activeSession)) return;
      const sessionForAdvance = activeSession.mode === "quickInteraction"
        ? runtime().migrateQuickInteractionSession(
            activeSession,
            createRNG(`${gameState?.seed ?? activeSession.id}-quick-branch-${activeSession.id}`),
          )
        : activeSession;
      const advanced = advanceSessionPhase(sessionForAdvance);
      if(advanced.fieldAccount && advanced.state==="active") {
        if(advanced!==activeSession) commitFieldReveal(advanced,gameState);
        return;
      }
      const updated = !advanced.fieldAccount && advanced.scoutingQuestionId && gameState
        ? {
            ...advanced,
            cueReadings: resolveCuesForSession(gameState, advanced),
          }
        : advanced;
      commitSessionUpdate(updated, gameState);

      // If we transitioned to reflection, generate reflection content
      if (updated.state === "reflection" && sessionForAdvance.state === "active") {
        const latestGameState = get().gameState;
        if (!latestGameState) return;
        set({ lastReflectionResult: createSessionReflectionResult(latestGameState, updated) });
      }
    },

    allocateSessionFocus: (playerId: string, lens: LensType) => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState) return;
      const wasFocused = activeSession.players.find((player) => player.playerId === playerId)?.isFocused ?? false;
      const focusedSession = allocateFocus(activeSession, playerId, lens);
      const updatedSession = focusedSession.scoutingQuestionId
        ? { ...focusedSession, cueReadings: resolveCuesForSession(gameState, focusedSession) }
        : focusedSession;
      commitSessionUpdate(updatedSession, gameState);

      if (
        gameState?.scout.primarySpecialization === "youth" &&
        !wasFocused &&
        updatedSession.players.find((player) => player.playerId === playerId)?.isFocused
      ) {
        useTutorialStore.getState().completeMilestone("focusedPlayer");
      }
    },

    removeSessionFocus: (playerId: string) => {
      const { activeSession, gameState } = get();
      if (!activeSession) return;
      const unfocusedSession = removeFocus(activeSession, playerId);
      const updatedSession = unfocusedSession.scoutingQuestionId && gameState
        ? { ...unfocusedSession, cueReadings: resolveCuesForSession(gameState, unfocusedSession) }
        : unfocusedSession;
      commitSessionUpdate(updatedSession, gameState);
    },

    markEyeTestObservation: (input: EyeTestMarkInput) => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState) return false;
      if (activeSession.fieldAccount) return false;
      const updated = runtime().recordEyeTestMark(activeSession, input);
      if (updated === activeSession) return false;
      commitSessionUpdate(updated, gameState);
      if (isOpeningDiscoverySession(updated)) {
        const guide = useTutorialStore.getState();
        guide.completeMilestone("focusedPlayer");
        guide.completeMilestone("flaggedBreakthrough");
      }
      return true;
    },

    flagSessionMoment: (momentId: string, reaction: SessionFlaggedMoment['reaction']) => {
      const { activeSession, gameState } = get();
      if (!activeSession) return;
      const currentPhase = activeSession.phases[activeSession.currentPhaseIndex];
      if (activeSession.eyeTestVersion === 1) return;
      const requestedMoment = currentPhase?.moments.find((moment) => moment.id === momentId);
      const existingPhaseFlag = activeSession.flaggedMoments.find(
        (flagged) => flagged.phaseIndex === activeSession.currentPhaseIndex,
      );
      const replacesWrongOpeningFlag = Boolean(
        gameState?.openingCase
        && isOpeningDiscoverySession(activeSession)
        && requestedMoment?.playerId === gameState.openingCase.playerId
        && existingPhaseFlag
        && existingPhaseFlag.moment.playerId !== gameState.openingCase.playerId,
      );
      const sessionForFlagging = replacesWrongOpeningFlag
        ? {
            ...activeSession,
            flaggedMoments: activeSession.flaggedMoments.filter(
              (flagged) => flagged.phaseIndex !== activeSession.currentPhaseIndex,
            ),
            insightPointsEarned: Math.max(
              0,
              activeSession.insightPointsEarned - IP_PER_FLAGGED_MOMENT,
            ),
          }
        : activeSession;
      const updatedSession = flagMoment(sessionForFlagging, momentId, reaction);
      commitSessionUpdate(updatedSession, gameState);

      const flaggedMoment = updatedSession.flaggedMoments.find(
        (candidate) => candidate.moment.id === momentId,
      );
      if (
        gameState?.scout.primarySpecialization === "youth"
        && isOpeningDiscoverySession(updatedSession)
        && flaggedMoment !== undefined
        && flaggedMoment.moment.playerId === gameState.openingCase?.playerId
      ) {
        useTutorialStore.getState().completeMilestone("flaggedBreakthrough");
      }
    },

    setSessionHalftimeApproach: (approach: ObservationHalftimeApproach) => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState) return;
      const proposed = { ...activeSession, halftimeApproach: approach };
      const updatedSession = setSessionHalftimeApproach(
        activeSession,
        approach,
        resolveCuesForSession(gameState, proposed),
      );
      commitSessionUpdate(updatedSession, gameState);
    },

    classifySessionEvidence: (
      cueId: string,
      classification: EvidenceClassificationId,
    ) => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState) return;
      const updatedSession = classifySessionEvidence(activeSession, cueId, classification);
      commitSessionUpdate(updatedSession, gameState);
    },

    addSessionNote: (note: string) => {
      const { activeSession, gameState } = get();
      if (!activeSession) return;
      const updatedSession = addReflectionNote(activeSession, note);
      commitSessionUpdate(updatedSession, gameState);
    },

    endObservationSession: (openingLeadPlayerId?: string | null) => {
      const {
        activeSession,
        gameState,
        sessionReturnScreen,
        lastReflectionResult,
        weekSimulation,
      } = get();
      if (!activeSession || !gameState) return;
      if (
        isOpeningDiscoverySession(activeSession)
        && activeSession.state !== "reflection"
        && activeSession.state !== "complete"
      ) {
        return;
      }
      if (
        activeSession.specialization === "youth"
        && activeSession.state === "reflection"
        && !activeSession.fieldwork?.finishedAtTouchline
        && buildSessionEvidenceCards(activeSession).length > 0
        && Object.keys(activeSession.evidenceDecisions ?? {}).length === 0
      ) {
        return;
      }

      const sessionWithEvidence = activeSession.state === "reflection"
        ? applySessionEvidenceToHypotheses(activeSession).session
        : activeSession;
      const completed = completeSession(sessionWithEvidence);
      const result = getSessionResult(completed);
      const finishedBooking =
        activeSession.state === "reflection" && completed.state === "complete";
      const repeatScreening = completed.eyeTestVersion === 1 && hasRecordedFilmSource(gameState,
        completed.watchSourceId ?? "session:" + completed.id);
      const didCompleteLifecycle = finishedBooking && !repeatScreening;
      const evidenceCards = didCompleteLifecycle
        ? buildSessionEvidenceCards(completed)
        : [];
      const observationBatch = didCompleteLifecycle
        ? buildInteractiveObservationBatch(
            gameState,
            completed,
            weekSimulation?.youthVenueResults?.updatedUnsignedYouth,
          )
        : {
            observations: {} as Record<string, Observation>,
            contactIntel: gameState.contactIntel,
            observationIds: [] as string[],
            players: gameState.players,
            unsignedYouth: gameState.unsignedYouth,
            simulatedYouth: weekSimulation?.youthVenueResults?.updatedUnsignedYouth,
          };

      let scout = gameState.scout;
      if (didCompleteLifecycle) {
        if (completed.eyeTestVersion === 1) {
          const practice = eyeTestPractice(completed, gameState.reflectionJournal ?? {});
          if (practice) scout = recordJudgmentPractice(scout, practice);
        } else {
          scout = applyScoutSkillXp(scout, calculateEvidencePracticeXp(evidenceCards));
        }
      }
      const currentInsight = normalizeInsightState(
        scout.insightState ?? createInsightState(),
      );
      const capacity = calculateCapacity(scout.attributes.intuition);
      // Incomplete sessions do not bank rewards. Otherwise the same scheduled
      // activity can be abandoned and relaunched to farm its early choices.
      const bankedInsight = didCompleteLifecycle
        ? result.insightPointsEarned
          + (lastReflectionResult?.insightPointsFromReflection ?? 0)
        : 0;
      const updatedInsight = accumulateInsight(currentInsight, bankedInsight, capacity);
      const completedFatigue = didCompleteLifecycle
        ? Math.max(0, Math.min(100, scout.fatigue + result.fatigueDelta))
        : scout.fatigue;

      // Track the completed session
      const completedSessions = new Set(gameState.completedInteractiveSessions ?? []);
      if (finishedBooking) {
        const completionId = completed.activityInstanceId ?? completed.id;
        completedSessions.add(completionId);
      }

      const fallbackReturnScreen: GameScreen =
        get().weekSimulation ? "weekSimulation" : "dashboard";
      const requestedNextScreen = sessionReturnScreen ?? fallbackReturnScreen;
      const {
        gutFeelings: persistedGutFeelings,
        gutFeelingId,
      } = didCompleteLifecycle
        ? persistGutFeeling(
            completed,
            lastReflectionResult as ReflectionResult | null,
            gameState.gutFeelings,
          )
        : { gutFeelings: gameState.gutFeelings, gutFeelingId: undefined };
      const reflectionJournalEntry = didCompleteLifecycle
        ? buildReflectionJournalEntry(
            completed,
            lastReflectionResult as ReflectionResult | null,
            gutFeelingId,
            observationBatch.observationIds,
            Object.values(observationBatch.observations).map((observation) => observation.playerId),
            evidenceCards,
            runtime().captureEyeTestClip,
            runtime().fieldworkNamedPlayers,
          )
        : null;
      const reflectionJournal = reflectionJournalEntry
        ? {
            ...gameState.reflectionJournal,
            [reflectionJournalEntry.id]: (completed.fieldAccount
              ? completed.fieldKitAtArrival === true && reflectionJournalEntry.fieldAccounts?.some(f => f.subject)
              : reflectionJournalEntry.eyeTestClips?.length && ownsRecordingKit(gameState))
              ? { ...reflectionJournalEntry, recordedForStaff: true } : reflectionJournalEntry,
          }
        : gameState.reflectionJournal;

      const day = completed.watchedDayIndex;
      const attendedState = finishedBooking && day !== undefined
        ? recordFieldVisit(gameState, gameState.schedule.activities[day], day)
        : gameState;
      const synchronizedState = synchronizeInternationalAssignmentProgress({
        ...attendedState,
        activeObservationSession: null,
        players: observationBatch.players,
        unsignedYouth: observationBatch.unsignedYouth,
        contactIntel: observationBatch.contactIntel,
        observations: {
          ...gameState.observations,
          ...observationBatch.observations,
        },
        scout: {
          ...scout,
          fatigue: completedFatigue,
          insightState: updatedInsight,
        },
        completedInteractiveSessions: finishedBooking
          ? [...completedSessions]
          : (gameState.completedInteractiveSessions ?? []),
        gutFeelings: persistedGutFeelings,
        reflectionJournal,
      });
      const openingDiscoveryCompleted = didCompleteLifecycle
        && isOpeningDiscoverySession(completed);
      const discoveryState = openingDiscoveryCompleted
        ? completed.eyeTestVersion === 1
          ? claimMarkedOpeningDiscovery(synchronizedState, completed, openingLeadPlayerId)
          : claimOpeningDiscovery(synchronizedState)
        : synchronizedState;

      const nextGameState = recordOwnerFollowUps(gameState, discoveryState);
      const openingWithoutLead = openingDiscoveryCompleted && !nextGameState.openingCase;
      if (openingWithoutLead) useTutorialStore.getState().skipGuidedSession();
      set({
        activeSession: null,
        sessionReturnScreen: null,
        lastReflectionResult: null,
        selectedPlayerId: openingDiscoveryCompleted
          ? nextGameState.openingCase?.playerId ?? null
          : get().selectedPlayerId,
        currentScreen: openingWithoutLead ? "calendar" : openingDiscoveryCompleted
          ? "openingDiscovery" as GameScreen
          : requestedNextScreen,
        weekSimulation: weekSimulation?.youthVenueResults && observationBatch.simulatedYouth
          ? {
              ...weekSimulation,
              youthVenueResults: {
                ...weekSimulation.youthVenueResults,
                updatedUnsignedYouth: observationBatch.simulatedYouth,
              },
            }
          : weekSimulation,
        gameState: nextGameState,
      });
      queueGameplayAutosave(nextGameState, set, activeSession.fieldAccount ? gameState : undefined);

      if (
        didCompleteLifecycle &&
        gameState.scout.primarySpecialization === "youth"
      ) {
        useTutorialStore.getState().completeMilestone("completedMatch");
      }
    },

    resolveOpeningDiscoveryChoice: (choiceId: OpeningCaseChoiceId) => {
      const { gameState } = get();
      if (!gameState) return;
      const resolved = resolveOpeningCaseChoiceEngine(gameState, choiceId);
      if (resolved === gameState) return;
      set({
        gameState: resolved,
        selectedPlayerId: resolved.openingCase?.playerId ?? get().selectedPlayerId,
        currentScreen: "reportWriter" as GameScreen,
      });
      useTutorialStore.getState().completeMilestone("resolvedOpeningDiscovery");
      queueGameplayAutosave(snapshotPersistedGameState(resolved), set);
    },

    // ═══════════════════════════════════════════════════════════════════════════
    // Insight Actions
    // ═══════════════════════════════════════════════════════════════════════════

    useInsight: (actionId: InsightActionId) => {
      const { activeSession, gameState, weekSimulation } = get();
      if (!activeSession || !gameState) return false;

      const scout = gameState.scout;
      const insightState = normalizeInsightState(
        scout.insightState ?? createInsightState(),
      );

      // Check if can use
      const check = canUseInsight(insightState, actionId, scout, activeSession.mode);
      if (!check.canUse) return false;
      const observationHistory = activeSession.eyeTestVersion === 1 ? Object.values(gameState.observations) : undefined;
      if (observationHistory && notebookInsightBlockReason(actionId, notebookInsightScope(activeSession, scout.id, observationHistory))) return false;

      // Spend IP and check for fizzle
      const rng = createRNG(`${gameState.seed}-insight-${gameState.currentWeek}-${actionId}`);
      const { state: newInsightState, fizzled } = spendInsight(
        insightState, actionId, scout,
        gameState.currentWeek, gameState.currentSeason, rng
      );

      const simulatedUnsignedYouth = weekSimulation?.youthVenueResults?.updatedUnsignedYouth;
      const players = buildInsightPlayerIndex(gameState, simulatedUnsignedYouth);
      const targetPlayerId = resolveInsightTargetPlayerId(activeSession);
      const leagueContext = resolveInsightLeagueContext(
        gameState,
        activeSession,
        players,
        targetPlayerId,
      );

      // Execute the action against complete session, geography, and league context.
      const context = {
        scout,
        session: activeSession,
        targetPlayerId, observationHistory,
        players,
        contacts: gameState.contacts,
        subRegionId: resolveInsightSubRegionId(
          gameState,
          activeSession,
          targetPlayerId,
        ),
        ...leagueContext,
        week: gameState.currentWeek,
        season: gameState.currentSeason,
      };
      const result = runtime().executeInsightAction(actionId, context, rng, fizzled);

      const applied = applyInsightActionResult({
        state: gameState,
        session: activeSession,
        context,
        result,
        insightState: newInsightState,
        simulatedUnsignedYouth,
      });
      const nextGameState = {
        ...applied.state,
        scout: {
          ...applied.state.scout,
          fatigue: Math.min(100, scout.fatigue + INSIGHT_FATIGUE_COST),
        },
      };
      const nextWeekSimulation = weekSimulation?.youthVenueResults
        && applied.simulatedUnsignedYouth
        ? {
            ...weekSimulation,
            youthVenueResults: {
              ...weekSimulation.youthVenueResults,
              updatedUnsignedYouth: applied.simulatedUnsignedYouth,
            },
          }
        : weekSimulation;

      set({
        gameState: nextGameState,
        weekSimulation: nextWeekSimulation,
        lastInsightResult: result,
      });
      queueGameplayAutosave(nextGameState, set);
      return true;
    },

    dismissInsightResult: () => {
      set({ lastInsightResult: null });
    },

    selectDialogueOption: (nodeId: string, optionId: string) => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState) return;

      const resumedSession = restoreInquiryDecisions(
        activeSession,
        activeSession.sourceContactId ? gameState.contacts[activeSession.sourceContactId] : undefined,
        gameState.scout?.unconnectedInquiries,
      );
      const selection = resolveDialogueOptionSelection(resumedSession, nodeId, optionId);
      if (!selection.applied || !selection.resolution) {
        if (resumedSession !== activeSession) {
          commitSessionUpdate(resumedSession, gameState);
        }
        return;
      }

      const sourceContactId = selection.resolution.sourceContactId;
      const sourceContact = sourceContactId
        ? gameState.contacts[sourceContactId]
        : undefined;
      const contacts = sourceContact
        ? {
            ...gameState.contacts,
            [sourceContact.id]: recordInquiryDecision(sourceContact, selection.session, selection.resolution),
          }
        : gameState.contacts;
      const scout = selection.resolution.reputationCost
        ? recordReputationChange(gameState.scout, { ...careerDate(gameState),
            id: `inquiry:${activeSession.id}:${nodeId}`, label: sourceContact ? `Inquiry with ${sourceContact.name}` : "Touchline inquiry",
          }, -selection.resolution.reputationCost)
        : gameState.scout;
      const updatedGameState = {
        ...gameState,
        contacts,
        scout: sourceContactId ? scout : {
          ...scout,
          unconnectedInquiries: {
            occurredAt: { week: activeSession.startedAtWeek, season: activeSession.startedAtSeason },
            resolutions: {
              ...(gameState.scout.unconnectedInquiries?.occurredAt.week === activeSession.startedAtWeek
                && gameState.scout.unconnectedInquiries.occurredAt.season === activeSession.startedAtSeason
                ? gameState.scout.unconnectedInquiries.resolutions : {}),
              [inquiryDecisionKey(activeSession, selection.resolution.phaseIndex, nodeId)]: selection.resolution,
            },
          },
        },
        activeObservationSession: selection.session,
      };

      commitSessionUpdate(selection.session, updatedGameState);
    },

    selectDataPoint: (pointId: string) => {
      const { activeSession, gameState } = get();
      if (!activeSession || !gameState) return;

      const selection = resolveDataPointSelection(activeSession, pointId);
      if (!selection.applied) return;

      commitSessionUpdate(selection.session, gameState);
    },

    selectStrategicChoice: (choiceId: string) => {
      const { activeSession, gameState } = get();
      if (!activeSession || activeSession.state !== "active" || activeSession.mode !== "quickInteraction") return;
      const rng = createRNG(
        `${gameState?.seed ?? activeSession.id}-quick-branch-${activeSession.id}`,
      );
      const updatedSession = runtime().resolveQuickInteractionChoice(activeSession, choiceId, rng);
      commitSessionUpdate(updatedSession, gameState);
    },
  };
}
