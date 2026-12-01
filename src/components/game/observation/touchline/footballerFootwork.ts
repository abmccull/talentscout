import { MathUtils } from "three";
import { athleteIdentityHash } from "./athleteAppearance";
import { strideCycleMetres, trackPosition } from "@/engine/observation/touchlineMotion";
import type { GroundPoint, RunTrack } from "@/engine/observation/touchlineFilmTypes";

type Point = { x: number; y: number; z: number };
export type BootStep = { point: Point; support: number; lift: number; toeOff?: number };
export interface FootballStep {
  phase: number;
  moving: number;
  hipsHeading: number;
  upperBodyTurn: number;
  left: BootStep;
  right: BootStep;
  forwardLoad: number;
  lateralLoad: number;
}

// The recorded trajectory belongs to the game. Place each sole on that actual curved
// path, rather than running a treadmill walk under hips that might be turning sideways.
// The table is built once per shirt. Its samples are independent of replay direction.
const HZ = 30;
const BEARING_HZ = 12;
const angleBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export function planFootballSteps(track: RunTrack, duration: number, shirt: number,
  bearingAt: (t: number) => number, outfield = true, identity?: string, positionAt?: (seconds: number) => GroundPoint,
  carriedBallAt?: (seconds: number) => { x: number; z: number } | undefined,
  planAroundBall = false) {
  const style = identity === undefined ? undefined : athleteIdentityHash(identity);
  const strideScale = style === undefined ? 1 : .96 + (style & 255) / 255 * .08;
  const stanceScale = style === undefined ? 1 : .96 + ((style >>> 8) & 255) / 255 * .08;
  const last = Math.round(duration * HZ);
  const nodes = Array.from({ length: last + 1 }, (_, i) => {
    const [x, z] = positionAt ? positionAt(i / HZ) : trackPosition(track, i / HZ);
    return { x, z, cycles: 0, dx: 0, dz: 0, speed: 0, ax: 0, az: 0, moving: 0 };
  });
  nodes[0].cycles = style === undefined ? (shirt % 4) * .25 : ((style >>> 16) & 255) / 256;
  for (let i = 0; i <= last; i++) {
    const n = nodes[i], lo = Math.max(0, i - 1), hi = Math.min(i + 1, last);
    const rate = HZ / (hi - lo);
    n.dx = (nodes[hi].x - nodes[lo].x) * rate;
    n.dz = (nodes[hi].z - nodes[lo].z) * rate;
    n.speed = Math.hypot(n.dx, n.dz);
  }
  for (let i = 0; i <= last; i++) {
    const lo = Math.max(0, i - 3), hi = Math.min(last, i + 3);
    nodes[i].ax = (nodes[hi].dx - nodes[lo].dx) * HZ / (hi - lo);
    nodes[i].az = (nodes[hi].dz - nodes[lo].dz) * HZ / (hi - lo);
    if (i) {
      const node = nodes[i], previous = nodes[i - 1];
      const distance = Math.hypot(node.x - previous.x, node.z - previous.z);
      const speed = Math.max(.25, node.speed);
      const braking = Math.max(0, -(node.ax * node.dx + node.az * node.dz) / speed);
      const turning = Math.abs(node.ax * node.dz - node.az * node.dx) / speed;
      // The approach to a cut puts the next footprint closer before changing bearing.
      const shorten = style === undefined ? 0 : .18 * MathUtils.smoothstep(braking + turning * .55, 1.1, 7.5);
      node.cycles = previous.cycles + distance / (strideCycleMetres(distance * HZ) * strideScale * (1 - shorten));
    }

    // Weight transfer spans several frames on either side of a halt. A sharply
    // braking root can cross both speed thresholds in one frame, while the
    // loaded leg is still finishing its stride. Bake that handoff for seeking.
    const settleFrames = 6;
    let weights = 0;
    for (let k = Math.max(0, i - settleFrames); k <= Math.min(last, i + settleFrames); k++) {
      const weight = settleFrames + 1 - Math.abs(k - i);
      nodes[i].moving += MathUtils.smoothstep(nodes[k].speed, 0.05, 0.8) * weight;
      weights += weight;
    }
    nodes[i].moving /= weights;
  }
  // A runner plays the ball across their body. Give the feet their travel lane
  // while the chest can still turn toward the pass. Bound both turn rates so a
  // check across the rear shoulder remains continuous on either side of ±π.
  const facing: { hips: number; correction: number; upper: number }[] = [];
  for (let i = 0; i <= Math.round(duration * BEARING_HZ); i++) {
    const t = i / BEARING_HZ, node = nodes[Math.min(last, Math.round(t * HZ))];
    const sight = bearingAt(t);
    // A goalkeeper shuffles across the goalmouth square to the ball at speed.
    const run = outfield ? 0.8 * MathUtils.smoothstep(node.speed, 1.85, 3.7) : 0;
    const vx = Math.cos(sight) * (1 - run) + (node.dx / (node.speed || 1)) * run;
    const vz = Math.sin(sight) * (1 - run) + (node.dz / (node.speed || 1)) * run;
    const previous = facing[i - 1];
    const target = Math.hypot(vx, vz) < 0.12 ? previous?.hips ?? sight : Math.atan2(vz, vx);
    const hips = previous ? previous.hips + MathUtils.clamp(angleBetween(previous.hips, target),
      -5.4 / BEARING_HZ, 5.4 / BEARING_HZ) : target;
    const correction = angleBetween(sight, hips);
    const upper = MathUtils.clamp(correction, -0.95, 0.95);
    facing.push({ hips, correction, upper: previous
      ? previous.upper + MathUtils.clamp(upper - previous.upper, -3.8 / BEARING_HZ, 3.8 / BEARING_HZ)
      : upper });
  }
  function facingAt(seconds: number) {
    const tick = MathUtils.clamp(seconds * BEARING_HZ, 0, facing.length - 1);
    const i = Math.min(facing.length - 2, Math.floor(tick)), u = tick - i;
    const a = facing[i], b = facing[i + 1];
    return { hips: MathUtils.lerp(a.hips, b.hips, u),
      correction: a.correction + angleBetween(a.correction, b.correction) * u,
      upper: MathUtils.lerp(a.upper, b.upper, u) };
  }
  function indexAtCycle(value: number) {
    if (value < nodes[0].cycles) return Math.max(-HZ / 2, (value - nodes[0].cycles) / Math.max(0.002, nodes[1].cycles - nodes[0].cycles));
    if (value > nodes[last].cycles) return last + Math.min(HZ / 2, (value - nodes[last].cycles) / Math.max(0.002, nodes[last].cycles - nodes[last - 1].cycles));
    let lo = 0, hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (nodes[mid].cycles < value) lo = mid;
      else hi = mid;
    }
    return lo + (value - nodes[lo].cycles) / Math.max(0.000001, nodes[hi].cycles - nodes[lo].cycles);
  }
  const makeFootprints = (side: -1 | 1) => {
    const offset = side < 0 ? 0.5 : 0;
    const first = Math.floor(nodes[0].cycles - offset);
    const end = Math.floor(nodes[last].cycles - offset) + 1;
    const prints = Array.from({ length: end - first + 1 }, (_, i) => {
      const strike = first + i + offset;
      const start = nodes[MathUtils.clamp(Math.round(indexAtCycle(strike)), 0, last)];
      // Walking includes double support. At speed the planting window shrinks and both
      // feet can leave the ground between steps.
      // Match the change of gait in the rig. The captured runner has already pushed
      // off after 22–25% of a cycle. Pinning the foot through the old walking
      // interval pulled the trailing leg dead straight before it could recover.
      const run = MathUtils.smoothstep(start.speed, 1.55, 3.2);
      const stance = MathUtils.lerp(side < 0 ? 0.63 : 0.65, side < 0 ? 0.247 : 0.224, run);
      const mid = indexAtCycle(strike + stance * MathUtils.lerp(0.5, 0.38, run));
      const j = MathUtils.clamp(Math.floor(mid), 0, last - 1);
      const heading = facingAt(mid / HZ).hips;
      const width = stanceScale * side * MathUtils.lerp(0.14, 0.095, MathUtils.smoothstep(start.speed, 1.5, 4.2));
      let x = MathUtils.lerp(nodes[j].x, nodes[j + 1].x, mid - j) + Math.sin(heading) * width;
      let z = MathUtils.lerp(nodes[j].z, nodes[j + 1].z, mid - j) - Math.cos(heading) * width;
      if (carriedBallAt && planAroundBall) {
        // A checking player's chest can face across the dribble. A sidestep in
        // chest space alone can put the footprint farther along the ball's path.
        const balls = [];
        for (let k = 0; k <= 6; k++) {
          const ball = carriedBallAt(indexAtCycle(strike + stance * k / 6) / HZ);
          if (ball) balls.push(ball);
        }
        if (balls.length) {
          // Reach from the same-side hip while the sole is actually loaded.
          // By the last quarter of stance the heel rises and the hips have
          // already travelled beyond the planted sole.
          const hipAt = (u: number) => {
            const tick = MathUtils.clamp(indexAtCycle(strike + stance * u), 0, last);
            const n = nodes[Math.round(tick)], h = facingAt(tick / HZ).hips;
            return { x: n.x + Math.sin(h) * width, z: n.z - Math.cos(h) * width };
          };
          const footprint = reachableFootprint(x, z, heading, balls, hipAt(.13), hipAt(.76));
          x = footprint.x;
          z = footprint.z;
        }
      } else if (carriedBallAt) {
        // Put the entire stance beside the owner's rolling ball. The stance
        // footprint is chosen once so clearing the shoe never slides a planted leg.
        const rightX = Math.sin(heading), rightZ = -Math.cos(heading);
        let shiftPlus = 0, shiftMinus = 0;
        for (let k = 0; k <= 5; k++) {
          const ball = carriedBallAt(indexAtCycle(strike + stance * k / 5) / HZ);
          if (!ball) continue;
          const dx = ball.x - x, dz = ball.z - z;
          const forward = Math.cos(heading) * dx + Math.sin(heading) * dz;
          const end = Math.max(0, forward - .14, -.09 - forward);
          if (end >= .19) continue;
          const cross = rightX * dx + rightZ * dz;
          const needed = Math.sqrt(.19 * .19 - end * end);
          shiftPlus = Math.max(shiftPlus, cross + needed);
          shiftMinus = Math.max(shiftMinus, -cross + needed);
        }
        const shift = MathUtils.clamp(shiftPlus < shiftMinus ? shiftPlus : -shiftMinus, -.22, .22);
        x += rightX * shift;
        z += rightZ * shift;
      }
      return { x, z, stance };
    });
    return (cycles: number, speed: number): BootStep => {
      const local = cycles - offset, k = Math.floor(local), phase = local - k;
      const from = prints[k - first], next = prints[k - first + 1];
      if (phase <= from.stance) {
        const u = phase / from.stance;
        return { point: { x: from.x, y: 0.009, z: from.z }, lift: 0,
          toeOff: MathUtils.smoothstep(u, .73, .99),
          support: MathUtils.smoothstep(u, 0, 0.16) * (1 - MathUtils.smoothstep(u, 0.73, 1)) };
      }
      const swing = (phase - from.stance) / (1 - from.stance);
      const ease = MathUtils.smoothstep(swing, 0, 1);
      const lift = Math.sin(Math.PI * swing) ** 2;
      const height = MathUtils.lerp(0.062, 0.255, MathUtils.smoothstep(speed, 1, 5.7)) * lift;
      return { point: { x: MathUtils.lerp(from.x, next.x, ease), y: 0.009 + height, z: MathUtils.lerp(from.z, next.z, ease) }, lift, support: 0 };
    };
  };
  const left = makeFootprints(-1), right = makeFootprints(1);
  return (seconds: number, heading: number): FootballStep => {
    const where = MathUtils.clamp(seconds * HZ, 0, last);
    const i = Math.min(last - 1, Math.floor(where)), u = where - i;
    const a = nodes[i], b = nodes[i + 1];
    const cycles = MathUtils.lerp(a.cycles, b.cycles, u);
    const speed = MathUtils.lerp(a.speed, b.speed, u);
    const ax = MathUtils.lerp(a.ax, b.ax, u), az = MathUtils.lerp(a.az, b.az, u);
    const body = facingAt(seconds), hipsHeading = heading + body.correction;
    return { phase: cycles * 2 * Math.PI, moving: MathUtils.lerp(a.moving, b.moving, u),
      hipsHeading, upperBodyTurn: body.upper,
      left: left(cycles, speed), right: right(cycles, speed),
      forwardLoad: MathUtils.clamp((ax * Math.cos(hipsHeading) + az * Math.sin(hipsHeading)) / 9.81, -0.5, 0.52),
      lateralLoad: MathUtils.clamp((ax * Math.sin(hipsHeading) - az * Math.cos(hipsHeading)) / 9.81, -0.5, 0.5) };
  };
}

