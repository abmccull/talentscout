import type { BallSegmentV3, BallVector, EyeTestClipV2, KeeperOutcome } from "./touchlineFilmTypes";
import { trackPosition, within } from "./touchlineTracks";

export interface KeeperReadSkills {
  anticipation: number;
  decisionMaking: number;
  agility: number;
  handling: number;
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
    (ball.endHeight < 0.5 ? 0.12 : 0) +
    (skills.handling - 10) * 0.041 +
    (skills.decisionMaking - 10) * 0.015;
  const handling: KeeperOutcome =
    travel > reachable ? "miss" : control > 0.12 ? "catch" : control > -0.1 ? "parry" : "drop";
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
