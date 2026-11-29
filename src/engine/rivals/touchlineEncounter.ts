import { addGameWeeks } from "../core/gameDate";
import type { GameState, TouchlineDecision, UnsignedYouth } from "../core/types";
import type { ObservationSession } from "../observation/types";
import { buildSessionEvidenceCards } from "../scout/evidenceModel";
import { isOpeningDiscoverySession } from "../youth/openingCase";
import { getYouthRivalPressure, getYouthRivalPressureBand } from "./youthCompetition";

/** Only flagged, legible evidence can trigger a race to an introduction. */
export function findTouchlineEncounter(state: GameState, session: ObservationSession) {
  if (session.mode !== "fullObservation" || session.state !== "active" || session.touchlineDecision
      || isOpeningDiscoverySession(session) || session.currentPhaseIndex >= session.phases.length - 1
      || !session.flaggedMoments.length) return;
  const flagged = buildSessionEvidenceCards(session).filter(cue =>
    cue.phaseIndex === session.currentPhaseIndex && cue.clarity !== "glimpse" && cue.clarity !== "missed");
  if (!flagged.length) return;
  const ids = new Set(flagged.map(card => card.playerId));
  const youths = Object.values(state.unsignedYouth).filter(y => !y.placed && !y.retired && ids.has(y.player.id));
  let leader: { youth: UnsignedYouth; rivalId: string; rivalName: string; pressure: number } | undefined;
  for (const youth of youths) {
    if (youth.lastTouchlineDecision?.season === session.startedAtSeason && youth.lastTouchlineDecision.week === session.startedAtWeek) continue;
    for (const rival of Object.values(state.rivalScouts ?? {})) {
      if (rival.specialization !== "youth") continue;
      const pressure = getYouthRivalPressure(rival, youth);
      if (getYouthRivalPressureBand(pressure) === "watching") continue;
      if (!leader || pressure > leader.pressure || (pressure === leader.pressure && rival.id < leader.rivalId)) {
        leader = { youth, rivalId: rival.id, rivalName: rival.name, pressure };
      }
    }
  }
  return leader;
}

export function chooseTouchlineAction(state: GameState, session: ObservationSession, choice: TouchlineDecision["choice"]) {
  const encounter = findTouchlineEncounter(state, session);
  if (!encounter) return;
  const { youth, rivalId, rivalName } = encounter;
  const playerId = youth.player.id;
  const date = { season: session.startedAtSeason, week: session.startedAtWeek };
  const decision: TouchlineDecision = { ...date, playerId, rivalId, rivalName, choice, phaseIndex: session.currentPhaseIndex, sessionId: session.id };
  const rival = state.rivalScouts[rivalId];
  const progress = rival.scoutingProgress?.[playerId] ?? 0;
  const left = choice === "introduction";
  const id = `touchline:${session.id}:${playerId}`;
  const nextState: GameState = {
    ...state,
    unsignedYouth: { ...state.unsignedYouth, [youth.id]: { ...youth, lastTouchlineDecision: decision } },
    rivalScouts: { ...state.rivalScouts, [rivalId]: { ...rival, scoutingProgress: {
      ...rival.scoutingProgress, [playerId]: Math.min(5, Math.max(0, progress + (left ? -1 : 1))),
    } } },
    accessAgreements: left ? { ...state.accessAgreements, [id]: {
      id, scope: "playerEarlyAccess", status: "active", exclusive: false, confidential: true,
      grantor: { kind: "family", id: playerId }, beneficiary: { kind: "scout", id: state.scout.id },
      subject: { kind: "player", id: playerId }, createdAt: date, expiresAt: addGameWeeks(state.fixtures, date, 2),
    } } : state.accessAgreements,
    inbox: [...state.inbox, { id, ...date, type: "feedback", read: false, actionRequired: false,
      relatedId: playerId, relatedEntityType: "player",
      title: left ? "A touchline introduction" : "The rival moved first",
      body: left ? `You left the watch to meet ${youth.player.lastName}'s family ahead of ${rivalName}. You have a two-week introduction window and only the evidence already in your notebook.`
        : `${rivalName} reached ${youth.player.lastName}'s family while you stayed for another passage. Their interest advanced.`,
    }],
  };
  const nextSession: ObservationSession = left ? {
    ...session, touchlineDecision: decision, state: "reflection", phases: session.phases.slice(0, session.currentPhaseIndex + 1),
    cueReadings: session.cueReadings?.filter(c => c.phaseIndex <= session.currentPhaseIndex),
  } : { ...session, touchlineDecision: decision };
  return { state: nextState, session: nextSession };
}
