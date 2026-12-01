import { Bone, MathUtils, Quaternion, Vector3 } from "three";
import shoulderCheck from "./shoulderCheck.json";
import type { FilmEvent } from "@/engine/observation/touchlineFilmTypes";

export interface OutfieldGaze {
  heading: number;
  chest: number;
  neck: number;
  eyes: number;
  check?: { side: number; lift: number; incline: number; balance: number };
}

const { clamp, smoothstep } = MathUtils;
const forward = new Vector3(), rotation = new Quaternion(), parent = new Quaternion();
const yaw = new Quaternion(), vertical = new Vector3(0, 1, 0);

/** A look over the shoulder leads with the eyes. Keep the glance long enough
 * to see the other shirt before unwinding toward the incoming ball. */
export function recordedGlance(event: FilmEvent, seconds: number, travel: number, subjectHeading?: number, authored = false): OutfieldGaze {
  const phase = clamp((seconds - event.at) / event.span + .5, 0, 1);
  const ramp = (start: number, peak: number, ret: number) =>
    smoothstep(phase, start, peak) * (1 - smoothstep(phase, ret, 1));
  const turn = event.turn ?? 0;
  const relative = subjectHeading === undefined ? turn : Math.atan2(Math.sin(subjectHeading - travel), Math.cos(subjectHeading - travel));
  // Keep the chosen shoulder when the marked opponent crosses directly behind.
  const target = Math.abs(relative) > Math.PI * .75 && turn ? Math.sign(turn) * Math.abs(relative) : relative;
  if (authored && subjectHeading !== undefined) {
    const frames = event.span >= .57 ? shoulderCheck.set : shoulderCheck.hurried;
    const frame = phase * (frames.length-1), i = Math.min(Math.floor(frame),frames.length-2);
    const value = (column: number) => MathUtils.lerp(frames[i][column],frames[i+1][column],frame-i)/1000;
    // The head can turn across the shoulder while the hips keep their travel bearing.
    // A player looking into their existing field of view does not throw an arm out.
    const effort = smoothstep(Math.abs(target),.30,1.42);
    return {
      heading: travel+clamp(target,-2.02,2.02),
      chest:value(0), neck:value(1), eyes:value(2),
      check:{side:Math.sign(target),lift:value(3)*effort,incline:value(4)*effort,balance:value(5)*effort},
    };
  }
  return {
    heading: travel + clamp(target, -1.65, 1.65),
    chest: .42 * ramp(.06, .46, .65),
    neck: .65 * ramp(.025, .38, .70),
    eyes: .96 * ramp(0, .29, .74),
  };
}

/** Steer each joint against its already deformed world-space forward axis.
 * Treating a world bearing as an additive local yaw used to double-turn
 * athletes whose captured torso was already watching the target. */
export function poseOutfieldGaze(bones: Record<string, Bone>, gaze: OutfieldGaze) {
  const steer = (bone: Bone, amount: number, limit: number) => {
    if (amount < .001) return;
    bone.getWorldQuaternion(rotation);
    forward.set(0, 0, 1).applyQuaternion(rotation);
    const delta = Math.atan2(forward.z, forward.x) - gaze.heading;
    const correction = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -limit, limit);
    bone.parent!.getWorldQuaternion(parent);
    yaw.setFromAxisAngle(vertical, correction * amount);
    bone.quaternion.copy(parent.invert().multiply(yaw).multiply(rotation));
  };
  const check = gaze.check;
  if (check) {
    bones.chest.rotateZ(check.side * check.incline);
    bones.head.rotateX(-check.lift);
    bones["shoulder" + (check.side > 0 ? "L" : "R")].rotateZ(-check.side * check.balance);
  }
  steer(bones.chest, gaze.chest, .78);
  steer(bones.neck, gaze.neck, .55);
  steer(bones.head, gaze.eyes, .89);
}
