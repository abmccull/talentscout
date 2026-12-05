import { observationPitchGeometry } from "../world/observationPitchGeometry";
import type { GroundSnapshot } from "../world/observationGroundTypes";
import type { BallSegmentV3, BallEvent, KeeperOutcome, BallVector as Point3, BallJourney, EyeTestClipV2, GroundPoint, TouchlineSample } from "./touchlineFilmTypes";
import { contactPoint, recordGroundCarries, rounded, trackPosition, within } from "./touchlineTracks";
import { absorbDelivery, keeperCarryTurn } from "./keeperRead";
export { resolveKeeperRead } from "./keeperRead";

type Pitch = ReturnType<typeof observationPitchGeometry>;
export type { BallSegmentV3, KeeperOutcome } from "./touchlineFilmTypes";
const gravity = 9.81;
const zero = (): Point3 => [0, 0, 0];
const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vecAt = (p: Point3, v: Point3, t: number): Point3 => [p[0] + v[0] * t, p[1] + v[1] * t, p[2] + v[2] * t];
function location(s: BallSegmentV3, t: number): Point3 {
  return vecAt(vecAt(s.p, s.v, t), s.a, (t * t) / 2);
}
const distance = (from: GroundPoint, to: GroundPoint) => Math.hypot(to[0] - from[0], to[1] - from[1]);
const asCentre = (height: number, radius: number) => radius + Math.max(0, height - 0.11);
const rollingResistance: Record<GroundSnapshot["surface"], number> = {
  grass: 1.25,
  artificial: 0.96,
  wood: 0.66,
  resin: 0.72,
  clay: 1.38,
  concrete: 0.78,
  asphalt: 1.08,
};
function resistance(g: GroundSnapshot) {
  return rollingResistance[g.surface] * (g.condition === "soft" ? 1.4 : g.condition === "damp" ? 0.88 : 1);
}
export { resistance as rollingDeceleration };

/** Keep the receiver's first adjustment tied to the actual arrival. Throws need time to descend;
 * a return under pressure and an invitation to run onto a pass have different release weights. */
function weightReleases(clip: EyeTestClipV2) {
  for (const [index, path] of clip.ballTravel.entries()) {
    const receiver = clip.actors.find((a) => a.id === path.toId);
    if (!receiver || path.aimPoint || path.landing !== "boot" || clip.restart || clip.pressureReception?.at === path.end) continue;
    const release = clip.events.find((e) => e.actorId === path.fromId && e.at === path.start);
    const reception = clip.events.find((e) => e.actorId === receiver.id && e.at === path.end);
    const next = clip.ballTravel[index + 1];
    // A simultaneous redirection is a single physical action for both trajectories.
    if (
      !release ||
      !reception ||
      (next && next.start === path.end) ||
      (index && clip.ballTravel[index - 1].end === path.start)
    )
      continue;
    const thrown = release.kind === "throw";
    if (!thrown && (path.lift > 0.08 || release.kind !== "kick" || release.capture)) continue;
    const length = distance(path.from, path.to);
    const nearest = Math.min(
      ...clip.actors
        .filter((a) => a.side !== receiver.side)
        .map((a) => distance(trackPosition(clip.tracks[a.id], path.start), path.to)),
    );
    const returning = clip.ballTravel[index - 1]?.fromId === path.toId;
    const pace = thrown ? 9 : nearest < 3.2 || returning ? 13.8 : length > 17 ? 17.1 : 8.4;
    const deadline = Math.min(7.97, next ? next.start - 0.145 : 7.97);
    if (deadline < path.start + 0.12) continue;
    const oldEnd = path.end;
    let target = path.to;
    for (let n = 0; n < 3; n++) {
      const travelTime = distance(path.from, target) / (pace * (clip.ground.condition === "soft" ? 0.88 : 1));
      const floor = thrown ? Math.sqrt((2 * Math.max(0, path.startHeight - path.endHeight)) / gravity) + 0.1 : 0.15;
      path.end = rounded(Math.min(deadline, path.start + Math.max(floor, travelTime)));
      target = contactPoint(clip, receiver, path.end, path.endHeight, reception.facing);
    }
    path.to = target;
    reception.at = path.end;
    if (clip.pressureReception?.at === oldEnd) clip.pressureReception.at = path.end;
  }
}

