import type { EvidenceClassificationId } from "../core/types";
import type { ActionFamily, BodyPose, FilmRole, GroundPoint, RunTrack } from "./touchlineFilmTypes";

type EndPoint = FilmRole | GroundPoint;
export interface Pass {
  at: number;
  from: FilmRole;
  to: EndPoint;
  flight?: "high" | "header" | "throw" | "lowCross" | "shot" | "spill";
  catch?: "hands" | "head";
}
export interface Beat {
  at: number;
  role: FilmRole;
  pose: BodyPose;
  note: string;
  evidence: EvidenceClassificationId[];
}
interface Passage {
  origin: "centre" | "attackingGoal" | "ownGoal";
  tracks: Partial<Record<FilmRole, RunTrack>>;
  passes: Pass[];
  beats: Beat[];
}
const track = (x0: number,z0: number,x2: number,z2: number,x4: number,z4: number,
  x6: number,z6: number,x8: number,z8: number): RunTrack => [[x0,z0],[x2,z2],[x4,z4],[x6,z6],[x8,z8]];

const pass = (at: number, from: FilmRole, to: EndPoint, flight?: Pass["flight"], contact?: Pass["catch"]): Pass =>
  ({ at, from, to, flight, catch: contact });
const beat = (at: number, role: FilmRole, pose: BodyPose, note: string, ...evidence: EvidenceClassificationId[]): Beat =>
  ({ at, role, pose, note, evidence });

