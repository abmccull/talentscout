import type { EyeTestMark, WatchHypothesis } from "../core/types";
import type { EyeTestClip } from "./eyeTestPossessions";

export const WATCH_QUESTIONS = {
  receivingSpace: "Did the receiver make space, or did the marker give them time?",
  defensiveLane: "Did the defender follow the runner or protect the passing lane?",
  looseTouch: "After the loose touch, who could reach the ball first?",
} satisfies Record<WatchHypothesis["question"], string>;

/** A claim can only be compared with a cue already witnessed on the bookmarked shirt. */
export function sawWatchQuestion(question: WatchHypothesis["question"], film: EyeTestClip | undefined, mark: EyeTestMark) {
  if (!film || film.v !== 3 || film.id !== mark.clipId) return false;
  const instant = mark.atSeconds ?? mark.frameIndex * 2;
  const reception = film.pressureReception;
  if (question === "receivingSpace") {
    return reception?.receiverId === mark.playerId && instant >= reception.at;
  }
  if (question === "looseTouch" && reception?.outcome === "heavy") {
    return reception.receiverId === mark.playerId && instant >= reception.at;
  }
  const defending = question === "defensiveLane";
  if (film.family !== (defending ? "decoyRun" : "looseBallRecovery")) return false;
  const actor = film.actors.find(shirt => shirt.id === mark.playerId);
  if (actor?.role !== (defending ? "marker" : "runner")) return false;
  return film.events.some(event => event.actorId === mark.playerId &&
    event.kind === (defending ? "jockey" : "run") && event.at <= instant);
}