function keeperHandling(clip: EyeTestClipV2, forced?: KeeperOutcome) {
  const index = clip.ballTravel.findIndex((j) => j.landing === "hands");
  if (index < 0 || clip.officialFixture) return;
  const arrival = clip.ballTravel[index];
  const keeper = clip.actors.find((a) => a.id === arrival.toId);
  const save = clip.events.find((e) => e.actorId === keeper?.id && e.at === arrival.end);
  if (!keeper || !save) return;
  const originalNext = clip.ballTravel[index + 1];
  const wasParry = originalNext?.start === arrival.end;
  const lostToRunner = wasParry && clip.actors.some((a) => a.id === originalNext.toId && a.role === "runner");
  const outcome = forced ?? (clip.performanceRevision === 2 ? save.handling : undefined) ?? (lostToRunner ? "drop" : wasParry ? "parry" : "catch");
  const facing = save.facing ?? Math.atan2(arrival.from[1] - arrival.to[1], arrival.from[0] - arrival.to[0]);
  const set = trackPosition(clip.tracks[keeper.id], arrival.start);
  const side = -(arrival.to[0] - set[0]) * Math.sin(facing) + (arrival.to[1] - set[1]) * Math.cos(facing);
  save.reachSide ??= side < 0 ? "right" : "left";
  save.facing = facing;
  Object.assign(save, { handling: outcome });
  save.capture = outcome === "miss" ? "saveAttempt" : "save";
  // An unreachable delivery keeps its original line, even when the keeper is well off it.
  const measuredLowCross = clip.performanceRevision === 2 && arrival.aimPoint && arrival.endHeight < .65;
  if (!measuredLowCross && (clip.performanceRevision !== 2 || outcome !== "miss" || forced)) {
    arrival.to = contactPoint(clip, keeper, arrival.end, arrival.endHeight, facing, save.reachSide);
  }
  if (outcome === "catch" && !wasParry) return;
  if (outcome === "parry" && wasParry && clip.performanceRevision !== 2) {
    originalNext.from = arrival.to;
    originalNext.startHeight = arrival.endHeight;
    return;
  }
  clip.events = clip.events.filter((e) => e.at <= arrival.end);
  clip.ballTravel.length = index + 1;
  if (outcome === "catch") {
    save.description = "closes both gloves around the ball and draws it into the chest.";
    return;
  }
  if (outcome === "miss") {
    save.description = "reaches for the cross; the ball travels past the glove.";
    save.kind = "dive";
    arrival.landing = "free";
    delete arrival.toId;
    // Ball takes the same line as the catch; the keeper's reach fails this time.
    return;
  }
  const dropped = outcome === "drop";
  save.description = dropped
    ? "brings both gloves to the ball, then spills it at their feet."
    : "meets the cross with one glove and pushes it wide.";
  const lateral = save.reachSide === "right" ? -1 : 1;
  const end = Math.min(clip.duration, rounded(arrival.end + 0.22));
  const dt = end - arrival.end;
  if (dt <= 0) return;
  let transfer = 1;
  if (clip.performanceRevision === 2) {
    const travel = Math.max(.001, arrival.end - arrival.start);
    const descent = (arrival.endHeight - arrival.startHeight) / travel - gravity * travel / 2;
    const impactSpeed = Math.hypot(distance(arrival.from, arrival.to) / travel, descent);
    // A firm palm sends a hard delivery farther, while a soft cross stays nearby.
    transfer = within(impactSpeed / 11.5, .6, 1.4);
  }
  const forwardSpeed = (dropped ? 1.25 : 2.4) * transfer;
  const sideSpeed = (dropped ? 0.48 : 4.2) * transfer;
  const dx = forwardSpeed * Math.cos(facing) - lateral * sideSpeed * Math.sin(facing);
  const dz = forwardSpeed * Math.sin(facing) + lateral * sideSpeed * Math.cos(facing);
  clip.ballTravel.push({
    start: arrival.end,
    end,
    fromId: keeper.id,
    from: arrival.to,
    to: [arrival.to[0] + dt * dx, arrival.to[1] + dt * dz],
    startHeight: arrival.endHeight,
    endHeight: Math.max(0.11, arrival.endHeight + (dropped ? -0.45 : 1.1) * transfer * dt - (gravity * dt * dt) / 2),
    lift: 0.12,
    drag: 0,
    landing: "free",
  });
}

