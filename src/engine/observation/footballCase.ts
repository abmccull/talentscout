import type { EyeTestMark, WatchHypothesis } from "../core/types";
import type { EyeTestClip } from "./eyeTestPossessions";
import type { ActionFamily, BodyPose, FilmRole } from "./touchlineFilmTypes";

export const WATCH_QUESTIONS = {
  receivingSpace: "Did the receiver make space, or did the marker give them time?",
  defensiveLane: "Did the defender follow the runner or protect the passing lane?",
  looseTouch: "After the loose touch, who could reach the ball first?",
  supportOutlet: "What did the supporting player do to offer a passing lane?",
  pressExit: "Where did the ball carrier turn when the pressure arrived?",
  keeperRelease: "Which outlet did the keeper use and how much time was available?",
  keeperPosition: "Where was the keeper set when the delivery came in?",
  recoveryCover: "Which space did the recovering defender protect?",
  aerialContact: "Who got to the delivery and where did their contact send it?",
  cutbackTiming: "When did the runner change pace in relation to the defender?",
} satisfies Record<WatchHypothesis["question"], string>;

interface WitnessedCue {
  family: ActionFamily;
  role: FilmRole | "either";
  kinds: BodyPose[];
}

const cues: Record<Exclude<WatchHypothesis["question"], "receivingSpace">, WitnessedCue[]> = {
  defensiveLane: [
    { family: "decoyRun", role: "marker", kinds: ["jockey"] },
    { family: "delayTwoOnOne", role: "marker", kinds: ["jockey"] },
    { family: "farPostCover", role: "cover", kinds: ["jockey"] },
  ],
  looseTouch: [{ family: "looseBallRecovery", role: "runner", kinds: ["run"] }],
  supportOutlet: [{ family: "supportAngle", role: "runner", kinds: ["open"] }],
  pressExit: [{ family: "pressEscape", role: "passer", kinds: ["open"] }],
  keeperRelease: [{ family: "keeperDistribution", role: "keeper", kinds: ["kick", "throw"] }],
  keeperPosition: [{ family: "keeperLowCross", role: "keeper", kinds: ["jockey"] }],
  recoveryCover: [{ family: "recoveryRun", role: "marker", kinds: ["run"] }],
  aerialContact: [{ family: "aerialDuel", role: "either", kinds: ["header"] }],
  cutbackTiming: [{ family: "cutbackFinish", role: "runner", kinds: ["jockey"] }],
};

/** A claim can only be compared with a cue already witnessed on the bookmarked shirt. */
export function sawWatchQuestion(question: WatchHypothesis["question"], film: EyeTestClip | undefined,
  mark: Pick<EyeTestMark, "clipId" | "playerId" | "atSeconds" | "frameIndex">) {
  if (!film || film.v !== 3 || film.id !== mark.clipId) return false;
  const instant = mark.atSeconds ?? mark.frameIndex * 2;
  const reception = film.pressureReception;
  if (question === "receivingSpace") {
    return reception?.receiverId === mark.playerId && instant >= reception.at;
  }
  if (question === "looseTouch" && reception?.outcome === "heavy") {
    return reception.receiverId === mark.playerId && instant >= reception.at;
  }
  const actor = film.actors.find(shirt => shirt.id === mark.playerId);
  if (!actor) return false;
  const role = actor.position === "GK" ? "keeper" : actor.role;
  return (cues[question] ?? []).some(cue => cue.family === film.family
    && (cue.role === "either" || cue.role === role)
    && film.events.some(event => event.actorId === actor.id && event.at <= instant && cue.kinds.includes(event.kind)));
}
