import { fieldworkWritesEnabled } from "@/lib/fieldworkRollout";
import type { GameState, ScoutDevelopmentLesson, ScoutSkill } from "../core/types";
import { createTrainingFilm, eyeTestFrameAt, playEyeTestClip, type EyeTestActor, type EyeTestClip, type EyeTestPossession } from "../observation/eyeTestPossessions";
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
  resolution?: ScoutDevelopmentLesson["practiceFilm"];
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

/** Finish the same question if an older save already booked a v1 training tape. */
function legacyExercise(state: Pick<GameState,"scout"|"seed">, skill: ScoutSkill, wanted?: string): PracticeExercise | undefined {
  const track = trackFor(skill);
  const count = track === "film" ? tapePatterns.length : caseFiles[track].length;
  const ids = createRNG(`${state.seed}/training/${track}`).shuffle(Array.from({length:count}, (_,i) => i));
  const index = ids.find(i => (!wanted || wanted === track + ":" + i) && !state.scout.development?.completedExercises?.includes(`${track}:${i}`));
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

/** A held-out match with anonymous shirts is available as optional study. Its frames cannot enter the field notebook. */
type PracticeCareer = Pick<GameState, "scout" | "seed" | "observationRecordingVersion">;

// This curriculum is separate from live matches. Its anonymous examples cannot
// identify a real lead. Legacy exercise IDs still settle on the original recording.
const fieldStudies = [
  ["A keeper clears a through ball outside the box. The striker is slow getting around the centre-back.", "What would test the timing?", "A similar pass with a quicker runner", "Another clean sheet", "An uncontested catch", "The next runner reaches the ball first. The distance to the challenger changes how much the clearance tells you."],
  ["The last defender delays two attackers. A recovering midfielder closes the passing lane before either attacker reaches the box.", "Who merits a second look?", "The defender and the recovering midfielder", "Only the defender who made the tackle", "Only the attacker who lost the ball", "The recovery closed the pass. The defender's delay bought the time for it."],
  ["A left-back runs beyond the winger and receives unmarked. The next winger prefers to stay on the touchline.", "What would you watch on the next run?", "Whether the fullback delays when the lane is already occupied", "How many crosses the fullback attempted", "Whether the fullback repeats the sprint", "The fullback stays behind the ball on the next attack. The winger now has space to take on the defender."],
  ["A right-back follows a far-post runner and heads clear. The winger who crossed had to take an extra touch.", "What would make a stronger test?", "An early delivery with the runner still behind the fullback", "A taller opponent at a corner", "Another clearance from a stationary ball", "On the early delivery the fullback turns late. Time on the ball helped explain the first clearance."],
  ["Two forwards screen the holding midfielder. The centre-backs pass wide three times.", "What can you file about receiving under pressure?", "The passing lane was screened. The reception remains untested.", "Three failed receptions", "Strong evidence the midfielder avoids the ball", "A separate view shows the midfielder moving twice to escape the screen. No pass reached them."],
  ["The eight takes a second touch before switching play. The far winger receives free after the defence has shifted towards the ball.", "Which change would expose the cost of waiting?", "A far winger already behind their defender when the eight receives", "Another opponent who retreats immediately", "A more powerful pass down the same lane", "The far defender recovers while the eight delays. Timing that drew a marker in one match cost space in the other."],
  ["The ten drifts towards the touchline. A defender follows and a teammate runs through the space inside.", "Which view would separate the explanations?", "The defender's movement before the teammate runs", "The final shot alone", "The ten's touches after the shot", "The defender leaves before the ball is passed. That movement supports a decoy contribution."],
  ["A winger cuts inside as a fullback overlaps. Two defenders close and the winger's shot is blocked.", "What would you revisit?", "Whether the overlapping pass was open at the moment of choice", "The shooter's goals last month", "Which player took more touches", "The second defender initially blocks the passing lane. The fullback only appears free after the shot."],
  ["A winger curves a press towards the outside centre-back. The opposing fullback comes inside to receive.", "Whose movement helps explain the escape?", "The fullback moving inside the winger's pressing line", "The player waiting at the far post", "The goalkeeper after the pass", "The winger closed the outside route used earlier. The changed outlet made the same run less effective."],
  ["A centre-forward loses the first header. A teammate gathers the second ball facing goal.", "What can a scout check before crediting the striker?", "Where support started and where the contested ball fell", "The striker's number of goals", "The final score", "Support had already moved into the landing area. Keep the contest and the recovery as separate facts."],
  ["An academy player releases the ball quickly in four repetitions against the same pressure.", "Which client question is still open?", "Whether the player recognises a different press in competition", "Whether those four releases occurred", "Whether the teammate was present", "The drill establishes repeated execution under a known cue. The next competitive opponent waits instead of jumping."],
  ["On a small court a pivot holds up a pass. A teammate runs beyond and receives the return.", "What changes when the same player rotates out of the middle?", "Watch whether the player recognises an opportunity to make the supporting run", "Assume the player will always serve as a pivot", "Transfer the same match rating to centre-back", "On the rotation the player runs after releasing and opens a lane for somebody else. The two jobs give different evidence."],
] as const;

function fieldStudy(state: PracticeCareer, wanted?: string): PracticeExercise | undefined {
  const indices = createRNG(state.seed + "/field-study/v1").shuffle(fieldStudies.map((_, i) => i));
  const done = state.scout.development?.completedExercises ?? [];
  const index = indices.find(i => !done.includes("field-study:1:" + i) && (!wanted || wanted === "field-study:1:" + i));
  if (index === undefined) return;
  const id = "field-study:1:" + index;
  const [prompt, question, supported, alternative, unrelated, feedback] = fieldStudies[index];
  const options = createRNG(state.seed + "/" + id).shuffle([supported, alternative, unrelated]);
  return { id, track: "film", prompt, question, options, answer: options.indexOf(supported), feedback };
}

export function nextPracticeExercise(state: PracticeCareer, skill: ScoutSkill): PracticeExercise | undefined {
  if (trackFor(skill) !== "film") return legacyExercise(state, skill);
  // Routine study stays available while the compiler is paused. Already booked cases settle by ID below.
  return fieldworkWritesEnabled() ? fieldStudy(state) : undefined;
}

function nextFilmExercise(state: PracticeCareer, version: 2 | 3, wanted: string): PracticeExercise | undefined {
  const completed = new Set(state.scout.development?.completedExercises ?? []);
  // The twelve football questions are the same curriculum across recorder versions.
  const sequence = createRNG(`${state.seed}/training/v2`).shuffle(Array.from({ length: 12 }, (_, i) => i));
  const index = sequence.find(i => wanted === "film:v" + version + ":" + i && !completed.has(`film:v2:${i}`) && !completed.has(`film:v3:${i}`));
  if (index === undefined) return;
  const id = `film:v${version}:${index}`;
  const clip = createTrainingFilm(state.seed, index, version);
  const film = playEyeTestClip(clip);
  const { frames } = film;
  const bib = (actor: EyeTestActor) => `${actor.side === "dark" ? "Dark" : "Light"} shirt ${actor.shirt}`;
  const random = createRNG(clip.id + "/options");
  // Some lessons follow the runner, defender or keeper while the ball is elsewhere.
  const offBall = index % 2 === 1 && clip.events.find(event => event.at >= 3 &&
    ["jockey", "run", "open", "scan", "catch", "dive", "header"].includes(event.kind));
  if (offBall) {
    // A V3 witness floors to a 50 ms notebook tick. Resolve after the visible cue.
    const outcome = eyeTestFrameAt(film, version === 3 ? Math.ceil(offBall.at * 20) / 20 : offBall.at);
    const subject = clip.actors.find(actor => actor.id === offBall.actorId)!;
    const descriptions = {
      run: "makes the run", open: "opens their body", scan: "checks over their shoulder", jockey: "changes their defensive stance",
      header: "meets the ball in the air", dive: "goes to ground", catch: "meets the ball with both hands",
    };
    const action = descriptions[offBall.kind as keyof typeof descriptions];
    const preview = frames.filter(frame => frame.seconds < outcome.seconds - 0.5);
    const peers = clip.actors.filter(actor => actor.id !== subject.id && actor.side === subject.side);
    const options = random.shuffle([bib(subject), ...random.shuffle(peers).slice(0, 2).map(bib)]);
    return {
      id, track: "film", preview: { clip, frames: preview },
      resolution: { clip, actorId: subject.id, seconds: outcome.seconds }, options, answer: options.indexOf(bib(subject)),
      prompt: `The film pauses at ${preview.at(-1)!.seconds}s. Follow the shape of the ${subject.side} shirts.`,
      question: `Which ${subject.side} shirt ${action} at ${outcome.seconds}s?`,
      feedback: `At ${outcome.seconds}s, ${bib(subject).toLowerCase()} ${offBall.description}`,
    };
  }
  // Ask about the next observable touch. If possession never changes, a continuation is a valid answer.
  const receiptIndex = frames.findIndex((frame,i) => i >= 2 && frame.ownerId && frame.ownerId !== frames[i-1].ownerId);
  const outcomeIndex = receiptIndex >= 2 ? receiptIndex : frames.length - 1;
  const outcome = frames[outcomeIndex];
  const before = frames[outcomeIndex - 1];
  const closest = [...clip.actors].sort((a, b) => {
    const distance = (id: string) => Math.hypot((outcome.positions[id][0] - outcome.ball[0]) * clip.ground.lengthM,
      (outcome.positions[id][1] - outcome.ball[1]) * clip.ground.widthM);
    return distance(a.id) - distance(b.id);
  });
  const owner = closest.find(actor => actor.id === outcome.ownerId);
  const options = random.shuffle([
    ...(owner ? [owner] : []), ...closest.filter(actor => actor.id !== owner?.id).slice(0, owner ? 2 : 3),
  ].map(bib));
  options.push("The ball is still free");
  return {
    id, track: "film", preview: { clip, frames: frames.slice(0, outcomeIndex) },
    resolution: { clip, actorId: owner?.id ?? closest[0].id, seconds: outcome.seconds },
    prompt: `Watch through ${before.seconds}s. Follow the nearest defender and the first available passing option.`,
    question: `Who will have the ball at ${outcome.seconds}s?`, options, answer: owner ? options.indexOf(bib(owner)) : options.length - 1,
    feedback: owner ? `At ${outcome.seconds}s, ${bib(owner).toLowerCase()} has the ball. ${outcome.facts[owner.id].description}`
      : `At ${outcome.seconds}s the ball is free. ${outcome.facts[closest[0].id].description}`,
  };
}

export function exerciseAtSettlement(state: PracticeCareer, skill: ScoutSkill, id: string) {
  if (trackFor(skill) === "film" && id.startsWith("field-study:1:")) return fieldStudy(state, id);
  if (trackFor(skill) !== "film" || /^film:[0-5]$/.test(id)) return legacyExercise(state, skill, id);
  const booked = /^film:v([23]):(?:[0-9]|1[01])$/.exec(id);
  if (booked) return nextFilmExercise(state, booked[1] === "3" ? 3 : 2, id);
}

export function validPracticeAnswer(exercise: PracticeExercise | undefined, commitment?: PracticeCommitment): boolean {
  return Boolean(exercise && commitment && exercise.id === commitment.exerciseId && Number.isInteger(commitment.answer)
    && commitment.answer >= 0 && commitment.answer < exercise.options.length);
}