/** A private copy for new recordings, leaving archived v2 input bit-for-bit intact. */
export function prepareBallPerformance(source: EyeTestClipV2, outcome?: KeeperOutcome): EyeTestClipV2 {
  const clip: EyeTestClipV2 = {
    ...source,
    ballTravel: source.ballTravel.map((j) => ({ ...j })),
    events: source.events.map((e) => ({ ...e })),
    ...(source.restart && { restart: { ...source.restart } }),
    ...(source.pressureReception && { pressureReception: { ...source.pressureReception } }),
  };
  keeperHandling(clip, outcome);
  weightReleases(clip);
  // The sphere's centre meets the inward playing face of the chosen board.
  const field = observationPitchGeometry(clip.ground);
  const restart=clip.restart;
  if (restart?.rollEndsAt!==undefined) {
    const roll=clip.ballTravel.find(j=>j.landing==="free" && j.end===restart.rollEndsAt);
    if (roll) {
      // The final boot pose can change the release by a centimetre or two. Time the crossing
      // against that actual trajectory and the instant the whole ball passes the stripe.
      const length=distance(roll.from,roll.to), span=roll.end-roll.start;
      const drag=Math.min(resistance(clip.ground),2*length/(span*span));
      const speed=length/span+.5*drag*span;
      const fraction=within((field.halfWidth+field.ballRadius-Math.abs(roll.from[1]))/
        Math.max(.001,Math.abs(roll.to[1])-Math.abs(roll.from[1])),0,1);
      const crossing=2*length*fraction/(speed+Math.sqrt(Math.max(0,speed*speed-2*drag*length*fraction)));
      restart.outAt=rounded(roll.start+crossing);
    }
  }
  if (clip.ground.boundary === "boards" && field.barrier) {
    for (const [i, j] of clip.ballTravel.entries()) {
      const rebound = clip.ballTravel[i + 1];
      if (j.landing === "free" && rebound?.start === j.end && Math.abs(j.to[1]) > field.halfWidth - 0.3) {
        j.to = [j.to[0], Math.sign(j.to[1]) * (field.barrier.halfWidth - field.ballRadius)];
        rebound.from = j.to;
      }
    }
  }
  clip.events.sort((a, b) => a.at - b.at);
  clip.groundCarries = recordGroundCarries(clip);
  return clip;
}

function endpointSegment(
  start: number,
  end: number,
  from: Point3,
  to: Point3,
  airborne: boolean,
  resistanceMps2: number,
  radius: number,
  event: BallEvent,
  ownerId?: string,
): BallSegmentV3 {
  const dt = end - start,
    dx = to[0] - from[0],
    dz = to[2] - from[2],
    length = Math.hypot(dx, dz);
  // Approaches meeting a still boot must never reverse before contact.
  const deceleration = airborne ? 0 : Math.min(resistanceMps2, (2 * length) / (dt * dt));
  const a: Point3 = [
    length ? (-dx / length) * deceleration : 0,
    airborne ? -gravity : 0,
    length ? (-dz / length) * deceleration : 0,
  ];
  const v: Point3 = [dx / dt - (a[0] * dt) / 2, (to[1] - from[1]) / dt - (a[1] * dt) / 2, dz / dt - (a[2] * dt) / 2];
  const spinScale = airborne ? (event === "throw" ? 0.1 : 0.32) : 1;
  const omega: Point3 = [
    (v[2] * spinScale) / radius,
    airborne ? 0.22 * (v[2] - v[0]) : 0,
    (-v[0] * spinScale) / radius,
  ];
  return {
    start,
    end,
    event,
    p: from,
    v,
    a,
    omega,
    ...(!airborne && { angularAcceleration: [a[2] / radius, 0, -a[0] / radius] as Point3 }),
    ...(ownerId && { ownerId }),
  };
}

