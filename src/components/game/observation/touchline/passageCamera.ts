import { sampleTouchlineFilm, type EyeTestPossession, type TouchlineSample } from "@/engine/observation/eyeTestPossessions";
import type { PhysicalEyeTestClip } from "@/engine/observation/touchlineFilmTypes";
import { cameraPan, clearSightline, frameCamera, framePossession, type LensAngle } from "./filmCamera";
import { directPressureCamera, easeFrame, frameGroup, holdPressureCamera } from "./pressureCamera";

type Frame = ReturnType<typeof frameCamera>;

/** A high delivery can rise above a lens composed on the grass. Widen just enough
 * for the whole ball to clear the frame edge, including the near clipping plane. */
export function includeBall(frame: Frame, ball: TouchlineSample["ball"], aspect: number): Frame {
  const origin = frame.position, aim = frame.target;
  const dx = aim.x - origin.x, dy = aim.y - origin.y, dz = aim.z - origin.z;
  const horizontal = Math.hypot(dx, dz);
  const length = Math.hypot(dx, dy, dz);
  const x = ball.x - origin.x, y = ball.y - origin.y, z = ball.z - origin.z;
  const depth = (x * dx + y * dy + z * dz) / length;
  if (depth <= .15 || horizontal < .001) return frame;
  const side = (z * dx - x * dz) / horizontal;
  const up = (y * horizontal - (x * dx + z * dz) * dy / horizontal) / length;
  const halfSpan = Math.max((Math.abs(side) + .12) / aspect, Math.abs(up) + .12);
  const needed = 2 * Math.atan2(halfSpan, .86 * depth) * 180 / Math.PI;
  const near = Math.min(frame.near, Math.max(.1, depth - .14));
  return needed <= frame.fov && near === frame.near ? frame : { ...frame, fov: Math.max(frame.fov, needed), near };
}

function closestOpponent(subject: string, sample: TouchlineSample, sides: ReadonlyMap<string, string>) {
  const player = sample.actors[subject];
  let nearest: string | undefined;
  let distance = 14;
  for (const [id, other] of Object.entries(sample.actors)) {
    if (sides.get(id) === sides.get(subject)) continue;
    const separation = Math.hypot(player.x - other.x, player.z - other.z);
    if (separation < distance) { distance = separation; nearest = id; }
  }
  return nearest;
}

/** In a decoy passage, the available space is evidence. Include the defender who
 * chose the lane, even if another player is nearer the ball. */
function decoyReception(clip: PhysicalEyeTestClip) {
  if (clip.v !== 3 || clip.family !== "decoyRun") return;
  const runner = clip.actors.find(a => a.role === "runner");
  const marker = clip.actors.find(a => a.role === "marker");
  const touch = clip.contacts.find(c => c.actorId === runner?.id && c.motion === "receive");
  if (runner && marker && touch) return { receiverId: runner.id, markerId: marker.id, at: touch.at };
}

/** Compose once per seat and aspect ratio. Interpolating the same frames makes a seek
 * and a live pan agree, independent of frame rate or previous camera selection. */
