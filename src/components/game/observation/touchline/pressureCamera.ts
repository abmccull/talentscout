import { Vector3 } from "three";
import { clearSightline, frameCamera } from "./filmCamera";

type Point = { x: number; z: number };
type Sample = { actors: Record<string, Point>; ball: Point; ownerId?: string };
type Frame = ReturnType<typeof frameCamera>;

/** A fixed seat and lens for the shoulder check, boot contact and first response.
 * All framing decisions use the visible shirts and ball, independent of the outcome. */
export function directPressureCamera(
  sampleAt: (time: number) => Sample, receiverId: string, markerId: string, at: number,
  teams: ReadonlyMap<string, string>, length: number, width: number, aspect: number,
) {
  const contact = sampleAt(at);
  const receiver = contact.actors[receiverId];
  if (!receiver || !contact.actors[markerId]) return;
  const otherShirts = Object.entries(contact.actors).filter(([id]) => id !== receiverId && teams.get(id) === teams.get(receiverId));
  const distance = (point: Point) => Math.hypot(point.x - receiver.x, point.z - receiver.z);
  const outlet = otherShirts.sort((a, b) => distance(a[1]) - distance(b[1]))[0];
  const subjects = [receiverId, markerId];
  if (outlet && distance(outlet[1]) < 16) subjects.push(outlet[0]);
  const samples = [-.55, -.25, 0, .25, .55].map(offset => sampleAt(Math.max(0, at + offset)));
  const seat = { x: receiver.x, z: receiver.z };
  const side = clearSightline("touchline", samples, receiverId, length, width, aspect);
  const frame = frameCamera("touchline", receiver, undefined, receiver, length, width, aspect, side, seat);
  const position = new Vector3(frame.position.x, frame.position.y, frame.position.z);
  const target = new Vector3(receiver.x, .96, receiver.z);
  const points = samples.flatMap(sample =>
    [new Vector3(sample.ball.x, .11, sample.ball.z), ...subjects.flatMap(id => {
      const actor = sample.actors[id];
      return actor ? [new Vector3(actor.x, 0, actor.z), new Vector3(actor.x, 1.94, actor.z)] : [];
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
      const ray = point.clone().sub(position);
      const depth = Math.max(1, ray.dot(forward));
      const x = ray.dot(right) / depth, y = ray.dot(up) / depth;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if (iteration < 2) {
      const depth = target.distanceTo(position);
      target.addScaledVector(right, (minX + maxX) * .5 * depth)
        .addScaledVector(up, (minY + maxY) * .5 * depth);
    } else halfAngle = Math.max(Math.max(-minX, maxX) / aspect, -minY, maxY) / .82;
  }
  frame.target = { x: target.x, y: target.y, z: target.z };
  frame.fov = Math.min(100, Math.max(frame.fov * .84, Math.atan(halfAngle) * 360 / Math.PI));
  // Remain beyond the near pitch barrier even when the camera pans into the wide outlet.
  return { at, side, seat, frame };
}

/** Ease into the shot ahead of contact and follow open play again after it.
 * This depends only on the film clock, so a direct seek gives the same picture. */
export function holdPressureCamera(play: Frame, shot: NonNullable<ReturnType<typeof directPressureCamera>>, seconds: number): Frame {
  const t = Math.max(0, Math.min(1, (seconds - shot.at + 1.75) / 1.1, (shot.at + 2.05 - seconds) / 1.4));
  const hold = t * t * (3 - 2 * t);
  if (!hold) return play;
  const mix = (a: number, b: number) => a + (b - a) * hold;
  return {
    position: play.position,
    target: { x: mix(play.target.x, shot.frame.target.x), y: mix(play.target.y, shot.frame.target.y),
      z: mix(play.target.z, shot.frame.target.z) },
    near: mix(play.near, shot.frame.near),
    fov: mix(play.fov, shot.frame.fov),
  };
}