interface Surface {
  event: BallEvent;
  gap(p: Point3): number;
  normal(p: Point3): Point3;
  restitution: number;
}
function unit(x: number, y: number, z: number): Point3 {
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
}
function obstacles(field: Pitch, ground: GroundSnapshot): Surface[] {
  const r = field.ballRadius,
    surfaces: Surface[] = [];
  surfaces.push({
    event: "ground",
    gap: (p) => p[1] - r,
    normal: () => [0, 1, 0],
    restitution: ground.ball === "lowBounce" ? 0.31 : ground.condition === "soft" ? 0.42 : 0.58,
  });
  for (const side of [-1, 1]) {
    const gx = side * field.halfLength;
    for (const flank of [-1, 1]) {
      const gz = flank * field.goalHalfWidth;
      const postDelta = (p: Point3): Point3 => [p[0] - gx, Math.max(0, p[1] - field.goalHeight), p[2] - gz];
      surfaces.push({
        event: "post",
        gap: (p) => Math.hypot(...postDelta(p)) - r - field.postRadius,
        normal: (p) => unit(...postDelta(p)),
        restitution: 0.68,
      });
    }
    const barDelta = (p: Point3): Point3 => [
      p[0] - gx,
      p[1] - field.goalHeight,
      p[2] - within(p[2], -field.goalHalfWidth, field.goalHalfWidth),
    ];
    surfaces.push({
      event: "crossbar",
      gap: (p) => Math.hypot(...barDelta(p)) - r - field.crossbarRadius,
      normal: (p) => unit(...barDelta(p)),
      restitution: 0.66,
    });
    const back = field.halfLength + field.goalDepth;
    const behind = (p: Point3) => side * p[0] - field.halfLength;
    const netTop = (depth: number) => field.goalHeight * (1 - (0.43 * depth) / field.goalDepth);
    // Back, side and sloping roof of the actual rendered net.
    surfaces.push({
      event: "net",
      gap: (p) =>
        Math.abs(p[2]) <= field.goalHalfWidth && p[1] <= netTop(field.goalDepth) ? back - side * p[0] - r : Infinity,
      normal: () => [-side, 0, 0],
      restitution: 0.12,
    });
    for (const flank of [-1, 1])
      surfaces.push({
        event: "net",
        gap: (p) =>
          behind(p) > 0 && behind(p) < field.goalDepth && p[1] < netTop(behind(p))
            ? Math.abs(p[2] - flank * field.goalHalfWidth) - r
            : Infinity,
        normal: (p) => [0, 0, Math.sign(p[2] - flank * field.goalHalfWidth)],
        restitution: 0.16,
      });
    const slope = (0.43 * field.goalHeight) / field.goalDepth;
    surfaces.push({
      event: "net",
      gap: (p) =>
        behind(p) > 0 && behind(p) < field.goalDepth && Math.abs(p[2]) < field.goalHalfWidth
          ? Math.abs(netTop(behind(p)) - p[1]) / Math.hypot(1, slope) - r
          : Infinity,
      normal: (p) => {
        const sign = Math.sign(p[1] - netTop(behind(p)));
        return unit(sign * side * slope, sign, 0);
      },
      restitution: 0.13,
    });
    const barrier = field.barrier;
    if (barrier) {
      const event = ground.boundary === "boards" ? "board" : "wall";
      surfaces.push({
        event,
        gap: (p) =>
          p[1] - r <= barrier.height && (!barrier.goalOpening || Math.abs(p[2]) + r >= field.goalHalfWidth)
            ? barrier.halfLength - side * p[0] - r
            : Infinity,
        normal: () => [-side, 0, 0],
        restitution: 0.64,
      });
      surfaces.push({
        event,
        gap: (p) => (p[1] - r <= barrier.height ? barrier.halfWidth - side * p[2] - r : Infinity),
        normal: () => [0, 0, -side],
        restitution: 0.64,
      });
    }
    // The whole ball crosses the line. A line changes its status, never its momentum.
    surfaces.push({
      event: "goalLine",
      gap: (p) => field.halfLength + r - side * p[0],
      normal: () => [-side, 0, 0],
      restitution: 1,
    });
    surfaces.push({
      event: "touchline",
      gap: (p) => field.halfWidth + r - side * p[2],
      normal: () => [0, 0, -side],
      restitution: 1,
    });
  }
  return surfaces;
}

/** Sweep short brackets and solve the first entering surface to sub-millimetre precision.
 * Store only impact intervals. Replay never runs a collision detector or a frame-dependent integrator. */
function firstImpact(s: BallSegmentV3, surfaces: Surface[]) {
  const duration = s.end - s.start;
  const steps = Math.max(1, Math.ceil(duration * Math.max(90, Math.hypot(...s.v) / 0.055)));
  let previous = s.p;
  for (let i = 1; i <= steps; i++) {
    const t = (i * duration) / steps,
      point = location(s, t);
    let impact: { time: number; surface: Surface } | undefined;
    for (const surface of surfaces) {
      if (surface.gap(point) > 0 || surface.gap(previous) <= 0) continue;
      let lo = ((i - 1) * duration) / steps,
        hi = t;
      for (let j = 0; j < 18; j++) {
        const mid = (lo + hi) / 2;
        if (surface.gap(location(s, mid)) > 0) lo = mid;
        else hi = mid;
      }
      if (dot(vecAt(s.v, s.a, hi), surface.normal(location(s, hi))) >= -0.00001) continue;
      if (!impact || hi < impact.time) impact = { time: hi, surface };
    }
    if (impact) return impact;
    previous = point;
  }
}