type PitchPosition = { x: number; z: number };

/** Choose the smallest reachable detour before heel strike. The fixed point is
 * shared by the entire loaded interval, including playback in reverse. */
function reachableFootprint(x: number, z: number, heading: number, balls: PitchPosition[],
  start: PitchPosition, end: PitchPosition): PitchPosition {
  const forwardX = Math.cos(heading), forwardZ = Math.sin(heading);
  function cost(px: number, pz: number) {
    let intrusion = 0;
    for (const b of balls) {
      const dx = b.x - px, dz = b.z - pz;
      const along = dx * forwardX + dz * forwardZ;
      const side = Math.abs(dx * forwardZ - dz * forwardX);
      const fromShoe = Math.hypot(Math.max(0, along - .15, -.095 - along), Math.max(0, side - .065));
      intrusion = Math.max(intrusion, .135 - fromShoe);
    }
    // At heel strike and toe-off the hips must still be able to pass above this sole.
    const overreach = Math.max(0, Math.hypot(px - start.x, pz - start.z) - .37,
      Math.hypot(px - end.x, pz - end.z) - .37);
    return 70 * intrusion ** 2 + 35 * overreach ** 2 + (px - x) ** 2 + (pz - z) ** 2;
  }
  let best = cost(x, z), result = {x, z};
  if (best < .0001) return result;
  for (let radius = .04; radius <= .28; radius += .04) {
    for (let k = 0; k < 16; k++) {
      const angle = heading + k * Math.PI / 8;
      const px = x + radius * Math.cos(angle), pz = z + radius * Math.sin(angle);
      const score = cost(px, pz);
      if (score < best) { best = score; result = {x: px, z: pz}; }
    }
  }
  return result;
}
