import { sampleBallSegments } from "./ballPhysicsV3";
import { rounded, trackPosition, within } from "./touchlineTracks";
import type { BallSegmentV3, EyeTestClipV2, GroundPoint, TouchlineSample } from "./touchlineFilmTypes";

export interface LooseBallRun {
  actorId: string;
  action: "retrieve" | "offer" | "reset" | "pursue" | "cover";
  start: number;
  turn: number;
  end: number;
  from: GroundPoint;
  first: GroundPoint;
  second: GroundPoint;
}

const distance = (a: GroundPoint, b: GroundPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function approach(from: GroundPoint, to: GroundPoint, metres: number): GroundPoint {
  const amount = Math.min(1, metres / Math.max(0.001, distance(from, to)));
  return [rounded(from[0] + (to[0] - from[0]) * amount), rounded(from[1] + (to[1] - from[1]) * amount)];
}
function ballAt(segments: BallSegmentV3[], time: number): GroundPoint {
  const ball = sampleBallSegments(segments, time)!.ball;
  return [ball.x, ball.z];
}

/** Save the first check toward the miss, then the change of purpose caused by the actual carom
 * or a ball going out. A rebound still live brings the nearest players in to compete again. */
export function recordLooseBallRuns(clip: EyeTestClipV2, segments: BallSegmentV3[]): LooseBallRun[] {
  const free = clip.ballTravel.at(-1),
    attempt = clip.events.findLast((e) => e.capture === "save" || e.capture === "saveAttempt");
  if (clip.performanceRevision !== 2 || clip.officialFixture || free?.landing !== "free" || !attempt)
    return [];
  const shot = clip.events.findLast((e) => e.capture === "shoot");
  const giver = shot?.actorId ?? clip.ballTravel.find((j) => j.end === attempt.at)?.fromId;
  const shooter = clip.actors.find((a) => a.id === giver);
  if (!shooter) return [];
  const impact = Math.max(attempt.at, free.start);
  const keeper = clip.actors.find((a) => a.id === attempt.actorId);
  const defender = clip.actors
    .filter((a) => a.side !== shooter.side && a.position !== "GK")
    .sort(
      (a, b) =>
        distance(trackPosition(clip.tracks[a.id], impact), free.to) -
        distance(trackPosition(clip.tracks[b.id], impact), free.to),
    )[0];
  // A hard shot can beat the keeper and cross the line before their reach is complete.
  const next = segments.filter((s) => s.start >= free.start - 0.001);
  const line = next.find((s) => s.event === "goalLine" || s.event === "touchline");
  const solid = next.find((s) => ["wall", "board", "post", "crossbar", "net"].includes(s.event));
  const readAt =
    solid?.start ??
    line?.start ??
    next.find((s) => s.event === "ground" && s.start >= impact)?.start ??
    impact + 0.44;
  const dead = !!line && line.start <= readAt + 0.001;
  const point = ballAt(segments, Math.min(8, readAt));
  const playSide = Math.sign(point[0]) || 1;
  const bound = (p: GroundPoint): GroundPoint => [
    within(p[0], 0.4 - clip.ground.lengthM / 2, clip.ground.lengthM / 2 - 0.4),
    within(p[1], 0.4 - clip.ground.widthM / 2, clip.ground.widthM / 2 - 0.4),
  ];
  const runs: LooseBallRun[] = [];
  for (const [index, actor] of [keeper, shooter, defender].entries()) {
    if (!actor || runs.some((r) => r.actorId === actor.id)) continue;
    const start = rounded(impact + [0.13, 0.19, 0.24][index]);
    const turn = rounded(Math.max(start + 0.46, readAt + [0.15, 0.26, 0.21][index]));
    if (turn >= 7.88) continue;
    const from = trackPosition(clip.tracks[actor.id], start);
    // The keeper has just spilled this ball and has no second touch recorded.
    // Chase from the near side, leaving a half-stride to scoop it up.
    const followingSpill = index === 0 && clip.observationRevision === 3 && attempt.handling === "drop";
    const reachable = (p: GroundPoint) => followingSpill
      ? approach(from, p, Math.max(0, distance(from, p) - .58)) : p;
    const first = approach(from, reachable(bound(point)), (turn - start) * [2.3, 2.7, 2.9][index]);
    const carom = bound(ballAt(segments, Math.min(8, turn + (dead ? 1.05 : 0.66))));
    const action = dead
      ? index === 0
        ? "retrieve"
        : index === 1
          ? "reset"
          : "offer"
      : index === 2
        ? "cover"
        : "pursue";
    let target = reachable(carom);
    if (action === "reset") target = bound([first[0] - playSide * 4.5, first[1] * 0.8]);
    if (action === "offer")
      target = bound([carom[0] - playSide * 5.2, carom[1] + (carom[1] > 0 ? -3.5 : 3.5)]);
    if (action === "cover") target = bound([carom[0] + playSide * 1.65, carom[1] * 0.9]);
    const pace = dead ? [2.5, 1.85, 2.6][index] : [3.2, 4.3, 4.15][index];
    const end = rounded(Math.min(8, turn + Math.max(0.45, (1.45 * distance(first, target)) / pace)));
    const second = approach(first, target, ((end - turn) * pace) / 1.45);
    runs.push({ actorId: actor.id, action, start, turn, end, from, first, second });
  }
  return runs;
}

export function applyRecordedLooseRuns(runs: readonly LooseBallRun[], t: number, sample: TouchlineSample) {
  for (const run of runs) {
    if (t <= run.start) continue;
    const actor = sample.actors[run.actorId];
    if (!actor) continue;
    const turned = t >= run.turn;
    const [start, end, from, to] = turned
      ? ([run.turn, run.end, run.first, run.second] as const)
      : ([run.start, run.turn, run.from, run.first] as const);
    const u = within((t - start) / (end - start), 0, 1),
      blend = u * u * (3 - 2 * u);
    const speed = (distance(from, to) * (6 * u - 6 * u * u)) / (end - start);
    const takeover = within((t - run.start) / 0.16, 0, 1);
    actor.x += (from[0] + (to[0] - from[0]) * blend - actor.x) * takeover;
    actor.z += (from[1] + (to[1] - from[1]) * blend - actor.z) * takeover;
    actor.speed += (speed - actor.speed) * takeover;
    const look = Math.atan2(sample.ball.z - actor.z, sample.ball.x - actor.x);
    const bearing = Math.atan2(to[1] - from[1], to[0] - from[0]);
    const prior = turned ? Math.atan2(run.first[1] - run.from[1], run.first[0] - run.from[0]) : actor.heading;
    const wanted = speed > 0.25 || (turned && u < 0.2) ? bearing : look;
    const facing =
      prior +
      Math.atan2(Math.sin(wanted - prior), Math.cos(wanted - prior)) * within((t - start) / 0.26, 0, 1);
    actor.heading +=
      Math.atan2(Math.sin(facing - actor.heading), Math.cos(facing - actor.heading)) * takeover;
    actor.travelHeading = speed > 0.05 ? bearing : actor.heading;
    actor.headTurn =
      within(Math.atan2(Math.sin(look - actor.heading), Math.cos(look - actor.heading)), -1.15, 1.15) *
      takeover;
    if (actor.contact) continue;
    actor.pose = speed > 0.23 ? "run" : "idle";
    actor.motion = undefined;
    const travelled = (turned ? distance(run.from, run.first) : 0) + distance(from, to) * blend;
    actor.gaitPhase = (travelled / 1.92) % 1;
  }
}

export function validateLooseBallRuns(value: unknown, ids: ReadonlySet<string>): value is LooseBallRun[] {
  if (!Array.isArray(value) || value.length > 3) return false;
  const seen = new Set<string>();
  return value.every((run) => {
    if (!run || !ids.has(run.actorId) || seen.has(run.actorId)) return false;
    seen.add(run.actorId);
    return (
      ["retrieve", "offer", "reset", "pursue", "cover"].includes(run.action) &&
      [run.start, run.turn, run.end].every(Number.isFinite) &&
      run.start >= 0 &&
      run.start < run.turn &&
      run.turn < run.end &&
      run.end <= 8 &&
      [run.from, run.first, run.second].every(
        (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
      )
    );
  });
}
