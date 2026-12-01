import type {
  BallSegmentV3,
  BallVector,
  EyeTestClipV2,
  GroundPoint,
  KeeperOutcome,
  RunTrack,
} from "./touchlineFilmTypes";
import { createRNG } from "../rng";
import { angleDelta, smooth, trackPosition, within } from "./touchlineTracks";

/** When the keeper turns to distribute, carry the ball round the moving torso.
 * A straight chord between the gather and throw sockets can cross the belly. */
export function keeperCarryTurn(track: RunTrack, from: number, to: number, pocket: GroundPoint, release: GroundPoint) {
  if (to - from < .12) return;
  const a = trackPosition(track, from), b = trackPosition(track, to);
  const startHeading = Math.atan2(pocket[1] - a[1], pocket[0] - a[0]);
  const turn = angleDelta(startHeading, Math.atan2(release[1] - b[1], release[0] - b[0]));
  if (Math.abs(turn) < Math.PI / 5) return;
  const startRadius = Math.hypot(pocket[0] - a[0], pocket[1] - a[1]);
  const endRadius = Math.hypot(release[0] - b[0], release[1] - b[1]);
  const steps = Math.max(3, Math.ceil(Math.abs(turn) / (Math.PI / 7)));
  return {
    times: Array.from({ length: steps }, (_, i) => from + (to - from) * i / steps),
    point(at: number): GroundPoint {
      const phase = smooth(within((at - from) / (to - from), 0, 1));
      const heading = startHeading + turn * phase;
      const radius = startRadius + (endRadius - startRadius) * phase + .035 * Math.sin(Math.PI * phase);
      const centre = trackPosition(track, at);
      return [centre[0] + radius * Math.cos(heading), centre[1] + radius * Math.sin(heading)];
    },
  };
}

export interface KeeperReadSkills {
  anticipation: number;
  decisionMaking: number;
  agility: number;
  handling: number;
}

/** A wide player's recurring delivery and the time a nearby marker allows shape the cross.
 * Store the resulting space, speed and height so the same keeper can face different problems. */
export function planLowCross(clip: EyeTestClipV2, crosserId: string, from: GroundPoint, at: number) {
  const crosser = clip.actors.find((a) => a.id === crosserId)!;
  const markerGap = Math.min(
    ...clip.actors
      .filter((a) => a.side !== crosser.side)
      .map((a) => {
        const p = trackPosition(clip.tracks[a.id], at);
        return Math.hypot(p[0] - from[0], p[1] - from[1]);
      }),
  );
  const style = createRNG("low-cross-service/" + crosser.id);
  const drive = style.nextFloat(-1, 1);
  const hurried = within((3.4 - markerGap) / 3.4, 0, 1);
  return {
    pace: 15.1 + drive * 5.8 + hurried * 1.7,
    height: 0.43 - drive * 0.13 + style.nextFloat(-0.04, 0.04),
    lateral: style.nextFloat(-0.19, 0.19) + Math.sign(drive) * hurried * 0.045,
  };
}

