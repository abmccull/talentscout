import { evidenceTime } from "./touchlineMotion";
import type { EyeTestMark, EyeTestMarkInput } from "../core/types";
import type { ObservationSession, SessionFlaggedMoment } from "./types";
import { captureEyeTestClip, resolveEyeTestFact } from "./eyeTestPossessions";
import { WATCH_QUESTIONS } from "./footballCase";
import {
  EYE_TEST_CONFIDENCE as CONFIDENCE,
  EYE_TEST_SKILLS as SKILLS,
  eyeTestCard,
  eyeTestMarkAt,
  eyeTestPractice,
  hasEyeTestObservation,
  hasRecordedFilmSource,
  markDomain,
  practicedEyeTestRead,
  skillForEyeTestMark,
} from "./eyeTestNotebookCore";

export {
  eyeTestCard,
  eyeTestMarkAt,
  eyeTestPractice,
  hasEyeTestObservation,
  hasRecordedFilmSource,
  markDomain,
  practicedEyeTestRead,
  skillForEyeTestMark,
};

/** Apply an explicit mark only to a real frame of the possession the scout is viewing. */
export function recordEyeTestMark(session: ObservationSession, input: EyeTestMarkInput): ObservationSession {
  if (session.eyeTestVersion !== 1 || session.state !== "active" || !input
    || !Number.isInteger(input.phaseIndex) || input.phaseIndex !== session.currentPhaseIndex
    || !Number.isInteger(input.frameIndex) || !Object.hasOwn(SKILLS, input.interpretation)
    || !Object.hasOwn(CONFIDENCE, input.confidence) || typeof input.nextTest !== "string"
    || !["promising", "concerning", "interesting", "needs_more_data"].includes(input.reaction)
  ) return session;
  if (input.note !== undefined && typeof input.note !== "string") return session;
  const clip = captureEyeTestClip(session, input.phaseIndex);
  if (!clip) return session;
  if (input.hypothesis && (clip.v !== 3 || clip.observationRevision !== 3
    || !Object.hasOwn(WATCH_QUESTIONS, input.hypothesis.question) || typeof input.hypothesis.prediction !== "string")) return session;
  if (input.comparedPrediction !== undefined && (!session.eyeTestFollowUp?.hypothesis
    || session.eyeTestFollowUp.playerId !== input.playerId
    || !["held", "changed", "uncertain"].includes(input.comparedPrediction))) return session;
  if (input.cameraTargetId != null && !clip.actors.some(actor => actor.id === input.cameraTargetId)) return session;
  const cameraAngle = input.cameraAngle ?? session.eyeTestFollowUp?.viewpoint;
  if (cameraAngle !== undefined && !["touchline", "goalEnd", "wide", "tactical"].includes(cameraAngle)) return session;
  const time = input.atSeconds;
  if (time !== undefined && (clip.v === 1 || !Number.isFinite(time) || time < 0 || time > clip.duration)) return session;
  const atSeconds = time === undefined ? undefined : evidenceTime(time, clip.v === 3);
  if (atSeconds !== undefined && Math.floor(atSeconds / 2) !== input.frameIndex) return session;
  const fact = resolveEyeTestFact(session, input.phaseIndex, input.frameIndex, input.playerId, atSeconds);
  if (!fact || fact.id !== input.factId) return session;
  const contextual = clip.actors.find((actor) => actor.id === input.playerId)?.contextual;
  if (contextual && (input.hypothesis || input.comparedPrediction)) return session;
  if (!contextual && !session.players.some((player) => player.playerId === input.playerId)) return session;
  const existing = eyeTestMarkAt(session.eyeTestMarks, clip, input.playerId, atSeconds, input.frameIndex);
  const legacyId = clip.v === 1 ? `mark:${session.id}:${input.phaseIndex}:${input.playerId}` : `mark:${clip.id}:${input.playerId}`;
  const tick = Math.round((atSeconds ?? input.frameIndex * 2) * 20);
  const mark: EyeTestMark = {
    id: existing?.id ?? (clip.v === 3 ? `${legacyId}:t${tick}` : legacyId), clipId: clip.id,
    playerId: input.playerId, phaseIndex: input.phaseIndex, frameIndex: input.frameIndex,
    ...(atSeconds !== undefined && { atSeconds }),
    ...(clip.v !== 1 && cameraAngle && { cameraAngle }),
    ...(clip.v !== 1 && input.cameraTargetId !== undefined && { cameraTargetId: input.cameraTargetId }),
    ...(contextual ? { contextual: true } : {}), factId: fact.id, description: fact.description, supported: [...fact.classifications],
    confidence: input.confidence, reaction: input.reaction, interpretation: input.interpretation,
    ...(input.hypothesis && { hypothesis: { question: input.hypothesis.question, prediction: input.hypothesis.prediction.trim().slice(0, 240) } }),
    ...(input.comparedPrediction && { comparedPrediction: input.comparedPrediction }),
    nextTest: input.nextTest.trim().slice(0, 300), note: input.note?.trim().slice(0, 500) || undefined,
  };
  const marks = [...(session.eyeTestMarks ?? []).filter((old) => old.id !== mark.id), mark];
  const identified = marks.filter((item) => !item.contextual);
  const cards = identified.map((item) => eyeTestCard(session, item));
  const flags: SessionFlaggedMoment[] = identified.map((item) => ({
    id: item.id, phaseIndex: item.phaseIndex, minute: session.phases[item.phaseIndex].minute,
    reaction: item.reaction, note: item.note,
    moment: { id: item.id, playerId: item.playerId, momentType: markDomain(item), quality: 5,
      attributesHinted: [], description: item.description, vagueDescription: item.description, isStandout: false,
      pressureContext: item.supported.includes("pressureResponse") },
  }));
  // Recompute this phase's earned insight when a scout edits or retracts the read.
  const awarded = new Set(session.eyeTestInsightPhases ?? session.eyeTestMarks?.filter(item => !item.contextual).map(item => item.phaseIndex));
  const previousAward = awarded.has(input.phaseIndex);
  const currentAward = marks.some(item => item.phaseIndex === input.phaseIndex && hasEyeTestObservation(item));
  if (currentAward) awarded.add(input.phaseIndex);
  else awarded.delete(input.phaseIndex);
  const insightChange = 5 * (Number(currentAward) - Number(previousAward));
  return { ...session, eyeTestMarks: marks, eyeTestInsightPhases: [...awarded], cueReadings: cards, flaggedMoments: flags,
    insightPointsEarned: Math.max(0, session.insightPointsEarned + insightChange),
    evidenceDecisions: Object.fromEntries(cards.map((card) => [card.id, { cueId: card.id, classification: card.classification }])) };
}
