import type { EvidenceClassificationId } from "../core/types";
import type { ActionFamily, BodyPose, FilmRole, GroundPoint, RunTrack } from "./touchlineFilmTypes";
import { pressureReceptionSupport } from "./pressureReceptionSupport";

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
    // All three players check to the same pass. The first touch changes the next running lane.
    const support = pressureReceptionSupport(b);
    const runner: RunTrack = b === 0
      ? [[2,-5],[0,-4],[-1,-3],[1.5,-6.2],[6.7,-9],[12,-8],[16,-6],[19,-4],[20,-3]]
      : b === 1
        ? [[2,-5],[0,-4],[-1,-3],[-1.8,-3.8],[1,-5.4],[5,-5.7],[9,-4.6],[13,-3],[16,-3]]
        : [[2,-5],[0,-4],[-1,-3],[-0.7,-2.4],[-2.2,-0.2],[-5.7,1],[-9.3,3],[-13,3.8],[-16,3.5]];
    const marker: RunTrack = b === 0
      ? [[9,-0.5],[4.7,-1.4],[0.45,-2.05],[-2.6,-2.45],[0.6,-4.4],[5.6,-6.8],[10.5,-6.8],[15,-5.3],[17.5,-4.2]]
      : b === 1
        ? [[9,-0.5],[4.7,-1.4],[0.45,-2.05],[-0.65,-2.9],[2.1,-4.2],[6.3,-4.1],[10.5,-3.2],[14,-1.5],[17,-1.5]]
        : [[9,-0.5],[4.7,-1.4],[0.45,-2.05],[1.05,0.35],[-3.7,1],[-7.7,2.8],[-9.9,4.8],[-13.4,6],[-17.7,5.9]];
    return { origin: "centre", tracks: {
      ...support.tracks,
      runner, marker,
    }, passes: [pass(0.88,"passer","runner"),
        b===2 ? pass(2,"runner","marker","spill") : pass(b===0?3.1:2.65,"runner",b===0?"outlet":"passer"),
        pass(b===0?4.78:b===1?3.72:4.15,b===0?"outlet":b===1?"passer":"marker",b===2?"cover":"runner"),
        pass(b===0?6.63:b===1?5.92:6.38,b===2?"cover":"runner",b===0?"passer":b===1?"outlet":"marker")],
      beats: [beat(0.45,"runner","scan","turns their head away from the approaching ball before the pass.","preReceiveDecision"),
        beat(2.45,"marker","jockey",b===0?"continues toward the spot the receiver has left.":b===1?"stays close behind the receiver as the ball comes back.":"steps across to the ball rolling away from the receiver.","pressureResponse"),
        beat(3.33,"runner","run",b===0?"pushes off into the channel beyond the first defender.":b===1?"peels away after returning the ball toward the original passer.":"turns and pursues the opponent who has taken the loose ball.","offBallMovement","physicalExecution"),
        ...support.beats] };
  },
  decoyRun(b) {
    return { origin:"centre",tracks:{
      passer: track(-13,5,-7,3,-3,4,3,4,8,5),
      runner: track(-5,2,2,-1,12,-9,17,-10,22,-7),
      outlet: track(-5,10,1,10,7,7,14,5,20,3),
      marker: track(3,1,5,0,b===0?12:7,b===0?-6:3,15,b===0?-8:4,19,b===0?-6:5),
    },passes:[pass(2.26,"passer",b===0?"outlet":b===1?"runner":"marker"),
        pass(4.52,b===0?"outlet":b===1?"runner":"marker",b===2?"cover":"passer"),
        pass(6.35,b===2?"cover":"passer",b===2?"marker":b===0?"runner":"outlet")],
      beats:[beat(1.38,"runner","run","accelerates diagonally through the inside channel as the ball stays with the passer.","offBallMovement","physicalExecution"),
        beat(3.45,"marker","jockey",b===0?"turns and tracks the inside runner.":"holds position in the outside passing lane.","offBallMovement")] };
  },
  delayTwoOnOne(b) {
    return {origin:"centre",tracks:{
      passer: track(-12,3,-4,3,3,3,9,3,13,1),
      runner: track(-10,-5,-2,-6,7,-9,14,-7,19,-5),
      marker: track(0,0,b===1?-2:3,0,b===1?2:7,0,9,b===2?3:-1,14,-2),
      cover: track(-12,8,-4,7,4,4,10,2,15,1),
    },passes:[pass(b===1?1.76:3.18,"passer",b===0?"cover":b===1?"runner":"outlet"),
        pass(5,b===0?"cover":b===1?"runner":"outlet",b===0?"marker":"passer"),
        pass(6.56,b===0?"marker":"passer",b===0?"cover":b===1?"outlet":"runner")],
      beats:[beat(1.05,"marker","jockey",b===1?"steps forward toward the ball carrier.":"backs up between the carrier and the outside runner.","offBallMovement"),
        beat(2.4,"cover","run","runs back on the ball side as the two attackers advance.","physicalExecution","offBallMovement")]};
  },
  supportAngle(b) {
    return {origin:"centre",tracks:{
      passer: track(-9,4,-6,2,-1,2,5,4,9,4),
      runner: track(2,1,-1,-6,3,-9,9,-8,15,-5),
      marker: track(-2,1,-4,2,0,2,5,2,9,-1),
      outlet: track(5,4,7,6,10,6,15,4,19,3),
      cover: track(5,-1,1,b===2?-4:-1,3,b===2?-6:-1,7,-4,12,-3),
    },passes:[pass(1.47,"passer",b===2?"cover":"runner"),
        pass(3.29,b===2?"cover":"runner",b===0?"outlet":b===1?"passer":"marker"),
        pass(5.53,b===0?"outlet":b===1?"passer":"marker",b===2?"cover":"runner")],
      beats:[beat(0.92,"runner","open","steps diagonally out from behind the nearest defender and turns toward the passer.","offBallMovement","preReceiveDecision")]};
  },
  pressEscape(b) {
    return {origin:"centre",tracks:{
      passer: track(-7,3,-2,0,b===0?4:1,-4,8,-5,14,-3),
      marker: track(7,5,0,2,1,-1,6,-2,10,-2),
      cover: track(4,-9,0,-4,-1,-2,4,-3,9,-4),
      runner: track(-2,7,4,6,9,5,14,4,18,2),
      outlet: track(-10,-2,-8,-4,-5,-7,1,-6,7,-4),
    },passes:[pass(2.35,"passer",b===0?"runner":b===1?"outlet":"cover"),
        pass(4.3,b===0?"runner":b===1?"outlet":"cover",b===2?"marker":"passer"),
        pass(6.3,b===2?"marker":"passer",b===2?"cover":b===0?"outlet":"runner")],
      beats:[beat(1.08,"marker","jockey","closes from the ball carrier's right as another shirt approaches from the other side.","offBallMovement"),
        beat(1.76,"passer","open","turns with the ball between the two closing shirts.","pressureResponse","technicalExecution")]};
  },
  recoveryRun(b) {
    return {origin:"centre",tracks:{
      passer: track(-15,0,-9,0,-3,1,2,2,6,2),
      runner: track(-6,4,0,4,10,3,17,3,22,2),
      marker: track(-13,6,-7,5,6,4,b===0?17:12,3,b===0?22:18,2),
      cover: track(9,-6,11,-5,15,-3,17,-1,21,0),
    },passes:[pass(0.96,"passer","runner"),pass(4.72,"runner",b===0?"marker":b===1?"outlet":"cover"),
        pass(6.55,b===0?"marker":b===1?"outlet":"cover",b===0?"cover":b===1?"passer":"marker")],
      beats:[beat(2.98,"marker","run","sprints back along the runner's outside shoulder.","physicalExecution","offBallMovement")]};
  },
  farPostCover(b) {
    return {origin:"attackingGoal",tracks:{
      passer: track(-18,11,-10,13,-5,13,-2,11,-4,9),
      runner: track(-20,-1,-14,-2,-7,-6,-3,-7,-4,-5),
      outlet: track(-18,4,-12,5,-6,5,-3,3,-5,3),
      cover: track(-8,-2,-5,-3,-5,b===0?-6:-2,-3,b===0?-7:-1,-4,-4),
      keeper: track(-1,1,-1,1,-1,1,-1,-1,-1,-2),
    },passes:[pass(1.06,"outlet","passer"),pass(2.86,"passer",b===0?"cover":b===1?"runner":"keeper","high",b===2?"hands":"head"),
      ...(b===0?[pass(4.8,"cover","marker","header"),pass(6.42,"marker","cover")]:
        b===1?[pass(4.8,"runner","keeper","header","hands"),pass(6.31,"keeper","cover","throw")]:
        [pass(5.95,"keeper","cover","throw")])],
      beats:[beat(2.05,"runner","run","curves toward the far side of the goal while the passer is still wide.","offBallMovement"),
        beat(3.58,"cover","jockey",b===0?"moves across the far-post runner's path.":"stays inside while the runner continues past the far shoulder.","offBallMovement")]};
  },
  looseBallRecovery(b) {
    return {origin:"centre",tracks:{
      passer: track(-10,0,-4,1,2,3,6,4,10,4),
      runner: track(-2,1,2,1,9,4,13,4,15,2),
      marker: track(14,-2,10,-1,8,3,11,3,13,2),
      cover: track(15,7,12,6,9,5,11,5,14,5),
    },passes:[pass(0.92,"passer","runner"),pass(2.65,"runner",b===0?"runner":b===1?"marker":"cover","spill"),
        ...(b===2?[]:[pass(5.76,b===0?"runner":"marker",b===0?"passer":"cover")])],
      beats:[beat(3.36,"runner","run","chases the ball after it runs ahead of the first touch.","physicalExecution"),
        beat(3.65,"marker","run","steps toward the same loose ball from the other side.","offBallMovement")]};
  },
  cutbackFinish(b) {
    return {origin:"attackingGoal",tracks:{
      passer: track(-15,12,-7,12,-1,9,-2,7,-5,6),
      runner: track(-21,-2,-12,0,-8,1,-6,2,-5,1),
      marker: track(-13,6,-7,5,-3,6,-7,3,-9,2),
      outlet: track(-20,7,-14,7,-9,7,-8,4,-7,3),
      keeper: track(-1,0,-1.2,0.6,-1.5,1.5,-1.6,0.1,-1,b===2?0.5:-2.4),
    },passes:[pass(0.84,"outlet","passer"),pass(3.28,"passer",b===2?"marker":"runner","lowCross"),
        ...(b===2?[pass(5.42,"marker","cover")]:[pass(4.86,"runner",b===0?"keeper":[1,-4],"shot",b===0?"hands":undefined)])],
      beats:[beat(2.68,"runner","jockey","checks the forward run and lets the near-post defender go past.","offBallMovement","preReceiveDecision")]};
  },
  aerialDuel(b) {
    return {origin:"centre",tracks:{
      passer: track(-17,9,-12,8,-8,6,-3,5,2,5),
      runner: track(-4,-5,2,-2,7,0,11,2,15,2),
      marker: track(8,-5,6,-3,7.8,0,10,1,13,2),
      outlet: track(12,6,11,5,12,5,17,4,21,4),
    },passes:[pass(1.33,"passer",b===1?"marker":"runner","high","head"),pass(3.64,b===1?"marker":"runner",b===0?"outlet":b===1?"cover":"passer","header"),
        pass(5.77,b===0?"outlet":b===1?"cover":"passer",b===0?"runner":b===1?"marker":"outlet")],
      beats:[beat(2.24,b===1?"runner":"marker","run","steps across toward the dropping ball alongside the other shirt.","offBallMovement","physicalExecution")]};
  },
  keeperLowCross(b) {
    return {origin:"attackingGoal",tracks:{
      passer: track(-16,14,-9,13,-3,11,-4,8,-7,7),
      runner: track(-17,3,-10,2,-5,1,-3,1,-6,3),
      cover: track(-10,-3,-6,-2,-3,-1,-4,-1,-7,0),
      keeper: track(-1,0,-1.2,0.8,-2.8,2,-2,1,-2,0),
    },passes:[pass(2.66,"passer","keeper","lowCross","hands"),...(b===0?[pass(6.12,"keeper","cover","throw")]:
        [pass(4.6,"keeper",b===1?"cover":"runner","spill"),pass(6.41,b===1?"cover":"runner",b===1?"marker":"passer")])],
      beats:[beat(2.04,"keeper","jockey","takes a short step across the goalmouth and squares up to the wide player.","offBallMovement")]};
  },
  keeperDistribution(b) {
    return {origin:"ownGoal",tracks:{
      keeper: track(1,0,3,1,4,0,4,-1,3,0),
      passer: track(5,3,9,6,14,8,18,10,21,9),
      runner: track(8,-3,14,-6,19,-9,24,-6,28,-4),
      marker: track(14,0,6,1,7,0,12,0,17,2),
      outlet: track(18,4,20,3,24,0,29,-2,32,-3),
    },passes:[pass(1.74,"keeper",b===0?"passer":b===1?"runner":"marker",b===1?"high":"throw"),
        pass(3.91,b===0?"passer":b===1?"runner":"marker",b===2?"cover":"outlet"),
        pass(6.16,b===2?"cover":"outlet",b===2?"marker":b===0?"runner":"passer")],
      beats:[beat(0.8,"keeper","scan","turns their head from the short outlet to the far side as the first presser closes.","preReceiveDecision"),
        beat(1.16,"marker","run","presses toward the goalkeeper and away from the near outlet.","offBallMovement")]};
  },
};
export const TOUCHLINE_FAMILIES = Object.keys(passages) as ActionFamily[];
export function getPassage(family: ActionFamily, branch: number): Passage {
  return passages[family](branch);
}
