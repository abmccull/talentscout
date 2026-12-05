import type { Observation, Position } from "../core/types";
import type { EyeTestClip } from "./eyeTestPossessions";
import type { FilmEvent, PhysicalEyeTestClip } from "./touchlineFilmTypes";
import { questionRole, trialRoleQuestion } from "./trialRoleQuestions";
import { isMatchRolePassage, rolePassageAnswers } from "../match/rolePassages";

/** One played position has several jobs. Only an action answering this remit can settle it. */
export function witnessedTrialPassage(watch: Observation, position: Position) {
  const passage = watch.rolePassage;
  if (!isMatchRolePassage(passage) || (passage.fieldwork && passage.fieldwork.actorId !== watch.playerId)) return;
  return rolePassageAnswers(passage, trialRoleQuestion(position)) ? passage : undefined;
}

/** An attribute estimate alone cannot establish that the requested situation happened. */
const documentedCues: Record<Position, readonly RegExp[]> = {
  GK: [/cross|delivery/i, /claim|catch|gather|parr|glove|spill|drop|reach|miss/i],
  CB: [/runner|run behind/i, /line.{0,25}(step|push)|step.{0,20}(line|out)/i],
  LB: [/far.post|back.post/i, /cross|deliver|wing/i], RB: [/far.post|back.post/i, /cross|deliver|wing/i],
  CDM: [/central|centre|middle/i, /turnover|lost possession|loses possession|gave .*away/i],
  CM: [/turn/i, /outlet|release|pass/i, /pressure|closing|press/i],
  CAM: [/runner|run between/i, /between the lines|between lines/i],
  LW: [/pressure|closing|defender/i, /receive|receiv|first touch/i, /escape|past|away|lose|lost|tackled/i],
  RW: [/pressure|closing|defender/i, /receive|receiv|first touch/i, /escape|past|away|lose|lost|tackled/i],
  ST: [/marker|defender/i, /separat|breaks free|pulls away|lose|lost/i, /cross|deliver|before the (ball|pass)/i],
};

export function documentedRoleFlags(observation: Observation, question: string) {
  const position = questionRole(question);
  return position ? (observation.flaggedMoments ?? []).filter(flag =>
    documentedCues[position].every(test => test.test(flag.description))) : [];
}

export function documentedRoleAction(observation: Observation, question: string) {
  return documentedRoleFlags(observation, question)[0]?.description;
}

function sceneMatches(clip: PhysicalEyeTestClip, id: string, question: string, event: FilmEvent) {
  const position = questionRole(question);
  const actor = clip.actors.find(a => a.id === id && !a.contextual);
  if (!position || !actor || event.actorId !== id) return false;
  const { family } = clip;
  const role = actor.role;
  switch (position) {
    case "GK": return family === "keeperLowCross" && actor.position === "GK"
      && (event.kind === "catch" || event.kind === "dive" || event.capture === "save" || event.capture === "saveAttempt");
    case "LB": case "RB": return family === "farPostCover" && role === "cover" && event.kind === "jockey";
    case "RW": case "LW": return family === "receiveUnderPressure" && role === "runner" && event.kind === "run"
      && clip.ballTravel.some(b => b.toId === id && b.end < event.at);
    case "CM": return family === "pressEscape" && role === "passer" && event.kind === "kick" &&
      clip.events.some(e => e.actorId === id && e.at < event.at && e.kind === "open");
    case "ST": return family === "farPostCover" && role === "runner" && event.kind === "run"
      && event.classifications.includes("offBallMovement");
    default: return documentedCues[position].every(test => test.test(event.description));
  }
}

/** Read the retained recording for this exact fixture and shirt. No generated replay or future event is consulted. */
export function recordedRoleAction(clips: readonly EyeTestClip[] | undefined, playerId: string, question: string, atSeconds?: number) {
  if (!questionRole(question)) return;
  for (const clip of clips ?? []) {
    if (clip.v === 1) continue;
    const event = atSeconds === undefined
      ? clip.events.findLast(e => sceneMatches(clip, playerId, question, e))
      : clip.events.findLast(e => e.actorId === playerId && e.at <= atSeconds && atSeconds - e.at <= 1.95);
    if (event && sceneMatches(clip, playerId, question, event)) return { clipId: clip.id, detail: event.description };
  }
}