function composePassageCamera(film: EyeTestPossession, aspect: number) {
  const clip = film.clip;
  if (clip.v === 1) throw new Error("A physical pitch is required");
  const { lengthM: length, widthM: width } = clip.ground;
  const sampleAt = (t: number) => sampleTouchlineFilm(film, t);
  const spacing = .25;
  const samples = Array.from({ length: 1 + clip.duration / spacing }, (_, i) => sampleAt(i * spacing));
  const sides = new Map(clip.actors.map(actor => [actor.id, actor.side]));
  const keepers = new Set(clip.actors.filter(actor => actor.position === "GK").map(actor => actor.id));
  const ballAnchors = samples.map(sample => sample.ball);
  const playAnchors = samples.map(sample => framePossession(sample, sides));
  const contactSights = clip.v === 3 ? clip.contacts.filter(c => c.motion !== "dribble").flatMap(c =>
    [-.12, 0, .12].map(offset => ({
      sample: sampleAt(Math.min(clip.duration, Math.max(0, c.at + offset))),
      actorId: c.actorId,
      weight: (c.motion === "save" || c.motion === "shoot" ? 24 : 4) * (offset === 0 ? 2 : 1),
    }))) : [];
  // Take up a seat with a clear view of a keeper meeting a high delivery. The
  // same approach gets the same treatment for a catch, a parry or a missed cross.
  const keeperAction = clip.v === 3 ? clip.contacts.find(c => c.motion === "save" &&
    clip.ballTravel.some(j => Math.abs(j.end - c.at) < .3 && j.lift > .5)) : undefined;
  const keeperSeat = keeperAction && samples[0].actors[keeperAction.actorId];
  const sightlines = new Map<string, number>();
  const subjectFrames = new Map<string, Frame[]>();
  const contact = clip.pressureReception ?? decoyReception(clip);
  const pressure = contact && directPressureCamera(sampleAt, contact.receiverId, contact.markerId, contact.at,
    clip.pressureReception ? clip.actors.find(actor => actor.role === "outlet")?.id : undefined,
    length, width, aspect, clip.ballTravel.find(j => j.toId === contact.receiverId && Math.abs(j.end - contact.at) < .01)?.start ?? clip.ballTravel[0]?.start);

  return (time: number, sample: TouchlineSample, target: string | null, angle: LensAngle) => {
    const subject = target && sample.actors[target] ? target : null;
    const shot = angle === "touchline" && (!subject || subject === contact?.receiverId || subject === contact?.markerId) ? pressure : undefined;
    const key = angle + ":" + (subject ?? "");
    let side = shot?.side ?? sightlines.get(key);
    if (side === undefined) {
      const focal = subject ?? keeperAction?.actorId ?? null;
      side = clearSightline(angle, samples, focal, length, width, aspect, subject ? [] : contactSights);
      sightlines.set(key, side);
    }
    const seat = shot?.seat ?? (subject && samples[0].actors[subject] || keeperSeat || samples[0].ball);
    const t = time / spacing;
    let play: Frame;
    if (subject && !keepers.has(subject)) {
      let frames = subjectFrames.get(key);
      if (!frames) {
        frames = samples.map((at, i) => {
          const actor = at.actors[subject];
          const base = frameCamera(angle, at.ball, actor, actor, length, width, aspect, side, seat);
          // A distant ball cannot explain a runner's contest. Hold that runner and their marker.
          const nearby = Math.hypot(actor.x - at.ball.x, actor.z - at.ball.z) <= 17;
          const opponent = closestOpponent(subject, at, sides);
          const coverage = samples.slice(Math.max(0, i - 1), i + 2).map(s => ({
            actors: s.actors, ball: nearby ? s.ball : { ...s.actors[subject], y: .96 },
          }));
          return frameGroup(base, coverage, opponent ? [subject, opponent] : [subject], aspect);
        });
        subjectFrames.set(key, frames);
      }
      const index = Math.min(frames.length - 1, Math.floor(t));
      play = easeFrame(frames[index], frames[Math.min(frames.length - 1, index + 1)], t - index);
    } else {
      const pan = cameraPan(!subject && angle === "touchline" ? playAnchors : ballAnchors, t);
      play = frameCamera(angle, sample.ball, subject ? sample.actors[subject] : undefined, pan, length, width, aspect, side, seat);
    }
    const held = shot ? holdPressureCamera(play, shot, time) : play;
    return subject ? held : includeBall(held, sample.ball, aspect);
  };
}

// Keep only the most recent aspect. A resize releases the old seats and their samples.
const directors = new WeakMap<EyeTestPossession, { aspect: number; compose: ReturnType<typeof composePassageCamera> }>();
export function createPassageCamera(film: EyeTestPossession, aspect: number) {
  const prior = directors.get(film);
  if (prior?.aspect === aspect) return prior.compose;
  const compose = composePassageCamera(film, aspect);
  directors.set(film, { aspect, compose });
  return compose;
}
