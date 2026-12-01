import type { ObservationCameraAngle } from "@/engine/core/types";

export type FilmAngle = ObservationCameraAngle;
export type LensAngle = Exclude<FilmAngle, "tactical">;

export interface PlaybackClock {
  startedAt: number;
  startSeconds: number;
  endSeconds: number;
  rate?: number;
}

export function clockSeconds(clock: PlaybackClock, now: number): number {
  return Math.min(clock.endSeconds, clock.startSeconds + Math.max(0, now - clock.startedAt) * (clock.rate ?? 1) / 1000);
}

/** Step to the adjacent 60 Hz instant, including when the scout paused between frames. */
export function adjacentFilmFrame(seconds: number, direction: -1 | 1, start = 0, end = 8) {
  const position = seconds * 60;
  const frame = direction < 0 ? Math.ceil(position - 1e-7) - 1 : Math.floor(position + 1e-7) + 1;
  return Math.min(end, Math.max(start, frame / 60));
}

interface PlanPoint { x: number; z: number }

/** Frame the ball with its immediate pressure and a nearby passing option.
 * This samples shirts already in sight and also works during a free ball. */
export function framePossession(sample: SampledShirts, sides: ReadonlyMap<string, string>): PlanPoint {
  const relative = Object.entries(sample.actors).map(([id, actor]) => ({
    id, side: sides.get(id), x: actor.x - sample.ball.x, z: actor.z - sample.ball.z,
    distance: Math.hypot(actor.x - sample.ball.x, actor.z - sample.ball.z),
  })).sort((a, b) => a.distance - b.distance);
  const holder = relative.find(p => p.id === sample.ownerId) ?? relative[0];
  let x = sample.ball.x, z = sample.ball.z;
  if (!holder) return { x, z };
  for (const body of [relative.find(p => p.side !== holder.side),
    relative.find(p => p.side === holder.side && p.id !== holder.id)]) {
    if (!body) continue;
    // Continuous falloff keeps a distant stationary defender from pulling the
    // lens away from a break and avoids a hard cut when an option becomes available.
    const weight = .21 * Math.max(0,1 - (body.distance / 18) ** 2);
    x += body.x * weight;
    z += body.z * weight;
  }
  return { x, z };
}

/** A scout pans through a touch and catches up on a pass. A cubic spline over the
 * recorded ball positions gives the same continuous pan when seeking or replaying. */
export function cameraPan(points: readonly PlanPoint[], timeInSamples: number): PlanPoint {
  const t = Math.max(0, Math.min(points.length - 1, timeInSamples));
  const index = Math.floor(t);
  const u = t - index;
  const u2 = u * u;
  const u3 = u2 * u;
  const a = points[Math.max(0, index - 1)];
  const b = points[index];
  const c = points[Math.min(points.length - 1, index + 1)];
  const d = points[Math.min(points.length - 1, index + 2)];
  const w0 = (1 - u) ** 3 / 6;
  const w1 = (3 * u3 - 6 * u2 + 4) / 6;
  const w2 = (-3 * u3 + 3 * u2 + 3 * u + 1) / 6;
  const w3 = u3 / 6;
  return { x: a.x * w0 + b.x * w1 + c.x * w2 + d.x * w3,
    z: a.z * w0 + b.z * w1 + c.z * w2 + d.z * w3 };
}

/** All angles use the same sampled metre coordinates. Positive X attacks right
 * from the touchline and away from our goal-end camera. */
