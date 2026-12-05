import { Quaternion, Vector3 } from "three";

import { bookedBallRadius } from "@/engine/world/observationPitchGeometry";
import type { BallSegmentV3 } from "@/engine/observation/touchlineFilmTypes";

interface BallFrame {
  ball: { x: number; y: number; z: number };
  ownerId?: string;
}

export const matchBallRadius = (lowBounce: boolean) => bookedBallRadius(lowBounce ? "lowBounce" : "standard");

function precedingKey<T extends { time: number }>(keys: readonly T[], seconds: number): T {
  let left = 0, right = keys.length;
  while (right - left > 1) {
    const mid = (left + right) >>> 1;
    if (keys[mid].time <= seconds) left = mid;
    else right = mid;
  }
  return keys[left];
}

/** Apply each recorded world-axis rotation to the orientation at the previous impact. */
export function createRecordedBallRoll(segments: readonly BallSegmentV3[]) {
  const axis = new Vector3(), turn = new Quaternion();
  function advance(rotation: Quaternion, segment: BallSegmentV3, dt: number) {
    axis.fromArray(segment.omega).multiplyScalar(dt);
    // Rolling resistance slows the ball around its rolling axis. Airborne segments have constant spin.
    if (segment.angularAcceleration) {
      const scale = dt * dt / 2;
      const [ax, ay, az] = segment.angularAcceleration;
      axis.x += ax * scale;
      axis.y += ay * scale;
      axis.z += az * scale;
    }
    const angle = axis.length();
    if (angle > 0) rotation.premultiply(turn.setFromAxisAngle(axis.divideScalar(angle), angle));
  }
  const orientation = new Quaternion();
  const keys = segments.map(segment => {
    const key = { time: segment.start, orientation: orientation.clone(), segment };
    advance(orientation, segment, segment.end - segment.start);
    return key;
  });
  return (seconds: number, target: Quaternion) => {
    if (!keys.length) { target.identity(); return; }
    const { segment, orientation: start } = precedingKey(keys, seconds);
    target.copy(start);
    advance(target, segment, Math.max(0, Math.min(seconds, segment.end) - segment.start));
  };
}

/** Roll through the recorded path in metres. A cut back across the pitch rotates about a
 * different axis from a forward pass. Checkpoints keep the panels in the same orientation
 * when rewinding, replaying at half speed, or jumping straight to a notebook mark. */
export function createBallRoll(
  radius: number, duration: number, contacts: readonly number[], frameAt: (seconds: number) => BallFrame,
) {
  const axis = new Vector3();
  const turn = new Quaternion();
  const advance = (rotation: Quaternion, from: BallFrame, to: BallFrame) => {
    const dx = to.ball.x - from.ball.x, dz = to.ball.z - from.ball.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.00001) return;
    // A keeper carrying the ball in two hands does not roll it as they walk.
    if (from.ownerId && from.ownerId === to.ownerId && Math.min(from.ball.y, to.ball.y) > 0.32) return;
    const airborne = Math.min(from.ball.y, to.ball.y) > radius + 0.09;
    const angle = distance / radius * (airborne ? 0.24 : 1);
    axis.set(dz / distance, 0, -dx / distance);
    rotation.premultiply(turn.setFromAxisAngle(axis, angle));
  };
  const times = new Set<number>([0, duration, ...contacts.filter(at => at >= 0 && at <= duration)]);
  for (let i = 1; i / 12 < duration; i++) times.add(i / 12);
  const sorted = [...times].sort((a, b) => a - b);
  const rotation = new Quaternion();
  let previous = frameAt(0);
  const keys = sorted.map(time => {
    const frame = time === 0 ? previous : frameAt(time);
    advance(rotation, previous, frame);
    previous = frame;
    return { time, frame: { ball: frame.ball, ownerId: frame.ownerId }, rotation: rotation.clone() };
  });
  return (seconds: number, current: BallFrame, target: Quaternion) => {
    const key = precedingKey(keys, seconds);
    target.copy(key.rotation);
    advance(target, key.frame, current);
  };
}
