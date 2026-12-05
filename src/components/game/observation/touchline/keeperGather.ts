import { MathUtils } from "three";
import type { RecordedContact, TouchlineSample } from "@/engine/observation/touchlineFilmTypes";

export interface KeeperThrowGrip {
  ball: TouchlineSample["ball"];
  hand: -1 | 1;
  leading: number;
  supporting: number;
}

export interface LowCatchStance {
  left: TouchlineSample["ball"];
  right: TouchlineSample["ball"];
  weight: number;
  heading: number;
}

/** A basket catch needs space between the knees for the ball to compress. Set
 * each boot on the turf before contact, then let the keeper step out again. */
export function lowCatchStance(time: number, saveAt: number, body: { x: number; z: number }, ball: TouchlineSample["ball"]): LowCatchStance | undefined {
  if (ball.y >= .65) return;
  const weight = MathUtils.smoothstep(time - saveAt, -.27, -.055) * (1 - MathUtils.smoothstep(time - saveAt, .18, .43));
  if (!weight) return;
  const heading = Math.atan2(ball.z - body.z, ball.x - body.x);
  const dx = Math.cos(heading), dz = Math.sin(heading);
  const foot = (width: number) => ({ x: body.x + dz * width - dx * .09, y: .012, z: body.z - dx * width - dz * .09 });
  return {left: foot(-.27), right: foot(.27), heading, weight};
}

/** Peel the supporting palm away in the delivery stride. The other glove meets
 * the last held position, then follows through a short distance into the throw. */
export function keeperThrowGrip(
  time: number, release: RecordedContact, hand: -1 | 1,
  releasePoint: TouchlineSample["ball"], live: TouchlineSample["ball"],
): KeeperThrowGrip {
  const elapsed = time - release.at;
  let ball = live;
  if (elapsed > 0) {
    const dx = live.x - releasePoint.x, dy = live.y - releasePoint.y, dz = live.z - releasePoint.z;
    const distance = Math.hypot(dx, dy, dz);
    const travel = Math.min(.38, .18 / Math.max(.001, distance));
    ball = { x: releasePoint.x + dx * travel, y: releasePoint.y + dy * travel, z: releasePoint.z + dz * travel };
  }
  return { ball, hand, leading: 1 - MathUtils.smoothstep(elapsed, 0, .18),
    supporting: 1 - MathUtils.smoothstep(time, release.plantAt, release.at) };
}