function continueFree(start: BallSegmentV3, ground: GroundSnapshot, until: number): BallSegmentV3[] {
  const field = observationPitchGeometry(ground),
    r = field.ballRadius;
  const surfaces = obstacles(field, ground),
    result: BallSegmentV3[] = [];
  let segment: BallSegmentV3 = { ...start, end: until };
  let rolling = segment.a[1] === 0 && segment.p[1] <= r + 0.001 && Math.abs(segment.v[1]) < 0.001;
  while (segment.end - segment.start > 0.000001) {
    if (rolling) {
      const speed = Math.hypot(segment.v[0], segment.v[2]);
      const drag = resistance(ground);
      if (speed < 0.00001) {
        result.push({
          ...segment,
          end: until,
          v: zero(),
          a: zero(),
          omega: zero(),
          angularAcceleration: undefined,
          event: "rest",
        });
        break;
      }
      segment.a = [(-segment.v[0] * drag) / speed, 0, (-segment.v[2] * drag) / speed];
      segment.omega = [segment.v[2] / r, 0, -segment.v[0] / r];
      segment.angularAcceleration = [segment.a[2] / r, 0, -segment.a[0] / r];
      segment.end = Math.min(until, segment.start + speed / drag);
    }
    const hit = firstImpact(segment, surfaces);
    if (!hit) {
      result.push(segment);
      if (segment.end < until)
        result.push({
          start: segment.end,
          end: until,
          event: "rest",
          p: location(segment, segment.end - segment.start),
          v: zero(),
          a: zero(),
          omega: zero(),
        });
      break;
    }
    const { time, surface } = hit,
      at = segment.start + time,
      p = location(segment, time);
    result.push({ ...segment, end: at });
    const v = vecAt(segment.v, segment.a, time),
      n = surface.normal(p);
    const crossed = surface.event === "goalLine" || surface.event === "touchline";
    if (!crossed) {
      const vn = dot(v, n);
      // Netting absorbs the tangential motion as well. A glancing post preserves it.
      const tangential = surface.event === "net" ? 0.35 : surface.event === "ground" ? 0.88 : 0.92;
      for (let i = 0; i < 3; i++) v[i] = tangential * (v[i] - vn * n[i]) - surface.restitution * vn * n[i];
      if (surface.event === "ground") {
        p[1] = r;
        if (v[1] < 0.58) {
          v[1] = 0;
          rolling = true;
        }
      }
    }
    segment = {
      start: at,
      end: until,
      event: surface.event,
      p,
      v,
      a: rolling ? zero() : [0, -gravity, 0],
      omega: crossed
        ? vecAt(segment.omega, segment.angularAcceleration ?? zero(), time)
        : [(v[2] * 0.32) / r, segment.omega[1] * 0.55, (-v[0] * 0.32) / r],
    };
  }
  return result;
}
function journeySegment(clip: EyeTestClipV2, j: BallJourney, index: number): BallSegmentV3 {
  const field = observationPitchGeometry(clip.ground),
    r = field.ballRadius;
  const e = clip.events.find((e) => e.actorId === j.fromId && Math.abs(e.at - j.start) < 0.0001);
  const prev = clip.ballTravel[index - 1];
  const redirected = prev?.end === j.start;
  const event: BallEvent =
    redirected && prev.landing === "hands"
      ? "parry"
      : redirected && prev.landing === "head"
        ? "header"
        : redirected && prev.landing === "free"
          ? "board"
          : e?.kind === "throw"
            ? "throw"
            : e?.kind === "receive" || redirected
              ? "touch"
              : "kick";
  const startHeight = asCentre(j.startHeight, r),
    endHeight = asCentre(j.endHeight, r);
  const airborne = Math.max(startHeight, endHeight) > r + 0.035 || j.lift >= 0.12;
  return endpointSegment(
    j.start,
    j.end,
    [j.from[0], startHeight, j.from[1]],
    [j.to[0], endHeight, j.to[1]],
    airborne,
    resistance(clip.ground),
    r,
    event,
  );
}

/** A dead ball still has a continuous position through the wait, pickup and replacement. */
function addRestartSegments(segments: BallSegmentV3[], seg: BallSegmentV3, restart: NonNullable<EyeTestClipV2["restart"]>, rollingEnd: GroundPoint, next: BallJourney, r: number) {
  // The ball's centre crosses the line before it stops. The marker collects it where the
  // rollout actually ended, then brings it back to the throw/kick spot before release.
  const t=restart.outAt-seg.start;
  if(t>0)segments.push({...seg,end:restart.outAt});
  if(seg.end>restart.outAt)segments.push({...seg,start:restart.outAt,p:location(seg,t),v:vecAt(seg.v,seg.a,t),
    omega:vecAt(seg.omega,seg.angularAcceleration??zero(),t),event:"touchline"});
  const resting:Point3=[rollingEnd[0],r,rollingEnd[1]],dest:Point3=[next.from[0],asCentre(next.startHeight,r),next.from[1]];
  if(seg.end<restart.readyAt)segments.push({start:seg.end,end:restart.readyAt,p:resting,v:zero(),a:zero(),omega:zero(),event:"rest"});
  const inHands=restart.kind==="throwIn";
  const placedAt=inHands?restart.takenAt:Math.min(restart.takenAt,restart.readyAt+.24);
  const half=(placedAt-restart.readyAt)/2;
  if(half>0) {
    const a=dest.map((q,i)=>(q-resting[i])/(half*half)) as Point3;
    const mid=restart.readyAt+half;
    const event=inHands?"hold":"touch";
    segments.push({start:restart.readyAt,end:mid,p:resting,v:zero(),a,omega:zero(),event,ownerId:restart.takerId});
    segments.push({start:mid,end:placedAt,p:vecAt(resting,a,.5*half*half),v:vecAt(zero(),a,half),
      a:a.map(v=>-v) as Point3,omega:zero(),event,ownerId:restart.takerId});
  }
  if(placedAt<restart.takenAt)segments.push({start:placedAt,end:restart.takenAt,p:dest,v:zero(),a:zero(),omega:zero(),event:"rest"});
}