/** Metres relative to the centre spot or the selected goal. Three branches alter both the run and where the ball goes. */
const passages: Record<ActionFamily, (branch: number) => Passage> = {
  receiveUnderPressure(b) {
    return { origin: "centre", tracks: {
      passer: track(-11,5,-10,5,-8,5,-5,6,-4,7),
      runner: track(-2.7,-3.4,-1.2,-2.5,0,-2.1,b===0?4.6:1.2,b===0?-5.6:-1.5,b===0?8:2.2,b===0?-6.8:-2.4),
      marker: track(7,-4,4.6,-3.2,0.9,-2.3,b===0?-0.4:1.5,b===0?-1.1:-1.6,b===0?3.8:3,b===0?-4.8:-2),
      outlet: track(4,8,5,8,7,7,8,6,9,6),
    }, passes: [pass(2.25,"passer","runner"),pass(5.05,"runner",b===0?"outlet":b===1?"passer":"marker")],
      beats: [beat(1.45,"runner","scan","turns their head away from the approaching ball before the pass.","preReceiveDecision"),
        beat(3.7,"runner",b===0?"open":"jockey",b===0?"opens their hips and steps across the approaching defender.":"keeps their near shoulder between the ball and the defender.","pressureResponse")] };
  },
  decoyRun(b) {
    return { origin:"centre",tracks:{
      passer: track(-9,4,-7,3,-5,3,-2,4,0,4),
      runner: track(-1,1,1,-1,4,-5,7,-8,8,-9),
      outlet: track(-1,9,1,9,4,8,7,6,10,4),
      marker: track(3,1,4,0,5,b===0?-4:1,7,b===0?-7:3,8,b===0?-7:5),
    },passes:[pass(4.35,"passer",b===0?"outlet":b===1?"runner":"marker")],
      beats:[beat(3.1,"runner","run","accelerates diagonally through the inside channel as the ball stays with the passer.","offBallMovement","physicalExecution"),
        beat(5.75,"marker","jockey",b===0?"turns and tracks the inside runner.":"holds position in the outside passing lane.","offBallMovement")] };
  },
  delayTwoOnOne(b) {
    return {origin:"centre",tracks:{
      passer: track(-9,3,-6,3,-2,3,1,2,3,1),
      runner: track(-8,-5,-5,-6,-1,-7,3,-6,7,-5),
      marker: track(0,0,b===1?-2:2,0,b===1?-2:4,0,4,b===2?3:-1,6,-2),
      cover: track(-11,8,-7,7,-3,6,2,4,b===0?6:4,1),
    },passes:[pass(b===1?2.75:5.35,"passer",b===0?"cover":b===1?"runner":"outlet")],
      beats:[beat(2.15,"marker","jockey",b===1?"steps forward toward the ball carrier.":"backs up between the carrier and the outside runner.","offBallMovement"),
        beat(5.7,"cover","run","runs back on the ball side as the two attackers advance.","physicalExecution","offBallMovement")]};
  },
  supportAngle(b) {
    return {origin:"centre",tracks:{
      passer: track(-6,3,-6,2,-5,1,-3,2,-2,3),
      runner: track(1,0,0,-2,-1,-6,1,-8,4,-8),
      marker: track(-2,1,-3,2,-3,2,-3,1,-2,-1),
      outlet: track(6,3,7,4,8,4,8,5,9,5),
      cover: track(4,-1,3,-1,2,b===2?-5:-1,3,-2,4,-3),
    },passes:[pass(3.1,"passer",b===2?"cover":"runner"),...(b===2?[]:[pass(5.4,"runner",b===0?"outlet":"passer")])],
      beats:[beat(2.2,"runner","open","steps diagonally out from behind the nearest defender and turns toward the passer.","offBallMovement","preReceiveDecision")]};
  },
  pressEscape(b) {
    return {origin:"centre",tracks:{
      passer: track(-4,1,-3,0,-2,-1,b===0?2:-2,-4,3,-5),
      marker: track(4,3,1,2,-1,0,0,-1,1,-2),
      cover: track(2,-6,0,-5,-2,-2,0,-2,1,-3),
      runner: track(0,6,1,6,3,5,4,4,6,3),
      outlet: track(-9,-2,-9,-3,-8,-5,-7,-6,-7,-7),
    },passes:[pass(4.05,"passer",b===0?"runner":b===1?"outlet":"cover")],
      beats:[beat(2.9,"marker","jockey","closes from the ball carrier's right as another shirt approaches from the other side.","offBallMovement"),
        beat(3.7,"passer","open","turns with the ball between the two closing shirts.","pressureResponse","technicalExecution")]};
  },
  recoveryRun(b) {
    return {origin:"centre",tracks:{
      passer: track(-11,0,-9,0,-6,1,-3,2,0,2),
      runner: track(-3,4,0,4,5,3,9,3,12,2),
      marker: track(-10,5,-7,5,0,4,b===0?8:4,3,b===0?12:8,2),
      cover: track(8,-4,8,-4,9,-3,10,-2,12,0),
    },passes:[pass(2.15,"passer","runner"),pass(6.1,"runner",b===0?"marker":b===1?"outlet":"cover")],
      beats:[beat(4.65,"marker","run","sprints back along the runner's outside shoulder.","physicalExecution","offBallMovement")]};
  },
  farPostCover(b) {
    return {origin:"attackingGoal",tracks:{
      passer: track(-12,12,-10,12,-8,13,-6,12,-5,11),
      runner: track(-13,-2,-11,-3,-9,-5,-6,-6,-4,-6),
      outlet: track(-11,3,-9,4,-7,4,-6,4,-4,5),
      cover: track(-4,-2,-4,-3,-5,b===0?-4:-2,-5,b===0?-6:-1,-4,-4),
      keeper: track(-1,1,-1,1,-1,1,-1,-1,-1,-2),
    },passes:[pass(3.9,"passer",b===0?"cover":b===1?"runner":"keeper","high",b===2?"hands":"head"),
      ...(b===2?[]:[b===0?pass(5.8,"cover",[-15,-7],"header"):pass(5.8,"runner","keeper","header","hands")])],
      beats:[beat(3.15,"runner","run","curves toward the far side of the goal while the passer is still wide.","offBallMovement"),
        beat(4.6,"cover","jockey",b===0?"moves across the far-post runner's path.":"stays inside while the runner continues past the far shoulder.","offBallMovement")]};
  },
  looseBallRecovery(b) {
    return {origin:"centre",tracks:{
      passer: track(-6,1,-4,1,-1,2,1,2,2,1),
      runner: track(0,1,1,1,3,2,5,3,6,4),
      marker: track(8,-1,7,0,6,1,4,2,3,3),
      cover: track(7,7,7,6,6,5,5,4,4,3),
    },passes:[pass(1.45,"passer","runner"),pass(3.5,"runner",b===0?"runner":b===1?"marker":"cover","spill")],
      beats:[beat(4.5,"runner","run","chases the ball after it runs ahead of the first touch.","physicalExecution"),
        beat(4.85,"marker","run","steps toward the same loose ball from the other side.","offBallMovement")]};
  },
  cutbackFinish(b) {
    return {origin:"attackingGoal",tracks:{
      passer: track(-7,9,-5,10,-2,9,-1,8,-1,7),
      runner: track(-13,-1,-11,0,-9,1,-7,2,-6,1),
      marker: track(-6,5,-5,5,-4,5,-5,3,-6,2),
      keeper: track(-1,0,-1.2,0.6,-1.5,1.5,-1.6,0.1,-1,b===2?0.5:-2.4),
    },passes:[pass(3.65,"passer",b===2?"marker":"runner","lowCross"),...(b===2?[]:[pass(6.0,"runner",b===0?"keeper":[1,-4],"shot",b===0?"hands":undefined)])],
      beats:[beat(3.05,"runner","jockey","checks the forward run and lets the near-post defender go past.","offBallMovement","preReceiveDecision")]};
  },
  aerialDuel(b) {
    return {origin:"centre",tracks:{
      passer: track(-11,7,-11,7,-9,6,-7,5,-6,5),
      runner: track(-1,-3,1,-2,4,0,6,0,7,0),
      marker: track(6,-2,5,-1,4,0,5,0,5,1),
      outlet: track(9,4,10,5,11,5,11,4,12,4),
    },passes:[pass(2.5,"passer",b===1?"marker":"runner","high","head"),pass(4.6,b===1?"marker":"runner",b===0?"outlet":b===1?"cover":[8,2],"header")],
      beats:[beat(3.45,b===1?"runner":"marker","run","steps across toward the dropping ball alongside the other shirt.","offBallMovement","physicalExecution")]};
  },
  keeperLowCross(b) {
    return {origin:"attackingGoal",tracks:{
      passer: track(-10,13,-8,12,-6,12,-5,11,-4,10),
      runner: track(-10,2,-8,2,-6,1,-4,1,-3,0),
      cover: track(-6,-1,-5,-2,-4,-1,-3,-1,-2,0),
      keeper: track(-1,1,-1,1,-1.7,2,-2.7,2,-2,1),
    },passes:[pass(3.7,"passer","keeper","lowCross","hands"),...(b===0?[]:[pass(5.8,"keeper",b===1?"cover":"runner","spill")])],
      beats:[beat(3.35,"keeper","jockey","takes a short step across the goalmouth and squares up to the wide player.","offBallMovement")]};
  },
  keeperDistribution(b) {
    return {origin:"ownGoal",tracks:{
      keeper: track(1,0,2,1,3,1,4,0,4,0),
      passer: track(7,5,8,5,10,6,11,7,12,6),
      runner: track(11,-4,12,-5,13,-7,15,-8,17,-8),
      marker: track(12,1,9,1,6,1,5,2,6,1),
      outlet: track(17,2,18,1,20,-1,21,-2,23,-2),
    },passes:[pass(3.9,"keeper",b===0?"passer":b===1?"runner":"marker",b===1?"high":"throw")],
      beats:[beat(2.65,"keeper","scan","turns their head from the short outlet to the far side as the first presser closes.","preReceiveDecision"),
        beat(3.1,"marker","run","presses toward the goalkeeper and away from the near outlet.","offBallMovement")]};
  },
};
export const TOUCHLINE_FAMILIES = Object.keys(passages) as ActionFamily[];
export function getPassage(family: ActionFamily, branch: number): Passage {
  return passages[family](branch);
}
