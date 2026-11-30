import { MathUtils } from "three";
import { strideCycleMetres, trackPosition } from "@/engine/observation/touchlineMotion";
import type { RunTrack } from "@/engine/observation/touchlineFilmTypes";

type Point = { x: number; y: number; z: number };
export type BootStep = { point: Point; support: number; lift: number };
export interface FootballStep {
  phase: number;
  left: BootStep;
  right: BootStep;
  forwardLoad: number;
  lateralLoad: number;
}

// The recorded trajectory belongs to the game. Place each sole on that actual curved
// path, rather than running a treadmill walk under hips that might be turning sideways.
// The table is built once per shirt. Its samples are independent of replay direction.
const HZ = 30;
export function planFootballSteps(track: RunTrack, duration: number, shirt: number, bearingAt: (t: number) => number) {
  const last = Math.round(duration * HZ);
  const nodes = Array.from({ length: last + 1 }, (_, i) => {
    const [x, z] = trackPosition(track, i / HZ);
    return { x, z, cycles: 0, dx: 0, dz: 0, speed: 0, ax: 0, az: 0 };
  });
  nodes[0].cycles = (shirt % 4) * 0.25;
  for (let i = 0; i <= last; i++) {
    const n = nodes[i], lo = Math.max(0, i - 1), hi = Math.min(i + 1, last);
    const rate = HZ / (hi - lo);
    n.dx = (nodes[hi].x - nodes[lo].x) * rate;
    n.dz = (nodes[hi].z - nodes[lo].z) * rate;
    n.speed = Math.hypot(n.dx, n.dz);
    if (i) {
      const previous = nodes[i - 1];
      const distance = Math.hypot(n.x - previous.x, n.z - previous.z);
      n.cycles = previous.cycles + distance / strideCycleMetres(distance * HZ);
    }
  }
  for (let i = 0; i <= last; i++) {
    const lo = Math.max(0, i - 3), hi = Math.min(last, i + 3);
    nodes[i].ax = (nodes[hi].dx - nodes[lo].dx) * HZ / (hi - lo);
    nodes[i].az = (nodes[hi].dz - nodes[lo].dz) * HZ / (hi - lo);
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
      const stance = MathUtils.lerp(0.63, 0.28, MathUtils.smoothstep(start.speed, 1.35, 4.5));
      const mid = indexAtCycle(strike + stance / 2);
      const j = MathUtils.clamp(Math.floor(mid), 0, last - 1);
      const heading = bearingAt(MathUtils.clamp(mid / HZ, 0, duration));
      const width = side * MathUtils.lerp(0.14, 0.095, MathUtils.smoothstep(start.speed, 1.5, 4.2));
      const x = MathUtils.lerp(nodes[j].x, nodes[j + 1].x, mid - j) + Math.sin(heading) * width;
      const z = MathUtils.lerp(nodes[j].z, nodes[j + 1].z, mid - j) - Math.cos(heading) * width;
      return { x, z, stance };
    });
    return (cycles: number, speed: number): BootStep => {
      const local = cycles - offset, k = Math.floor(local), phase = local - k;
      const from = prints[k - first], next = prints[k - first + 1];
      if (phase <= from.stance) {
        const u = phase / from.stance;
        return { point: { x: from.x, y: 0.009, z: from.z }, lift: 0,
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
    return { phase: cycles * 2 * Math.PI, left: left(cycles, speed), right: right(cycles, speed),
      forwardLoad: MathUtils.clamp((ax * Math.cos(heading) + az * Math.sin(heading)) / 9.81, -0.5, 0.52),
      lateralLoad: MathUtils.clamp((ax * Math.sin(heading) - az * Math.cos(heading)) / 9.81, -0.5, 0.5) };
  };
}