export function frameCamera(angle: LensAngle, ball: PlanPoint, tracked: PlanPoint | undefined,
  anchor: PlanPoint, lengthM: number, widthM: number, aspect: number, lateral?: number,
  tripod: PlanPoint = tracked ?? ball) {
  const focus = tracked ?? ball;
  // Let nearby play lead the shot while keeping a tracked off-ball run in view.
  const lead = (delta: number, limit: number) => Math.max(-limit, Math.min(limit, delta));
  const x = focus.x + lead(anchor.x - focus.x, tracked ? 5 : 2.4) * (tracked ? .55 : 1);
  const z = focus.z + lead(anchor.z - focus.z, tracked ? 3 : 1.6) * (tracked ? .55 : 1);
  const wide = angle === "wide";
  const behind = angle === "goalEnd";
  const fieldScale = Math.min(lengthM / 65, widthM / 40, 1);
  const span = wide ? 16 + fieldScale * 14 : 7.2 + fieldScale * 2.65;
  const goalLine = -lengthM / 2 - 2.5;
  const touchline = widthM / 2 + 1.8;
  const depth = behind ? tripod.x - goalLine : touchline - tripod.z;
  // A fixed place for the scout. Pan towards the followed player and use a
  // longer lens across a big pitch, rather than carrying the camera onto it.
  const bound = (v: number, half: number) => Math.max(-half, Math.min(half, v));
  const position = {
    x: behind ? goalLine : bound(tripod.x + depth * (lateral ?? -.24), lengthM / 2 - 1),
    y: wide ? 4 + fieldScale * 4 : Math.min(5.2, 2.85 + depth * .05),
    z: behind ? bound(tripod.z + depth * (lateral ?? .41), widthM / 2 - 1) : touchline,
  };
  // The lens can sit beyond a cage or sports hall. Start the camera frustum
  // just inside the near fence, keeping fences across the play in the shot.
  const clearance = (value: number, target: number, half: number) =>
    Math.abs(value) > half && value !== target ? (Math.abs(value) - half) / Math.abs(target - value) : 0;
  const entrance = Math.max(clearance(position.x, x, lengthM / 2 + 0.38), clearance(position.z, z, widthM / 2 + 0.38));
  const lensToFocus = Math.hypot(position.x - x, position.y - .96, position.z - z);
  const verticalSpan = span * (wide ? .95 : tracked ? .65 : .73) * Math.max(1, 1.72 / Math.max(aspect, .8));
  const fieldOfView = 2 * Math.atan2(verticalSpan / 2, lensToFocus) * 180 / Math.PI;
  return {
    target: { x, y: wide ? 0.65 : 0.96, z },
    position,
    near: Math.max(.15, Math.min(lensToFocus - 1.5, entrance * lensToFocus)),
    fov: Math.max(3.5, Math.min(80, fieldOfView)),
  };
}

interface SampledShirts {
  actors: Record<string, PlanPoint>;
  ball: PlanPoint & { y?: number };
  ownerId?: string;
}

/** Pick one shoulder of the same camera position for the whole take. Bodies
 * sometimes cross, but a defender should not cover the tracked shirt for an
 * entire passage. This only reads positions visible in this recording. */
export function clearSightline(angle: LensAngle, samples: readonly SampledShirts[], selectedId: string | null,
  lengthM: number, widthM: number, aspect: number,
  contacts: readonly { sample: SampledShirts; actorId: string; weight: number }[] = []): number {
  const sides = angle === "goalEnd" ? [.41, -.41, .68, -.68, .07] : [-.24, .24, -.53, .53, .04];
  let winner = sides[0], best = Infinity;
  for (const side of sides) {
    let cost = 0;
    const opening = samples[0];
    const tripod = selectedId && opening.actors[selectedId] || opening.ball;
    for (const sample of samples) {
      const id = selectedId ?? sample.ownerId;
      const target = id ? sample.actors[id] : sample.ball;
      if (!target) continue;
      const { position: camera } = frameCamera(angle, sample.ball, target, sample.ball, lengthM, widthM, aspect, side, tripod);
      const dx = camera.x - target.x, dz = camera.z - target.z, distance = Math.hypot(dx, dz);
      for (const [otherId, body] of Object.entries(sample.actors)) {
        if (id === otherId) continue;
        const x = body.x - target.x, z = body.z - target.z;
        const fraction = (x * dx + z * dz) / (distance * distance);
        if (fraction <= 0 || fraction >= 1) continue;
        const across = Math.abs(x * dz - z * dx) / distance;
        const torso = 0.95 * (1 - fraction) + camera.y * fraction;
        if (across <= .62 && torso <= 1.92) cost += (1 - across / .62) * 2;
        if (across <= .48 && camera.y * fraction <= 1.82) cost += 1 - across / .48;
      }
    }
    // A good seat for most of a passage can still put a shirt squarely between the
    // lens and the gloves. Check the actual height of the ball around each touch.
    const camera = frameCamera(angle, opening.ball, undefined, tripod, lengthM, widthM, aspect, side, tripod).position;
    for (const {sample, actorId, weight} of contacts) {
      if (selectedId && actorId !== selectedId) continue;
      const ball = sample.ball;
      const dx = camera.x - ball.x, dz = camera.z - ball.z;
      const distance = Math.hypot(dx, dz);
      if (distance < .01) continue;
      for (const [id, body] of Object.entries(sample.actors)) {
        if (id === actorId) continue;
        const x = body.x - ball.x, z = body.z - ball.z;
        const fraction = (x * dx + z * dz) / (distance * distance);
        if (fraction <= 0 || fraction >= 1) continue;
        const height = (ball.y ?? .11) * (1 - fraction) + camera.y * fraction;
        if (height < 0 || height > 1.94) continue;
        const across = Math.abs(x * dz - z * dx) / distance;
        cost += weight * Math.max(0, 1 - across / .63);
      }
    }
    if (cost < best) { best = cost; winner = side; }
  }
  return winner;
}