export function recordBallSegments(clip: EyeTestClipV2, carryAroundKeeper = false): BallSegmentV3[] {
  const segments: BallSegmentV3[] = [];
  const field = observationPitchGeometry(clip.ground),
    r = field.ballRadius;
  for (const carry of clip.groundCarries ?? []) {
    for (let i = 1; i < carry.touches.length; i++) {
      const from = carry.touches[i - 1],
        to = carry.touches[i];
      if (to.at <= from.at) continue;
      segments.push(
        endpointSegment(
          from.at,
          to.at,
          [from.point[0], r, from.point[1]],
          [to.point[0], r, to.point[1]],
          false,
          resistance(clip.ground),
          r,
          "touch",
          carry.actorId,
        ),
      );
    }
  }
  for (const [index, j] of clip.ballTravel.entries()) {
    if (j.end <= j.start || j.start >= clip.duration) continue;
    const seg = journeySegment(clip, j, index);
    const next = clip.ballTravel[index + 1];
    const restart=clip.restart;
    if (restart?.rollEndsAt===j.end && j.landing==="free" && next?.start===restart.takenAt && j.start<restart.outAt && restart.outAt<=j.end) {
      addRestartSegments(segments,seg,restart,j.to,next,r);
    } else if (j.landing === "free" && !next) {
      // The recorded free endpoint gives the initial direction and weight. Only a physical event can stop it.
      const flight = continueFree(seg, clip.ground, clip.duration);
      const missedGlove = clip.performanceRevision === 2 && clip.events.some(event => event.handling === "miss" && event.at === j.end);
      if (missedGlove) {
        // Keep the incoming interval identical to a held catch from the same cross. Its uninterrupted
        // continuation carries position, velocity and spin through the missed reach, without an impact.
        const n = flight.findIndex(s => s.start < j.end && s.end > j.end);
        if (n >= 0) {
          const s = flight[n],dt = j.end - s.start;
          flight.splice(n,1,{...s,end:j.end},{...s,start:j.end,event:"flight",p:location(s,dt),v:vecAt(s.v,s.a,dt),
            omega:vecAt(s.omega,s.angularAcceleration ?? zero(),dt)});
        }
      }
      segments.push(...flight);
    } else segments.push(seg);
    if (j.landing === "hands" && j.toId && (!next || next.start > j.end + 0.001)) {
      const id = j.toId,
        keeper = clip.actors.find((a) => a.id === id)!;
      const end = next?.start ?? clip.duration;
      const chest = asCentre(0.94, r);
      // Absorb, draw the hands into the body, then travel with it. Knots fall on the existing track
      // landmarks. Both the exact catch and the subsequent throw have identical endpoints to their flight.
      const gather = Math.min(end, j.end + 0.48);
      const holdFacing = clip.events.find((e) => e.actorId === id && e.at === j.end)?.facing;
      let first = j.end;
      let previous: Point3 = [j.to[0], asCentre(j.endHeight, r), j.to[1]];
      if (clip.performanceRevision === 2 && !clip.officialFixture) {
        const centre = next && gather === end ? next.from : contactPoint(clip, keeper, gather, .94, holdFacing);
        const height = next && gather === end ? asCentre(next.startHeight,r) : chest;
        const later = contactPoint(clip, keeper, Math.min(8, gather + .04), .94, holdFacing);
        const span = Math.min(.04, 8 - gather);
        const velocity: Point3 = span > 0 && gather < end ? [(later[0]-centre[0])/span, 0, (later[1]-centre[1])/span] : zero();
        const dest: Point3 = [centre[0],height,centre[1]];
        const grip = absorbDelivery(seg,gather,dest,velocity,id,r);
        if (grip.length) { segments.push(...grip); first = gather; previous = dest; }
      }
      const turnStart = Math.max(gather, end - .48);
      const turn = carryAroundKeeper && !clip.officialFixture && next?.fromId === id && next.startHeight > .3
        ? keeperCarryTurn(clip.tracks[id], turnStart, end, contactPoint(clip, keeper, turnStart, .94, holdFacing), next.from)
        : undefined;
      const times = [
        first,
        gather,
        ...Array.from({ length: 8 }, (_, k) => k + 1).filter((t) => t > gather && t < (turn ? turnStart : end)),
        ...(turn?.times ?? []),
        end,
      ];
      for (let i = 1; i < times.length; i++) {
        const from = times[i - 1],
          to = times[i];
        if (to - from < 0.000001) continue;
        const point = to === end && next ? next.from : turn && to >= turnStart ? turn.point(to)
          : contactPoint(clip, keeper, to, 0.94, holdFacing);
        const height = to === end && next ? asCentre(next.startHeight, r) : chest;
        const dest: Point3 = [point[0], height, point[1]];
        const dt = to - from;
        const v: Point3 = [(dest[0] - previous[0]) / dt, (dest[1] - previous[1]) / dt, (dest[2] - previous[2]) / dt];
        segments.push({ start: from, end: to, event: "hold", p: previous, v, a: zero(), omega: zero(), ownerId: id });
        previous = dest;
      }
    }
  }
  // Persist micrometre-scale coefficients: enough precision for the whole eight seconds,
  // without serializing the collision solver's floating-point noise into every saved career.
  const compact = (n: number) => Math.round(n * 1e6) / 1e6 || 0;
  for (const segment of segments) {
    segment.start = compact(segment.start);
    segment.end = compact(segment.end);
    for (const vector of [segment.p, segment.v, segment.a, segment.omega, segment.angularAcceleration]) {
      if (vector) for (let i = 0; i < 3; i++) vector[i] = compact(vector[i]);
    }
  }
  return segments.filter(s => s.end > s.start).sort((a, b) => a.start - b.start);
}

