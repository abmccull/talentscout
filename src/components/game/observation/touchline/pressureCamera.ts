import { Vector3 } from "three";
import { clearSightline, frameCamera } from "./filmCamera";

type Point = { x: number; z: number };
type Sample = { actors: Record<string, Point>; ball: Point & { y?: number }; ownerId?: string };
type Frame = ReturnType<typeof frameCamera>;

export function frameGroup(frame: Frame, samples: Sample[], subjects: string[], aspect: number, ballRadius?: number) {
  const position = new Vector3(frame.position.x, frame.position.y, frame.position.z);
  const target = new Vector3(frame.target.x, frame.target.y, frame.target.z);
  const points = samples.flatMap(sample =>
    [{ centre: new Vector3(sample.ball.x, sample.ball.y ?? .11, sample.ball.z), halfWidth: ballRadius ?? 0 }, ...subjects.flatMap(id => {
      const actor = sample.actors[id];
      // The revised watch includes shoulders, feet and the arms in a running
      // stride. The old director framed the centreline of each actor.
      const halfWidth = ballRadius === undefined ? 0 : .52;
      return actor ? [0, 1.94].map(y => ({ centre: new Vector3(actor.x, y, actor.z), halfWidth })) : [];
    })]);
  // Frame on the film plane. An outlet close to the camera occupies much more
  // of the picture than another at the same distance on the far side of the pitch.
  let halfAngle = 0;
  for (let iteration = 0; iteration < 3; iteration++) {
    const forward = target.clone().sub(position).normalize();
    const right = new Vector3(-forward.z, 0, forward.x).normalize();
    const up = right.clone().cross(forward);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const point of points) {
      const ray = point.centre.clone().sub(position);
      const depth = Math.max(1, ray.dot(forward));
      const x = ray.dot(right) / depth, y = ray.dot(up) / depth;
      minX = Math.min(minX, x - point.halfWidth / depth); maxX = Math.max(maxX, x + point.halfWidth / depth);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if (iteration < 2) {
      const depth = target.distanceTo(position);
      target.addScaledVector(right, (minX + maxX) * .5 * depth)
        .addScaledVector(up, (minY + maxY) * .5 * depth);
    } else halfAngle = Math.max(Math.max(-minX, maxX) / aspect, -minY, maxY) / .82;
  }
  return { ...frame, target: { x: target.x, y: target.y, z: target.z },
    fov: Math.min(100, Math.max(frame.fov * .84, Math.atan(halfAngle) * 360 / Math.PI)) };
}

/** One physical seat from the first off-ball look through the touch. Establish
 * the passer and arriving marker, then tighten on the passing lane as the ball travels. */
export function directPressureCamera(
  sampleAt: (time: number) => Sample, receiverId: string, markerId: string, at: number,
  outletId: string | undefined, length: number, width: number, aspect: number, release = .88,
) {
  const contact = sampleAt(at);
  const receiver = contact.actors[receiverId];
  if (!receiver || !contact.actors[markerId]) return;
  const opening = [0, release * .5, release, release + .12].map(sampleAt);
  const contacts = [-.55, -.25, 0, .25, .55].map(offset => sampleAt(Math.max(0, at + offset)));
  const side = clearSightline("touchline", [...contacts, ...opening], receiverId, length, width, aspect);
  const seat = { x: receiver.x, z: receiver.z };
  const base = frameCamera("touchline", receiver, undefined, receiver, length, width, aspect, side, seat);
  const duel = [receiverId, markerId];
  const support = outletId && contact.actors[outletId] ? [...duel, outletId] : duel;
  return { at, release, side, seat, opening: frameGroup(base, opening, duel, aspect),
    frame: frameGroup(base, contacts, support, aspect) };
}

export function easeFrame(first: Frame, last: Frame, fraction: number): Frame {
  if (fraction <= 0) return first;
  if (fraction >= 1) return last;
  const t = fraction * fraction * (3 - 2 * fraction);
  const mix = (a: number, b: number) => a + (b - a) * t;
  return { position: first.position, target: { x: mix(first.target.x, last.target.x),
    y: mix(first.target.y, last.target.y), z: mix(first.target.z, last.target.z) },
    near: mix(first.near, last.near), fov: mix(first.fov, last.fov) };
}

/** The film clock determines every frame, including the first frame after a direct seek. */
export function holdPressureCamera(play: Frame, shot: NonNullable<ReturnType<typeof directPressureCamera>>, seconds: number): Frame {
  const arrive = shot.at - .55;
  if (seconds < arrive) return easeFrame(shot.opening, shot.frame,
    (seconds - shot.release) / Math.max(.05, arrive - shot.release));
  return easeFrame(shot.frame, play, (seconds - shot.at - .65) / 1.4);
}