/** Read a booked incoming flight. These temporary player inputs never become part of the recording. */
export function resolveKeeperRead(clip: EyeTestClipV2, skills: KeeperReadSkills) {
  if (clip.performanceRevision !== 2 || clip.officialFixture) return;
  const ball = clip.ballTravel.find((journey) => journey.landing === "hands");
  const keeper = ball?.toId && clip.actors.find((actor) => actor.id === ball.toId && actor.position === "GK");
  if (!ball || !keeper) return;
  const save = clip.events.find((e) => e.actorId === keeper.id && e.at === ball.end);
  if (!save) return;
  const from = trackPosition(clip.tracks[keeper.id], ball.start);
  const time = ball.end - ball.start;
  const travel = Math.hypot(ball.to[0] - from[0], ball.to[1] - from[1]);
  const readDelay = 0.24 - 0.008 * (skills.anticipation - 10);
  const reachable = 0.48 + Math.max(0, time - readDelay) * (2.65 + 0.055 * (skills.agility - 10));
  const pace = Math.hypot(ball.to[0] - ball.from[0], ball.to[1] - ball.from[1]) / Math.max(0.05, time);
  let blocked = 0;
  if (ball.aimPoint && ball.endHeight < 0.65) {
    const dx = ball.from[0] - ball.to[0],
      dz = ball.from[1] - ball.to[1],
      length = dx * dx + dz * dz;
    for (const a of clip.actors) {
      if (a.id === keeper.id || a.id === ball.fromId || length < 0.04) continue;
      const p = trackPosition(clip.tracks[a.id], ball.start + time * 0.4);
      const u = ((p[0] - ball.to[0]) * dx + (p[1] - ball.to[1]) * dz) / length;
      if (u < 0.07 || u > 0.88) continue;
      const offset = Math.hypot(p[0] - ball.to[0] - u * dx, p[1] - ball.to[1] - u * dz);
      blocked = Math.max(blocked, within((0.65 - offset) / 0.65, 0, 1));
    }
  }
  const contest = Math.min(
    ...clip.actors
      .filter((a) => a.side !== keeper.side)
      .map((a) => {
        const p = trackPosition(clip.tracks[a.id], ball.end);
        return Math.hypot(ball.to[0] - p[0], ball.to[1] - p[1]);
      }),
  );
  // Less time behind a low cross and nearby bodies reduce the opportunity for a two-handed grip.
  const control =
    0.61 -
    pace * 0.033 -
    Math.max(0, travel - 0.55) * 0.1 -
    Math.max(0, 2.25 - contest) * 0.19 -
    (ball.endHeight < 0.5 ? 0.12 : 0) -
    blocked * 0.23 +
    (skills.handling - 10) * 0.041 +
    (skills.decisionMaking - 10) * 0.015;
  const handling: KeeperOutcome =
    travel > reachable - blocked * 0.19
      ? "miss"
      : control > 0.12
        ? "catch"
        : control > -0.1
          ? "parry"
          : "drop";
  save.handling = handling;
}

/** Two acceleration intervals meet with the same velocity at compression. End at the travelling chest,
 * matching its velocity instead of arresting the delivery instantaneously at a static world coordinate. */
export function absorbDelivery(
  incoming: BallSegmentV3,
  end: number,
  chest: BallVector,
  chestVelocity: BallVector,
  keeper: string,
  radius: number,
): BallSegmentV3[] {
  const span = end - incoming.end;
  if (span < 0.018) return [];
  const dt = incoming.end - incoming.start,
    t1 = Math.min(0.105, span * 0.32),
    t2 = span - t1;
  const p: BallVector = [0, 0, 0],
    v: BallVector = [0, 0, 0],
    middle: BallVector = [0, 0, 0];
  const compression: BallVector = [0, 0, 0],
    settling: BallVector = [0, 0, 0],
    knot: BallVector = [0, 0, 0];
  for (const i of [0, 1, 2] as const) {
    p[i] = incoming.p[i] + incoming.v[i] * dt + 0.5 * incoming.a[i] * dt * dt;
    v[i] = within((incoming.v[i] + incoming.a[i] * dt) * 0.31, -3.4, 3.4);
    if (i === 1) v[i] = Math.max(v[i], (-0.8 * Math.max(0, p[i] - radius)) / t1);
    middle[i] = (2 * (chest[i] - p[i]) - v[i] * t1 - chestVelocity[i] * t2) / span;
    compression[i] = (middle[i] - v[i]) / t1;
    settling[i] = (chestVelocity[i] - middle[i]) / t2;
    knot[i] = p[i] + 0.5 * (v[i] + middle[i]) * t1;
  }
  const split = incoming.end + t1;
  return [
    {
      start: incoming.end,
      end: split,
      p,
      v,
      a: compression,
      omega: [0, 0, 0],
      event: "hold",
      ownerId: keeper,
    },
    { start: split, end, p: knot, v: middle, a: settling, omega: [0, 0, 0], event: "hold", ownerId: keeper },
  ];
}