const spinOrigins = new WeakMap<readonly BallSegmentV3[], Point3[]>();
function spinAt(segments: readonly BallSegmentV3[], index: number, dt: number) {
  let origins = spinOrigins.get(segments);
  if (!origins) {
    let origin: Point3 = zero();
    origins = segments.map((s) => {
      const start = origin,
        t = s.end - s.start;
      origin = vecAt(vecAt(start, s.omega, t), s.angularAcceleration ?? zero(), (t * t) / 2);
      return start;
    });
    spinOrigins.set(segments, origins);
  }
  const s = segments[index];
  return vecAt(vecAt(origins[index], s.omega, dt), s.angularAcceleration ?? zero(), (dt * dt) / 2);
}

export function sampleBallSegments(segments: readonly BallSegmentV3[], seconds: number) {
  let low = 0,
    high = segments.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (segments[mid].start <= seconds) low = mid + 1;
    else high = mid;
  }
  const index = low - 1,
    s = segments[index];
  if (!s || seconds > s.end || (seconds === s.end && s.end < 8)) return;
  const dt = seconds - s.start;
  const [x, y, z] = location(s, dt);
  const [rx, ry, rz] = spinAt(segments, index, dt);
  return { ball: { x, y, z }, ownerId: s.ownerId, spin: { x: rx, y: ry, z: rz } };
}

const allowedEvents: readonly BallEvent[] = [
  "kick",
  "flight",
  "touch",
  "throw",
  "header",
  "parry",
  "ground",
  "post",
  "crossbar",
  "board",
  "wall",
  "net",
  "goalLine",
  "touchline",
  "rest",
  "hold",
];
const triple = (v: unknown) =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
export function validateBallSegments(value: unknown, ids?: ReadonlySet<string>): value is BallSegmentV3[] {
  if (!Array.isArray(value) || !value.length || value.length > 512) return false;
  let end = 0;
  for (const s of value) {
    if (
      !s ||
      typeof s !== "object" ||
      !allowedEvents.includes(s.event) ||
      !Number.isFinite(s.start) ||
      !Number.isFinite(s.end) ||
      s.start < end - 0.000001 ||
      s.start < 0 ||
      s.end > 8 ||
      s.start >= s.end ||
      !triple(s.p) ||
      !triple(s.v) ||
      !triple(s.a) ||
      !triple(s.omega) ||
      (s.angularAcceleration !== undefined && !triple(s.angularAcceleration)) ||
      (s.ownerId !== undefined && (typeof s.ownerId !== "string" || (ids && !ids.has(s.ownerId))))
    )
      return false;
    end = s.end;
  }
  return true;
}

