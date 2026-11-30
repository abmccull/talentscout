import type { GameState, ScoutSkill } from "../core/types";
import { playEyeTestClip, type EyeTestActor, type EyeTestClip, type EyeTestPossession } from "../observation/eyeTestPossessions";
import { createRNG } from "../rng";

export type PracticeTrack = "film" | "pathway" | "sources";
export interface PracticeCommitment { exerciseId: string; answer: number }
export interface PracticeExercise {
  id: string;
  track: PracticeTrack;
  prompt: string;
  question: string;
  options: readonly string[];
  answer: number;
  feedback: string;
  preview?: EyeTestPossession;
}

function trackFor(skill: ScoutSkill): PracticeTrack {
  if (skill === "potentialAssessment" || skill === "dataLiteracy") return "pathway";
  if (skill === "psychologicalRead") return "sources";
  return "film";
}

const caseFiles = {
  pathway: [
    ["A youth coach promises regular senior minutes. Two healthy senior players already start in that position.", "What would you check before backing the promise?", "How often a third player in this position actually plays", "The club’s trophy count", "Last season the reserve filled in for six minutes. A place on the bench alone tells you little about playing time."],
    ["A prospect has played 90 senior minutes after a season out. The report records a long injury.", "What can this season tell you about the scout’s forecast?", "An injury interrupted the opportunity to test it", "The player has reached their ceiling", "After recovering, the prospect made four appearances. Keep the original forecast open until there is a healthy stretch to review."],
    ["One club rotates its fullbacks. Another has a specialist fullback coach and one established starter who played almost every minute.", "Which fact would strengthen a forecast of early minutes?", "The number of league starts available behind that starter", "The senior team’s league position", "The understudy started once in each of the last two seasons. Coaching support and a route onto the pitch answer different questions."],
  ],
  sources: [
    ["An agent praises a midfielder’s response to pressure. An assistant sends a similar note after speaking to that agent.", "How many independent accounts are in the file?", "One", "Two", "Both accounts came from the same conversation. A separate watch under pressure would add a new source."],
    ["Your employee watched a match in person. A second employee sends commentary from the same replay.", "What would you still want before calling the trait repeatable?", "A separate match with the same kind of pressure", "A third description of the same move", "A second pair of eyes can help explain one move. Another match can test whether it happens again."],
    ["A coach reports that a player always takes the safe pass. On your own visit a forward run opens up only after the pass has gone.", "Can this passage independently support the coach’s claim?", "Leave it open until an option exists at release", "Count the later run as a missed option", "At the instant of release the runner was still marked. Compare the available options at the same moment next time."],
  ],
} as const;

const tapeActors: EyeTestActor[] = (["passer","runner","outlet","marker","cover"] as const).map((role,i) => ({
  id: `training-shirt-${i+1}`, name: `Shirt ${i+1}`, shirt: i+1,
  position: ["CM","CAM","LW","CB","RB"][i], side: i < 3 ? "dark" : "light", role, stride: 0,
}));
const tapePatterns = ["supportAngle","looseTouch","pressEscape","decoyRun","recoveryRun","lateCover"] as const;

/** A teaching example is a separate anonymous recording. It never enters a prospect dossier or report. */
export function nextPracticeExercise(state: Pick<GameState,"scout"|"seed">, skill: ScoutSkill): PracticeExercise | undefined {
  const track = trackFor(skill);
  const count = track === "film" ? tapePatterns.length : caseFiles[track].length;
  const ids = createRNG(`${state.seed}/training/${track}`).shuffle(Array.from({length:count}, (_,i) => i));
  const index = ids.find(i => !state.scout.development?.completedExercises?.includes(`${track}:${i}`));
  if (index === undefined) return;
  const id = `${track}:${index}`;
  if (track === "film") {
    const clip: EyeTestClip = { v: 1, id, minute: 0, pattern: tapePatterns[index], actors: tapeActors, mirrored: index % 2 === 0 };
    const { frames } = playEyeTestClip(clip);
    const owner = frames.findLast(frame => frame.ownerId)?.ownerId;
    const receiver = tapeActors.find(a => a.id === owner)!;
    const receivingIndex = frames.findLastIndex((frame,i) => i > 0 && frame.ownerId === receiver.id && frames[i-1]?.ownerId !== receiver.id);
    const before = Math.max(0, receivingIndex - 1);
    const outcomeFrame = receivingIndex > 0 ? frames[receivingIndex] : frames.at(-1)!;
    // Include a passing option and a defender so that a guess has visible context.
    const context = [tapeActors[0], tapeActors[1], tapeActors[2], tapeActors[3]].map(a => frames[before].facts[a.id].description).join(" ");
    return { id, track, preview: { clip, frames: frames.slice(0, before + 1) }, prompt: `Practice film · ${frames[before].seconds}s. ${context}`,
      question: "Which dark shirt will receive the next pass?",
      options: ["Shirt 1","Shirt 2","Shirt 3","Keep the question open"], answer: receiver.shirt - 1,
      feedback: outcomeFrame.facts[receiver.id].description };
  }
  const [prompt, question, correct, other, feedback] = caseFiles[track][index];
  const answer = index % 2;
  return { id, track, prompt, question, feedback, options: answer === 0 ? [correct, other] : [other, correct], answer };
}

export function validPracticeAnswer(exercise: PracticeExercise | undefined, commitment?: PracticeCommitment): boolean {
  return Boolean(exercise && commitment && exercise.id === commitment.exerciseId && Number.isInteger(commitment.answer)
    && commitment.answer >= 0 && commitment.answer < exercise.options.length);
}
