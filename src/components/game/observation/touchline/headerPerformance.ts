import { Bone, Euler, MathUtils, Quaternion, Vector3 } from "three";
import type { GlancingHeader } from "@/engine/observation/touchlineFilmTypes";
import baked from "./glancingHeader.json";

const tracks = Object.entries(baked).map(([joint, values]) => ({
  joint, limb: /[LR]$/.test(joint), leg: /^(hip|knee|ankle)/.test(joint), mirrored: joint.replace(/[LR]$/, side => side === "L" ? "R" : "L"), values,
}));
const euler = new Euler(), rotation = new Quaternion();
const local = new Quaternion(), world = new Quaternion(), correction = new Quaternion();
const current = new Vector3(), target = new Vector3();
const leftNormal = new Vector3(-.16, .22, .96).normalize();
const rightNormal = new Vector3(.16, .22, .96).normalize();

export const browNormal = (side: GlancingHeader["side"]) => side === "left" ? leftNormal : rightNormal;

/** Retimed Blender controls laid over the adjustment, takeoff and recovery.
 * Both shoulders clear the chest instead of raising the arms toward the ball. */
export function poseGlancingHeader(bones: Record<string, Bone>, header: GlancingHeader, support: "left" | "right", beat: number) {
  const position = MathUtils.clamp(beat * 2, 0, 10);
  const index = Math.min(9, Math.floor(position)), fraction = position - index;
  const blend = MathUtils.smoothstep(beat, .15, 1.9) * (1 - MathUtils.smoothstep(beat, 3.7, 5));
  const at = index * 3;
  for (const { joint, mirrored, limb, leg, values } of tracks) {
    const mirror = leg ? support === "right" : header.side === "left";
    const sign = mirror ? -1 : 1;
    euler.set(
      MathUtils.lerp(values[at], values[at + 3], fraction) / 1000,
      sign * MathUtils.lerp(values[at + 1], values[at + 4], fraction) / 1000,
      sign * MathUtils.lerp(values[at + 2], values[at + 5], fraction) / 1000,
    );
    const q = bones[mirror ? mirrored : joint].quaternion;
    rotation.setFromEuler(euler);
    if (limb) q.slerp(rotation, blend);
    else q.multiply(rotation);
  }
}

/** The planted stance faces the redirect before the neck firms up. Match the
 * skin patch to the recorded direction while leaving the natural head roll. */
export function faceHeader(head: Bone, header: GlancingHeader, beat: number) {
  const weight = MathUtils.smoothstep(beat, .5, 2.8) * (1 - MathUtils.smoothstep(beat, 3.1, 4.8));
  head.getWorldQuaternion(world);
  current.copy(browNormal(header.side)).applyQuaternion(world);
  target.set(Math.cos(header.bearing), .22, Math.sin(header.bearing)).normalize();
  correction.setFromUnitVectors(current, target);
  const angle = rotation.identity().angleTo(correction);
  if (angle === 0 || weight === 0) return;
  rotation.slerp(correction, weight * Math.min(1, .55 / angle));
  head.parent!.getWorldQuaternion(local).invert();
  head.quaternion.copy(local.multiply(rotation).multiply(world));
}
