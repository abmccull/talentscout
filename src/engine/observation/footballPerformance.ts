import { receivingCheck } from "./returningOutsideRun";
import { createRNG } from "../rng";
import type { EyeTestActor } from "./legacyEyeTestFilm";
import type { SessionPlayer } from "./types";
import type { ActionFamily, EyeTestClipV2, GroundPoint, RunTrack } from "./touchlineFilmTypes";
import { contactPoint, rounded, sampledTrack, smooth, trackPosition, within } from "./touchlineTracks";
import { lookAtShirt } from "./v3Anticipation";
import { rollingDeceleration } from "./ballPhysicsV3";

export type FootballSkill = keyof NonNullable<SessionPlayer["footballSkills"]>;
export function ability(player: SessionPlayer | undefined, skill: FootballSkill) {
  const score = player?.footballSkills?.[skill];
  return Number.isFinite(score) ? within(score!, 1, 20) : 10;
}
const norm = (rating: number) => (rating - 10) / 10;
const distance = (a: GroundPoint, b: GroundPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Preserve the same opening station. Read and closing effort determine how early a marker takes the lane. */
export function defendingRun(track: RunTrack, runner: RunTrack, press: number, player: SessionPlayer | undefined): RunTrack {
  const anticipation = norm(ability(player,"anticipation")), marking = norm(ability(player,"marking"));
  const phase = .54 * norm(press) + .32 * anticipation + .12 * marking;
  const closing = .79 * norm(press) + .74 * marking;
  return sampledTrack(track.length>9 ? 81 : 9, t => {
    const response = smooth(within((t - .24) / 1.44, 0, 1));
    const p = trackPosition(track, t + phase * response), other = trackPosition(runner,t);
    const dx = other[0] - p[0], dz = other[1] - p[1], d = Math.hypot(dx,dz);
    const adjust = d > .1 ? within(closing * response,-1.5,Math.max(0,d - .6)) / d : 0;
    return [rounded(p[0]+dx*adjust),rounded(p[1]+dz*adjust)];
  });
}
export function sharedApproach(track:RunTrack, opening:RunTrack):RunTrack {
  return sampledTrack(81,t=>{
    const a=trackPosition(opening,t),b=trackPosition(track,t);
    const blend=smooth(within((t-2.06)/.62,0,1));
    return [rounded(a[0]+(b[0]-a[0])*blend),rounded(a[1]+(b[1]-a[1])*blend)];
  });
}

/** Re-time the last gathering stride along the original curve. The boot still arrives at the saved strike. */
export function brakingTurn(track: RunTrack, release: number): RunTrack {
  const offsets: GroundPoint[] = [[-.95,0],[-.67,.027],[-.52,.053],[-.46,.058],
    [-.34,.041],[-.23,.023],[-.14,.008],[-.06,0],[0,0],[.2,0]];
  return sampledTrack(81, t => {
    const relative = t-release;
    const next=offsets.findIndex(([time])=>time>=relative);
    let offset=0;
    if(next>0){
      const [a,x]=offsets[next-1], [b,y]=offsets[next];
      offset=x+(y-x)*(relative-a)/(b-a);
    }
    const p=trackPosition(track,t+offset);
    return [rounded(p[0]),rounded(p[1])];
  });
}

export function selectPerformanceBranch(draw: number, family: ActionFamily, receiver: SessionPlayer | undefined,
  marker: SessionPlayer | undefined, press: number) {
  // The same sight can yield a successful or a hurried action. The match draw is shared when comparing abilities.
  const decision = norm(ability(receiver,"decisionMaking")), control = norm(ability(receiver,"firstTouch"));
  const closing = .07*norm(press) + .07*norm(ability(marker,"marking"));
  if(family==="receiveUnderPressure"){
    const spill = draw + closing - .23*control + .07*norm(ability(marker,"tackling"));
    if(spill>.74) return 2;
    return draw + closing - .19*decision < .43 ? 0 : 1;
  }
  const decisionDraw=draw + closing - .17*decision;
  return decisionDraw<.38 ? 0 : decisionDraw<.71 ? 1 : 2;
}

export function releaseDelay(player: SessionPlayer | undefined, press: number) {
  return -.16*norm(ability(player,"decisionMaking"))-.09*norm(press);
}
export function controlInterval(player: SessionPlayer | undefined, incomingSpeed: number, press: number, footing: number) {
  return rounded(within(.55-.24*norm(ability(player,"firstTouch"))+
    .014*(incomingSpeed-11)+.074*norm(press)+footing,.27,1.04));
}
/** Same weights as a pressured return, driven outlet or invitation into space, before execution error. */
export function intendedPassPace(clip: EyeTestClipV2, intended: EyeTestActor, origin: GroundPoint, at: number, returning: boolean) {
  const predicted=trackPosition(clip.tracks[intended.id],Math.min(8,at+.9));
  const nearest=Math.min(...clip.actors.filter(a=>a.side!==intended.side).map(a=>distance(trackPosition(clip.tracks[a.id],at),predicted)));
  return nearest<3.2||returning ? 13.8 : distance(origin,predicted)>17 ? 17.1 : 8.4;
}
/** A longer first touch needs an extra pursuit step. Start moving after the ball has left the boot,
 * meet it at the second touch, and finish back on the planned run before the next strike. */
export function recoverTouch(track: RunTrack, time: number, interval: number, release: number,
  incoming: GroundPoint, player: SessionPlayer | undefined): RunTrack {
  // A quick passing stride cannot also carry a long chase and a second braking action.
  // The support touch still lands at its recorded interval, without displacing a committed turn.
  if (release-time<interval+.80) return track;
  const start=trackPosition(track,time), next=trackPosition(track,time+interval);
  const runDistance=distance(start,next);
  const dx=runDistance>.15 ? (next[0]-start[0])/runDistance : incoming[0];
  const dz=runDistance>.15 ? (next[1]-start[1])/runDistance : incoming[1];
  const extra=.08+1.0*Math.pow((20-ability(player,"firstTouch"))/19,1.25);
  const delay=.09+.24*((20-ability(player,"firstTouch"))/19);
  const end=time+interval, returnTime=Math.min(release-.13,end+.65);
  return sampledTrack(81,t=>{
    const p=trackPosition(track,t);
    const pursuit=smooth(within((t-time-delay)/Math.max(.10,interval-delay),0,1))*
      (1-smooth(within((t-end)/Math.max(.14,returnTime-end),0,1)));
    return [rounded(p[0]+dx*extra*pursuit),rounded(p[1]+dz*extra*pursuit)];
  });
}

/** A physical ground delivery needs an independent intended boot, error vector, and (possibly different) winner. */
export function deliveryError(seed: string, player: SessionPlayer | undefined, length: number, press: number, shot: boolean) {
  const noise=createRNG(seed+"/execution");
  const skill=ability(player, shot ? "finishing" : "passing");
  const difficulty=.42+Math.min(length,32)*.037+norm(press)*.22;
  const spread=(.13 + Math.pow((21-skill)/20,1.48)*1.85)*difficulty;
  return {side:noise.nextFloat(-1,1)*spread, long:noise.nextFloat(-.58,.58)*spread,
    weight:1+noise.nextFloat(-.15,.15)*(21-skill)/20};
}
export function placedPoint(from: GroundPoint, aim: GroundPoint, error: { side:number; long:number }): GroundPoint {
  const length=Math.max(.01,distance(from,aim)), x=(aim[0]-from[0])/length, z=(aim[1]-from[1])/length;
  return [rounded(aim[0]+x*error.long-z*error.side),rounded(aim[1]+z*error.long+x*error.side)];
}
/** A receiver takes a small adjustment toward the misplaced delivery after it leaves the passer. */
export function stepToBall(track: RunTrack, start: number, end: number, dx: number, dz: number): RunTrack {
  return sampledTrack(81,t=>{
    const p=trackPosition(track,t);
    const gain=smooth(within((t-start)/Math.max(.16,end-start),0,1))*
      (1-smooth(within((t-end-.22)/1.15,0,1)));
    return [rounded(p[0]+dx*gain),rounded(p[1]+dz*gain)];
  });
}
export function rollingPoint(clip:EyeTestClipV2, from:GroundPoint,to:GroundPoint,start:number,end:number,t:number):GroundPoint {
  const length=distance(from,to), duration=end-start;
  if(length<.001 || duration<=0) return to;
  const drag=Math.min(rollingDeceleration(clip.ground),2*length/(duration*duration));
  const elapsed=within(t-start,0,duration);
  const fraction=(length/duration+.5*drag*(duration-elapsed))*elapsed/length;
  return [rounded(from[0]+(to[0]-from[0])*fraction),rounded(from[1]+(to[1]-from[1])*fraction)];
}
export function reachableInterception(clip: EyeTestClipV2, defender: EyeTestActor, from: GroundPoint, to: GroundPoint,
  start: number, end: number, player: SessionPlayer | undefined) {
  // Only look from release to the receiver. A correctly positioned player can still arrive after the ball passes.
  const reaction=.13+(20-ability(player,"anticipation"))*.014;
  const radius=.32+.025*ability(player,"tackling");
  for(let tick=Math.ceil((start+reaction)*60);tick/60<end-.045;tick++){
    const t=tick/60, point=rollingPoint(clip,from,to,start,end,t);
    const bearing=Math.atan2(from[1]-to[1],from[0]-to[0]);
    const boot=contactPoint(clip,defender,t,.11,bearing), gap=distance(boot,point);
    if(gap<=radius) return {at:rounded(t),point,boot,gap};
  }
}

/** Resolve the delivery against players in the lane before assigning possession. */
export function resolveDelivery(clip: EyeTestClipV2, seed: string, from: EyeTestActor, intended: EyeTestActor,
  origin: GroundPoint, aim: GroundPoint, at: number, end: number, press: number, roster: ReadonlyMap<string, SessionPlayer>) {
  const error=deliveryError(seed,roster.get(from.id),distance(origin,aim),press,false);
  const placed=placedPoint(origin,aim,error);
  const defenders=clip.actors.filter(a=>a.side!==from.side && (a.role==="marker"||a.role==="cover"||a.role==="runner"||a.role==="passer"));
  const interceptions=defenders.flatMap(defender=>{
    const player=roster.get(defender.id);
    const hit=reachableInterception(clip,defender,origin,placed,at,end,player);
    if(!hit || createRNG(seed+"/challenge/"+defender.id).next() > .47+.024*ability(player,"tackling")) return [];
    return [{defender,hit}];
  }).sort((a,b)=>a.hit.at-b.hit.at || a.hit.gap-b.hit.gap);
  if(interceptions.length){
    const {defender,hit}=interceptions[0];
    clip.tracks[defender.id]=stepToBall(clip.tracks[defender.id],at,hit.at,hit.point[0]-hit.boot[0],hit.point[1]-hit.boot[1]);
    return {receiver:defender,end:hit.at,point:hit.point,unopposed:{to:placed,end}};
  }
  if(Math.abs(placed[0])>=clip.ground.lengthM/2-.11 || Math.abs(placed[1])>=clip.ground.widthM/2-.11)
    return {receiver:undefined,end,point:placed};
  // A receiver can adjust several paces to a long pass; a short hurried return affords only a step.
  const read=ability(roster.get(intended.id),"anticipation");
  const delay=.22-.010*read;
  const movement=Math.min(3.25,.48+1.5*Math.max(0,end-at-delay)+.014*read);
  if(distance(placed,aim)>movement) return {receiver:undefined,end,point:placed};
  clip.tracks[intended.id]=stepToBall(clip.tracks[intended.id],at+delay,end,placed[0]-aim[0],placed[1]-aim[1]);
  return {receiver:intended,end,point:contactPoint(clip,intended,end,.11)};
}
export function recordFootballLooks(clip: EyeTestClipV2, roster: ReadonlyMap<string,SessionPlayer>, press: number, followsDecoy: boolean) {
  const marker=clip.actors.find(a=>a.role==="marker");
  const runner=clip.actors.find(a=>a.role==="runner");
  const incoming=clip.ballTravel[0];
  if(!marker || !runner || !incoming) return;
  const defensive=clip.family==="decoyRun";
  const observer=defensive ? marker : (clip.family.startsWith("keeper") ?
    clip.actors.find(a=>a.position==="GK" && a.id===incoming.fromId) ?? runner : runner);
  // The defender holding the lane checks the passer. The one tracking the decoy turns with the run.
  const subject=defensive
    ? (followsDecoy ? runner : clip.actors.find(actor=>actor.id===incoming.fromId) ?? runner)
    : marker;
  const recognition=norm(ability(roster.get(observer.id),"anticipation"));
  const at=defensive ? incoming.start-.44-.30*recognition : Math.max(.18,Math.min(incoming.end,2.6)-1.02-.34*recognition);
  const glance=lookAtShirt(clip,observer.id,subject.id,at,.44+.09*recognition);
  clip.events=clip.events.filter(e=>!(e.actorId===observer.id && e.kind==="scan" && e.at<3));
  clip.events.push({...glance,lookAtId:subject.id});
  if (defensive && incoming.toId===runner.id) {
    if (clip.watchRevision === 1) {
      const check = receivingCheck(clip,runner.id,marker.id,incoming.end);
      if (check) clip.events.push(check);
    } else {
      const scanLead=.88+.31*norm(ability(roster.get(runner.id),"anticipation"));
      clip.events.push({...lookAtShirt(clip,runner.id,marker.id,Math.max(.18,incoming.end-scanLead),.48),lookAtId:marker.id});
    }
  }
  const adjustment=clip.events.find(e=>e.actorId===marker.id && (e.kind==="jockey"||e.kind==="run"));
  if(adjustment) {
    adjustment.at=rounded(within(adjustment.at-.30*norm(press)-.24*norm(ability(roster.get(marker.id),"anticipation")),.25,7.7));
    const p=clip.pressureReception;
    const feed = clip.ballTravel[0];
    if (clip.watchRevision === 1 && defensive && feed.toId === runner.id &&
        distance(trackPosition(clip.tracks[marker.id],feed.end),trackPosition(clip.tracks[runner.id],feed.end)) < 3)
      adjustment.description="closes on the runner as the ball travels.";
    else if(p && adjustment.at<p.at) adjustment.description="closes as the pass travels toward the receiver.";
    else if(p?.outcome==="protect") adjustment.description="stays close behind the receiver.";
    else if(clip.family==="pressEscape") adjustment.description="closes on the ball carrier as a second shirt approaches.";
  }
}