type ReactionClip = Pick<EyeTestClipV2, "ballTravel" | "events" | "actors" | "tracks" | "ground">;
interface Reaction {
  id: string;
  starts: number;
  destination: GroundPoint;
  pace: number;
}
const reactionsByFilm = new WeakMap<readonly BallSegmentV3[], Reaction[]>();
function looseReactions(clip: ReactionClip, segments: readonly BallSegmentV3[]): Reaction[] {
  const free = clip.ballTravel.at(-1);
  if (
    !free ||
    free.landing !== "free" ||
    !clip.events.some((e) => e.capture === "shoot" || e.capture === "save" || e.capture === "saveAttempt")
  )
    return [];
  const attempt = clip.events.findLast((e) => e.capture === "saveAttempt" || e.capture === "save");
  const shot = clip.events.findLast((e) => e.capture === "shoot");
  const ball = sampleBallSegments(segments, Math.min(8, free.end + 1.05));
  if (!ball) return [];
  const centre: GroundPoint = [ball.ball.x, ball.ball.z];
  const field = observationPitchGeometry(clip.ground);
  const shooter = shot?.actorId ?? clip.ballTravel.findLast((j) => j.landing === "hands")?.fromId ?? free.fromId;
  const shirt = clip.actors.find((a) => a.id === shooter);
  const nearby = clip.actors
    .filter((a) => a.side !== shirt?.side && a.position !== "GK")
    .sort(
      (a, b) =>
        distance(trackPosition(clip.tracks[a.id], free.end), free.to) -
        distance(trackPosition(clip.tracks[b.id], free.end), free.to),
    )[0]?.id;
  const ids = [attempt?.actorId, shooter, nearby].filter((id): id is string => !!id);
  const crossed = segments.some((s) => s.start <= free.end + 1 && (s.event === "goalLine" || s.event === "touchline"));
  return [...new Set(ids)].map((id, i) => {
    const starts = Math.min(8, free.end + [0.29, 0.19, 0.34][i]);
    const target: GroundPoint = [
      within(centre[0], -field.halfLength + 0.4, field.halfLength - 0.4),
      within(centre[1], -field.halfWidth + 0.4, field.halfWidth - 0.4),
    ];
    const origin = trackPosition(clip.tracks[id], starts);
    const fraction = crossed ? [0.36, 0.23, 0.29][i] : [0.58, 0.74, 0.85][i];
    return {
      id,
      starts,
      destination: [origin[0] + (target[0] - origin[0]) * fraction, origin[1] + (target[1] - origin[1]) * fraction],
      pace: crossed ? 2.3 : 4.3,
    };
  });
}

/** Use only a completed contact to trigger pursuit. The keeper recovers, the shooter follows the
 * result and the nearest defender closes for a loose ball, easing off when it has gone out. */
export function applyLooseBallReactions(
  clip: ReactionClip,
  segments: readonly BallSegmentV3[],
  t: number,
  sample: TouchlineSample,
) {
  let reactions = reactionsByFilm.get(segments);
  if (!reactions) {
    reactions = looseReactions(clip, segments);
    reactionsByFilm.set(segments, reactions);
  }
  for (const { id, starts, destination, pace } of reactions) {
    const dt = t - starts,
      pose = sample.actors[id];
    if (dt <= 0 || !pose) continue;
    const origin = trackPosition(clip.tracks[id], starts),
      d = distance(origin, destination);
    const duration = within((d / pace) * 1.5, 0.6, 3.6);
    const u = Math.min(1, dt / duration),
      ease = u * u * (3 - 2 * u);
    const intended: GroundPoint = [
      origin[0] + (destination[0] - origin[0]) * ease,
      origin[1] + (destination[1] - origin[1]) * ease,
    ];
    const blend = within(dt / 0.38, 0, 1);
    pose.x += (intended[0] - pose.x) * blend;
    pose.z += (intended[1] - pose.z) * blend;
    const speed = (d * (6 * u - 6 * u * u)) / duration;
    pose.speed += (speed - pose.speed) * blend;
    const gaze = Math.atan2(sample.ball.z - pose.z, sample.ball.x - pose.x);
    const bearing = Math.atan2(destination[1] - origin[1], destination[0] - origin[0]);
    const target = speed > 0.45 ? bearing : gaze;
    pose.heading += Math.atan2(Math.sin(target - pose.heading), Math.cos(target - pose.heading)) * blend;
    pose.travelHeading = bearing;
    pose.headTurn = within(Math.atan2(Math.sin(gaze - pose.heading), Math.cos(gaze - pose.heading)), -0.9, 0.9) * blend;
    if (!pose.motion || dt > 0.56) {
      pose.pose = pose.speed > 0.23 ? "run" : "idle";
      pose.motion = undefined;
      const actor = clip.actors.find((a) => a.id === id)!;
      pose.gaitPhase = (actor.shirt * 0.25 + (d * ease) / 2.05) % 1;
    }
  }
  return sample;
}
