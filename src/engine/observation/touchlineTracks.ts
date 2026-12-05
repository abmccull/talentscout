import { actorContactSide, rigSideForFilm } from "./filmSides";
import type { EyeTestActor } from "./legacyEyeTestFilm";
import type { FilmEvent, GroundCarry, GroundPoint, PhysicalEyeTestClip, RunTrack } from "./touchlineFilmTypes";

export const rounded = (value: number) => Math.round(value * 1000) / 1000;
export const within = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const smooth = (u: number) => u * u * (3 - 2 * u);

export function sampledTrack(count: 9 | 81, sample: (t: number) => GroundPoint): RunTrack {
  const points = Array.from({ length: count }, (_, i) => sample(8 * i / (count - 1)));
  return [points[0],points[1],points[2],points[3],points[4],...points.slice(5)];
}

export const carryCompatible = (event: FilmEvent) =>
  !event.capture && event.kind !== "kick" && event.kind !== "receive" && event.kind !== "header" &&
  event.kind !== "throw" && event.kind !== "catch" && event.kind !== "dive";

/** Cubic Hermite interpolation gives a planted change of direction without teleporting at a key. */
export function trackPosition(track: RunTrack, seconds: number): GroundPoint {
  const last = track.length - 1;
  const s = within(seconds, 0, 8) * last / 8;
  const i = Math.min(Math.floor(s), last - 1);
  const t = s - i,
    t2 = t * t,
    t3 = t2 * t;
  function coordinate(axis: 0 | 1) {
    const first = track[i][axis],
      second = track[i + 1][axis];
    const before = track[Math.max(0, i - 1)][axis],
      after = track[Math.min(last, i + 2)][axis];
    const a = (second - before) * (i === 0 ? 1 : 0.5),
      b = (after - first) * (i === last - 1 ? 1 : 0.5);
    return within(
      (2 * t3 - 3 * t2 + 1) * first + (t3 - 2 * t2 + t) * a + (-2 * t3 + 3 * t2) * second + (t3 - t2) * b,
      Math.min(first, second),
      Math.max(first, second),
    );
  }
  return [coordinate(0), coordinate(1)];
}

export function locomotion(clip: PhysicalEyeTestClip, actor: EyeTestActor, t: number) {
  const track = clip.tracks[actor.id];
  const [x, z] = trackPosition(track, t);
  const from = trackPosition(track, Math.max(0, t - 0.05));
  const to = trackPosition(track, Math.min(8, t + 0.05));
  const dx = to[0] - from[0],
    dz = to[1] - from[1];
  const dt = Math.min(8, t + 0.05) - Math.max(0, t - 0.05);
  const speed = Math.hypot(dx, dz) / dt;
  const teamHeading = actor.side === "dark" ? 0 : Math.PI;
  const heading = clip.groundCarries ? runningBearing(track, t, teamHeading)
    : speed > 0.16 ? Math.atan2(dz, dx) : teamHeading;
  return { x, z, speed, heading };
}

// A stopped player stays facing the last run. At a reversal they turn their hips over several steps.
// Segment bearings belong to the immutable track and are reused while scrubbing or replaying.
const trackBearings = new WeakMap<RunTrack, number[]>();
function runningBearing(track: RunTrack, t: number, teamHeading: number) {
  let bearings = trackBearings.get(track);
  if (!bearings) {
    bearings = [];
    for (let i = 0; i < track.length - 1; i++) {
      const dx = track[i + 1][0] - track[i][0], dz = track[i + 1][1] - track[i][1];
      bearings[i] = Math.hypot(dx, dz) > 0.12 ? Math.atan2(dz, dx) : bearings[i - 1] ?? teamHeading;
    }
    trackBearings.set(track, bearings);
  }
  const interval = 8 / (track.length - 1);
  const boundary = Math.round(t / interval);
  if (boundary <= 0) return bearings[0];
  if (boundary >= bearings.length) return bearings[bearings.length - 1];
  const turnWindow = Math.min(.46, interval/2);
  const w = smooth(within((t - boundary * interval + turnWindow) / (2*turnWindow), 0, 1));
  return bearings[boundary - 1] + angleDelta(bearings[boundary - 1], bearings[boundary]) * w;
}

/** Horizontal boot and glove positions are deterministic in metres and are shared by event and ball samplers. */
export function contactPoint(
  clip: PhysicalEyeTestClip,
  actor: EyeTestActor,
  t: number,
  height: number,
  bearing?: number,
  reachSide?: "left" | "right",
): GroundPoint {
  const move = locomotion(clip, actor, t);
  const { x, z } = move;
  const heading = bearing ?? move.heading;
  const lead = height > 1.35 ? 0.09 : height > 0.42 ? 0.32 : 0.24;
  const foot = rigSideForFilm(clip, actorContactSide(clip, actor));
  const lateral = reachSide ? (rigSideForFilm(clip, reachSide) === "right" ? -0.27 : 0.27) : height > 0.42 ? 0 : foot === "right" ? -0.1 : 0.1;
  return [
    rounded(x + lead * Math.cos(heading) - lateral * Math.sin(heading)),
    rounded(z + lead * Math.sin(heading) + lateral * Math.cos(heading)),
  ];
}

export function recordGroundCarries(clip: PhysicalEyeTestClip): GroundCarry[] {
  const carries: GroundCarry[] = [];
  const players = new Map(clip.actors.map(actor => [actor.id, actor]));
  let holder: string | undefined = clip.firstOwner;
  let start = 0, grounded = clip.initialBallHeight < 0.2;
  let received: GroundPoint | undefined;
  let settleTime: number | undefined;
  function record(end: number, release?: GroundPoint) {
    const actor = holder && players.get(holder);
    if (!actor || !grounded || end - start < 0.02) return;
    const touches = [{ at: start, point: received ?? contactPoint(clip, actor, start, 0.11) }];
    let last = trackPosition(clip.tracks[actor.id], start);
    // First establish a short touch into stride. Leave time to plant and pass even during a quick exchange.
    const cadence = clip.ground.indoor ? 0.43 : 0.56;
    const firstTouch = received ? settleTime ?? cadence : Math.min(cadence, (end - start) / 2);
    for (let t = start + firstTouch; t < end - 0.39; t += cadence) {
      const position = trackPosition(clip.tracks[actor.id], t);
      const firstAdjustment = settleTime !== undefined && t === start + firstTouch;
      if (!firstAdjustment && Math.hypot(position[0] - last[0], position[1] - last[1]) < 0.48) continue;
      const at = rounded(t);
      if (clip.events.some(event => event.actorId === actor.id && !(firstAdjustment && event.at===start && event.kind==="receive") && !carryCompatible(event) &&
        Math.abs(at - event.at) < event.span / 2 + 0.045)) continue;
      touches.push({ at, point: contactPoint(clip, actor, at, 0.11) });
      last = position;
    }
    touches.push({ at: end, point: release ?? contactPoint(clip, actor, end, 0.11) });
    carries.push({ actorId: actor.id, touches, timedContacts: true });
  }
  for (const leg of clip.ballTravel) {
    if (leg.fromId === holder) record(leg.start, leg.from);
    holder = leg.toId;
    grounded = leg.landing === "boot";
    start = leg.end;
    received = leg.to;
    settleTime = leg.settleTime;
  }
  record(clip.duration);
  return carries;
}
