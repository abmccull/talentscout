import { MathUtils, Quaternion, type Bone } from "three";
import type { RecordedContact } from "@/engine/observation/touchlineFilmTypes";
import correction from "./strikeCorrection.json";
import movingPass from "./movingPassCorrection.json";
import turningStep from "./turningStepCorrection.json";

const { clamp, lerp, smoothstep } = MathUtils;
const lower = new Quaternion(), upper = new Quaternion(), delta = new Quaternion();
const tracks = (take: typeof correction) => Object.entries(take).map(([bone, samples]) => ({
  bone, mirrored: bone.replace(/[LR]$/, s => s === "L" ? "R" : "L"), samples,
}));
const strikeTracks = tracks(correction), movingPassTracks = tracks(movingPass);
const turningStepTracks = tracks(turningStep);

export interface ContactPerformance {
  record: RecordedContact;
  /** Zero at approach, 1 at the set, 2 at backswing, 3 at impact, 4 at follow and 5 at recovery. */
  beat: number;
  weight: number;
  load: number;
  turn: number;
  untilContact: number;
  swing: number;
  lift: number;
  openPass: boolean;
  preparedFootwork: boolean;
  clearance: boolean;
}

export function contactPerformance(record: RecordedContact, seconds: number, turn: number, revised = false, preparedFootwork = false): ContactPerformance {
  const { at, backswingAt, followThroughAt, plantAt, recoveryAt } = record;
  // The penultimate checking stride leads into the load; the very first pose
  // must match regular locomotion so seeking and transitions stay continuous.
  const set = lerp(plantAt, backswingAt, .48);
  const times = [plantAt, set, backswingAt, at, followThroughAt, recoveryAt];
  let phase = 0;
  while (phase < 4 && seconds > times[phase + 1]) phase++;
  const beat = phase + clamp((seconds - times[phase]) / Math.max(.001, times[phase + 1] - times[phase]), 0, 1);
  const weight = smoothstep(beat, 0, 1) * (1 - smoothstep(beat, 4, 5));
  const rapid = smoothstep(record.approachSpeed, 1, 5.4);
  const openPass = revised && record.motion === "pass" && record.take !== "disguised" && record.approachSpeed >= 1.8;
  // The loaded window shortens with approach velocity. The boot rolls
  // through the toe as the next stride takes over.
  const hold = lerp(.092, .054, rapid);
  const heelStrike = at - hold - (openPass ? .031 * rapid : 0);
  const toeOff = openPass ? hold * .25 : hold * .64;
  const unload = openPass ? .065 : .092;
  const load = smoothstep(seconds, Math.max(plantAt, heelStrike - .085), heelStrike)
    * (1 - smoothstep(seconds, at + toeOff, Math.min(recoveryAt, at + hold + unload)));
  const before = seconds < at;
  const amount = record.take === "disguised" ? .38 : record.take === "shot" ? 1.18 : record.take === "push" ? .62 : 1;
  const swing = before
    ? -amount * .30 * smoothstep(beat, 0, 2) * (1 - smoothstep(beat, 2, 3))
    : amount * .33 * smoothstep(beat, 3, 4) * (1 - smoothstep(beat, 4, 5));
  let lift = before ? -swing * (openPass ? 1.18 : .47) : swing * (openPass ? .85 : .62);
  if (preparedFootwork && openPass && before) {
    // Hold the folded knee through the start of the downswing. Open the
    // ankle late enough to meet the ball while the opposite leg bears weight.
    const until = at - seconds;
    lift += .105 * rapid * smoothstep(until, 0, .055) * (1 - smoothstep(until, .11, .19));
  }
  return { record, beat, weight, load, turn, swing, lift, openPass, preparedFootwork, clearance: revised, untilContact: at - seconds };
}

const signedAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Take the ball side-on. The hips continue travelling while the support toe
 * and medial face of the boot point down the passing lane. */
export function movingPassHeading(hips: number, travel: number, p: ContactPerformance) {
  const open = smoothstep(p.beat, 0, 2.65) * (1 - smoothstep(p.beat, 3.7, 5));
  const bearing = travel + clamp(signedAngle(p.record.heading - travel), -1.8, 1.8) * .57;
  return hips + signedAngle(bearing - hips) * open;
}

export function strikeBearing(performance: ContactPerformance) {
  const { beat, turn } = performance;
  // Open early enough for the shoulders and standing foot to disclose the outlet.
  // A sharp cutback still crosses the planted leg instead of facing backwards.
  const reveal = performance.record.take === "disguised" ? smoothstep(beat, 1.75, 3.1) : smoothstep(beat, 0, 2.8);
  return clamp(turn, -1.5, 1.5) * reveal * (1 - smoothstep(beat, 3.8, 5));
}

/** Add Blender's load, striking-side swing and first recovery step to the licensed take. */
export function poseMovingStrike(bones: Record<string, Bone>, performance: ContactPerformance) {
  const { beat, record, load } = performance;
  const left = record.foot === "left";
  const amount = record.take === "disguised" ? .38 : record.take === "shot" ? 1.1 : record.take === "push" ? .64 : .94;
  const scale = (performance.openPass ? Math.max(.85, amount) : amount) * lerp(.7, 1, smoothstep(record.approachSpeed, .5, 5));
  const position = beat * 4;
  const index = Math.min(19, Math.floor(position)), fraction = position - index;
  const passingTracks = performance.preparedFootwork ? turningStepTracks : movingPassTracks;
  for (const { bone, mirrored, samples } of performance.openPass ? passingTracks : strikeTracks) {
    lower.fromArray(samples, index * 4).normalize();
    upper.fromArray(samples, (index + 1) * 4).normalize();
    lower.slerp(upper, fraction);
    if (left) { lower.y *= -1; lower.z *= -1; }
    delta.identity().slerp(lower, scale);
    bones[left ? mirrored : bone].quaternion.multiply(delta);
  }
  bones.pelvis.position.x += (left ? 1 : -1) * (performance.openPass ? .074 : .043) * load;
  bones.pelvis.position.y -= .068 * load;
}
