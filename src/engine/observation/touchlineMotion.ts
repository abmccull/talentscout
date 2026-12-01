import { applyLooseBallReactions, sampleBallSegments } from "./ballPhysicsV3";
import type { EvidenceClassificationId } from "../core/types";
import type { EyeTestActor, EyeTestFact, EyeTestFrame } from "./legacyEyeTestFilm";
import type {
  CapturedMotion,
  PhysicalEyeTestClip,
  RecordedContact,
  FilmEvent,
  GroundCarry,
  GroundPoint,
  RunTrack,
  TouchlineActorPose,
  TouchlineSample,
} from "./touchlineFilmTypes";

export const rounded = (value: number) => Math.round(value * 1000) / 1000;
export const within = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export function evidenceTime(seconds: number, witnessedOnly = false) {
  const ticks = within(Number.isFinite(seconds) ? seconds : 0, 0, 8) * 20;
  return (witnessedOnly ? Math.floor(ticks) : Math.round(ticks)) / 20;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Distance covered by a full pair of steps, in pitch metres. */
export const strideCycleMetres = (speed: number) => within(0.82 + 0.43 * speed, 0.95, 3.8);
const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const smooth = (u: number) => u * u * (3 - 2 * u);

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

function locomotion(clip: PhysicalEyeTestClip, actor: EyeTestActor, t: number) {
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
  const w = smooth(within((t - boundary * interval + 0.46) / 0.92, 0, 1));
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
  const foot = clip.contactFeet?.[actor.id] ?? (actor.shirt % 2 ? "right" : "left");
  const lateral = reachSide ? (reachSide === "right" ? -0.27 : 0.27) : height > 0.42 ? 0 : foot === "right" ? -0.1 : 0.1;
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
  function record(end: number, release?: GroundPoint) {
    const actor = holder && players.get(holder);
    if (!actor || !grounded || end - start < 0.02) return;
    const touches = [{ at: start, point: received ?? contactPoint(clip, actor, start, 0.11) }];
    let last = trackPosition(clip.tracks[actor.id], start);
    // First establish a short touch into stride. Leave time to plant and pass even during a quick exchange.
    const cadence = clip.ground.indoor ? 0.43 : 0.56;
    const firstTouch = received ? cadence : Math.min(cadence, (end - start) / 2);
    for (let t = start + firstTouch; t < end - 0.39; t += cadence) {
      const position = trackPosition(clip.tracks[actor.id], t);
      if (Math.hypot(position[0] - last[0], position[1] - last[1]) < 0.48) continue;
      const at = rounded(t);
      if (clip.events.some(event => event.actorId === actor.id && !carryCompatible(event) &&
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
  }
  record(clip.duration);
  return carries;
}

function gaitAt(track: RunTrack, x: number, z: number, t: number, shirt: number) {
  const interval = 8 / (track.length - 1);
  const segment = Math.min(track.length - 2, Math.floor(t / interval));
  let cycles = (shirt % 4) / 4;
  for (let j = 0; j <= segment; j++) {
    const distance = Math.hypot(track[j + 1][0] - track[j][0], track[j + 1][1] - track[j][1]);
    const moved = j < segment ? distance : Math.hypot(x - track[j][0], z - track[j][1]);
    cycles += moved / strideCycleMetres(distance / interval);
  }
  return cycles % 1;
}

/** Trim overlapping event windows at the point where their normalized distance to contact is equal.
 * Both one-shots can then return to the underlying stride before the other begins. */
const gestureWindows = new WeakMap<FilmEvent[], Map<FilmEvent, {start: number; end: number}>>();
function gestureWindow(events: FilmEvent[], event: FilmEvent) {
  let windows = gestureWindows.get(events);
  if (!windows) {
    windows = new Map();
    for (const current of events) {
      let start = current.at - current.span / 2, end = current.at + current.span / 2;
      for (const other of events) {
        if (other.actorId !== current.actorId || other.at === current.at) continue;
        const boundary = current.at + (other.at - current.at) * current.span / (current.span + other.span);
        if (other.at < current.at) start = Math.max(start, boundary);
        else end = Math.min(end, boundary);
      }
      windows.set(current, { start, end });
    }
    gestureWindows.set(events, windows);
  }
  return windows.get(event)!;
}

function backgroundWeight(
  clip: PhysicalEyeTestClip, id: string, t: number, canCoexist: (event: FilmEvent) => boolean, contactAt?: number,
) {
  let blend = 1;
  for (const event of clip.events) {
    if (event.actorId !== id || canCoexist(event)) continue;
    const gap = Math.abs(t - event.at) - event.span / 2;
    // A quick prep touch can finish only a few frames before the swing. It still reaches the ball,
    // then hands the leg to the kicking action exactly at the start of its own envelope.
    const available = contactAt === undefined ? 0.2 : within(Math.abs(contactAt - event.at) - event.span / 2, 0.001, 0.2);
    blend = Math.min(blend, gap / available);
  }
  return smooth(within(blend, 0, 1));
}

const carryCompatible = (event: FilmEvent) =>
  !event.capture && event.kind !== "kick" && event.kind !== "receive" && event.kind !== "header" &&
  event.kind !== "throw" && event.kind !== "catch" && event.kind !== "dive";
const guardCompatible = (event: FilmEvent) =>
  !event.capture && (event.kind === "idle" || event.kind === "run" || event.kind === "jockey");

const pressureBootEvents = new WeakMap<FilmEvent[], FilmEvent[]>();
function actionEvents(clip: PhysicalEyeTestClip, id: string, t: number) {
  const pressure = clip.pressureReception;
  if (!pressure || (pressure.receiverId !== id && pressure.markerId !== id)) return clip.events;
  let touches = pressureBootEvents.get(clip.events);
  if (!touches) {
    touches = clip.events.filter(event => event.kind === "receive" || event.kind === "kick");
    pressureBootEvents.set(clip.events, touches);
  }
  // An observed run or a press can overlap a boot action. Let the secondary
  // stride play under the full approach/follow-through, even if the notes are 0.1s apart.
  return touches.some(event => event.actorId === id && Math.abs(t - event.at) <= event.span / 2)
    ? touches : clip.events;
}

function playerPose(clip: PhysicalEyeTestClip, actor: EyeTestActor, t: number): TouchlineActorPose {
  const move = locomotion(clip, actor, t);
  let pose: TouchlineActorPose["pose"] = move.speed > 0.22 ? "run" : "idle";
  let headTurn = 0;
  let bodyHeading = move.heading;
  // Integrated displacement gives a repeatable gait phase across changes of pace and camera cuts.
  const track = clip.tracks[actor.id];
  const i = Math.min(track.length - 2, Math.floor(t * (track.length - 1) / 8));
  let travel = Math.hypot(move.x - track[i][0], move.z - track[i][1]);
  for (let p = 1; p <= i; p++) travel += Math.hypot(track[p][0] - track[p - 1][0], track[p][1] - track[p - 1][1]);
  let phase = (travel / 1.55 + (actor.shirt % 4) / 4) % 1;
  const gaitPhase = clip.groundCarries && gaitAt(track, move.x, move.z, t, actor.shirt);
  let motion: CapturedMotion | undefined;
  let reachSide: "left" | "right" | undefined;
  let actionWeight: number | undefined;
  let best = Infinity;
  const timeline = actionEvents(clip, actor.id, t);
  for (const event of timeline) {
    if (event.actorId !== actor.id) continue;
    const distance = Math.abs(t - event.at) / (event.span / 2);
    if (distance > 1 || distance >= best) continue;
    const window = gaitPhase !== undefined ? gestureWindow(timeline, event) : undefined;
    if (window && (t < window.start || t > window.end)) continue;
    best = distance;
    pose = event.kind;
    phase = within((t - event.at) / event.span + 0.5, 0, 1);
    headTurn = (event.turn ?? 0) * Math.sin(phase * Math.PI);
    reachSide = event.reachSide;
    const delta = (event.facing ?? move.heading) - move.heading;
    bodyHeading = move.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * Math.sin(phase * Math.PI);
    if (window) {
      const fade = Math.min(0.18, event.at - window.start, window.end - event.at);
      actionWeight = smooth(within(Math.min(t - window.start, window.end - t) / fade, 0, 1));
      const kind = event.capture === "saveAttempt" ? "save" : event.capture ??
        (pose === "kick" ? "pass" : pose === "receive" ? "receive" : undefined);
      motion = kind && {
        kind, phase,
        weight: actionWeight,
        ...(event.capture !== "saveAttempt" && { contactAt: event.at }),
      };
    }
  }
  return {
    ...move,
    heading: bodyHeading,
    headTurn,
    pose,
    phase,
    foot: reachSide ?? clip.contactFeet?.[actor.id] ?? (actor.shirt % 2 ? "right" : "left"),
    ...(gaitPhase !== undefined && { gaitPhase, travelHeading: move.heading, actionWeight, motion }),
  };
}

function sampleCarry(clip: PhysicalEyeTestClip, holder: string, t: number, pose: TouchlineActorPose) {
  const carry = clip.groundCarries?.find(c => c.actorId === holder && t >= c.touches[0].at && t <= c.touches[c.touches.length - 1].at);
  if (!carry) return;
  const next = carry.touches.findIndex((touch, i) => i > 0 && touch.at >= t);
  if (next < 1) return;
  const previous = carry.touches[next - 1], following = carry.touches[next];
  const u = (t - previous.at) / (following.at - previous.at);
  const roll = u + (clip.ground.indoor ? 0.38 : 0.65) * u * (1 - u);
  if (!pose.motion && carry.touches.length > 2) {
    const contact = u < 0.5 ? next - 1 : next;
    // Only the interior knots are deliberate dribbles. The endpoints are receptions, releases, or a cut.
    const first = carry.touches[0].at, last = carry.touches[carry.touches.length - 1].at;
    const impact = contact > 0 && contact < carry.touches.length - 1 ? carry.touches[contact].at : undefined;
    const anchor = carry.timedContacts ? impact : undefined;
    const fade = anchor === undefined ? 0.35 : Math.min(0.35, anchor - first, last - anchor);
    const envelope = Math.min(t - first, last - t) / fade;
    const phase = (u + 0.5) % 1;
    // Each captured touch is a one-shot. Return to gait across the seam between its recovery and the next approach.
    const touchWeight = smooth(within(Math.min(phase, 1 - phase) / 0.2, 0, 1));
    pose.motion = { kind: "dribble", phase, weight: smooth(within(envelope, 0, 1)) * touchWeight *
      backgroundWeight(clip, holder, t, carryCompatible, anchor),
      ...(impact !== undefined && { contactAt: impact }) };
  }
  return { x: lerp(previous.point[0], following.point[0], roll), z: lerp(previous.point[1], following.point[1], roll), y: 0.11 };
}

function samplePlay(clip: PhysicalEyeTestClip, seconds: number): TouchlineSample {
  const t = within(seconds, 0, 8);
  const actors: TouchlineSample["actors"] = {};
  let holder: string | undefined = clip.firstOwner,
    height = clip.initialBallHeight;
  let free: GroundPoint | undefined;
  let gloveContact: number | undefined;
  for (const actor of clip.actors) actors[actor.id] = playerPose(clip, actor, t);
  if (clip.restart && t >= clip.restart.outAt && t < clip.restart.takenAt) {
    const restart = clip.restart;
    const progress = within((t - restart.outAt) / (restart.readyAt - restart.outAt), 0, 1);
    const boundary = restart.spot[1] + Math.sign(restart.spot[1]) * 0.36 * (1 - progress);
    const lift =
      restart.kind === "throwIn"
        ? within((t - restart.readyAt) / (restart.takenAt - restart.readyAt), 0, 1) * 1.61
        : 0;
    return { actors, ball: { x: restart.spot[0], z: boundary, y: 0.11 + lift } };
  }
  for (const journey of clip.ballTravel) {
    if (t < journey.start) break;
    if (t < journey.end) {
      const phase = (t - journey.start) / (journey.end - journey.start);
      // A rolling ball travels further during the first half of the same time interval.
      const u = phase + journey.drag * phase * (1 - phase);
      return {
        actors,
        ball: {
          x: lerp(journey.from[0], journey.to[0], u),
          z: lerp(journey.from[1], journey.to[1], u),
          y: lerp(journey.startHeight, journey.endHeight, phase) + 4 * journey.lift * phase * (1 - phase),
        },
      };
    }
    holder = journey.toId;
    free = journey.to;
    height = journey.endHeight;
    gloveContact = journey.landing === "hands" ? journey.end : undefined;
    // A header or a parry knocks the ball away. Never attach a waiting ball to a running forehead.
    if (journey.landing === "head") height = lerp(height, 0.11, within((t - journey.end) / 0.45, 0, 1));
  }
  if (holder) {
    const rolling = sampleCarry(clip, holder, t, actors[holder]);
    if (rolling) return { actors, ball: rolling, ownerId: holder };
    const actor = clip.actors.find((player) => player.id === holder)!;
    // Bring a held save from the contact point into the chest. A parry already has an outgoing journey.
    if (clip.groundCarries && gloveContact !== undefined && free) {
      const gather = smooth(within((t - gloveContact) / 0.62, 0, 1));
      const [x,z] = contactPoint(clip, actor, t, 0.94, actors[holder].heading);
      return { actors, ball: { x: lerp(free[0],x,gather), y: lerp(height,0.94,gather), z: lerp(free[1],z,gather) }, ownerId: holder };
    }
    const [x, z] = contactPoint(clip, actor, t, height, actors[holder].heading);
    return { actors, ball: { x, y: height, z }, ownerId: holder };
  }
  return { actors, ball: { x: free![0], z: free![1], y: 0.11 } };
}

function faceThePlay(clip: PhysicalEyeTestClip, sample: TouchlineSample, t: number) {
  for (const actor of clip.actors) {
    if (actor.position !== "GK" && actor.role !== "marker" && actor.role !== "cover") continue;
    const pose = sample.actors[actor.id];
    if (pose.motion || sample.ownerId === actor.id || !["jockey", "run", "idle"].includes(pose.pose)) continue;
    const dx = sample.ball.x - pose.x, dz = sample.ball.z - pose.z;
    const distance = Math.hypot(dx, dz);
    const engagement = actor.position === "GK" ? 1 : within((7 - distance) / 4, 0, 1) * within((4.4 - pose.speed) / 1.6, 0, 1);
    if (distance > 0.0001) pose.heading += angleDelta(pose.heading, Math.atan2(dz, dx)) * engagement;
    // Reverse the bounded lateral shuffle on the return step, avoiding the pose discontinuity of a hard loop.
    pose.motion = { kind: "defend", phase: 1 - Math.abs(2 * pose.gaitPhase! - 1),
      weight: engagement * backgroundWeight(clip, actor.id, t, guardCompatible) };
  }
}

interface BearingTrack {
  times: number[];
  angles: Record<string, number[]>;
}
const filmedBearings = new WeakMap<PhysicalEyeTestClip, BearingTrack>();

/** Fit bounded hip rotation through every recorded contact. In particular, looking across the -π/π
 * boundary while backpedalling must not flip the mesh. Playback is a lookup and works after seeking backwards. */
function recordedBearings(clip: PhysicalEyeTestClip): BearingTrack {
  const cached = filmedBearings.get(clip);
  if (cached) return cached;
  const contacts = clip.events.filter(event => event.facing !== undefined);
  const times = [...new Set([...Array.from({ length: 97 }, (_, i) => i / 12), ...contacts.map(e => e.at)])].sort((a,b) => a - b);
  const angles: Record<string, number[]> = Object.fromEntries(clip.actors.map(actor => [actor.id, []]));
  for (const at of times) {
    const sample = samplePlay(clip, at);
    faceThePlay(clip, sample, at);
    for (const actor of clip.actors) angles[actor.id].push(sample.actors[actor.id].heading);
  }
  for (const actor of clip.actors) {
    const path = angles[actor.id];
    let first = 0;
    const locks = contacts.filter(e => e.actorId === actor.id).map(e => {
      const index = times.indexOf(e.at);
      path[index] = e.facing!;
      return index;
    }).sort((a,b) => a - b);
    // The tail has no required final angle. A locked landmark can be approached early if the player needs to turn.
    for (const last of [...locks, times.length - 1]) {
      if (first === last) continue;
      const locked = locks.includes(last);
      const target = path[first] + angleDelta(path[first], path[last]);
      const rate = Math.max(5.4, Math.abs(target - path[first]) / (times[last] - times[first]));
      for (let i = first + 1; i <= last; i++) {
        const step = rate * (times[i] - times[i - 1]);
        let angle = path[i - 1] + within(angleDelta(path[i - 1], path[i]), -step, step);
        if (locked) {
          const remaining = rate * (times[last] - times[i]);
          angle = within(angle, target - remaining, target + remaining);
        }
        path[i] = angle;
      }
      first = last;
    }
  }
  const curve = { times, angles };
  filmedBearings.set(clip, curve);
  return curve;
}

const contactPoses: Record<RecordedContact["motion"], TouchlineActorPose["pose"]> = {
  pass: "kick", shoot: "kick", receive: "receive", dribble: "run", save: "dive", header: "header", throw: "throw",
};

/** The authored contact owns this window even when an unrelated gait or scan overlaps it. */
function playContactPerformance(clip: Extract<PhysicalEyeTestClip, { v: 3 }>, sample: TouchlineSample, t: number) {
  const path = sampleBallSegments(clip.ballSegments, t);
  if (path) {
    sample.ball = path.ball;
    sample.ownerId = path.ownerId;
    sample.ballSpin = path.spin;
  } else {
    // v2 possession heights are referenced to an 11 cm ball. The v3 renderer reads physical centre height.
    sample.ball.y = (clip.ground.ball === "lowBounce" ? .1 : .11) + Math.max(0, sample.ball.y - .11);
  }
  for (const contact of clip.contacts) {
    if (t < contact.plantAt || t > contact.recoveryAt) continue;
    const actor = sample.actors[contact.actorId];
    const phase = t === contact.at ? .5 : t < contact.at
      ? .5 * (t - contact.plantAt) / (contact.at - contact.plantAt)
      : .5 + .5 * (t - contact.at) / (contact.recoveryAt - contact.at);
    const weight = smooth(within(Math.min(phase, 1 - phase) * 8, 0, 1));
    actor.contact = contact;
    actor.foot = contact.foot;
    actor.pose = contact.motion === "save" && contact.take === "catch" ? "catch" : contactPoses[contact.motion];
    actor.phase = phase;
    actor.actionWeight = weight;
    actor.motion = contact.motion === "header" || contact.motion === "throw" ? undefined : {
      kind: contact.motion, phase, weight, ...(contact.outcome !== "miss" && { contactAt: contact.at }),
    };
  }
  applyLooseBallReactions(clip, clip.ballSegments, t, sample);
}

export function sampleRecordedFilm(clip: PhysicalEyeTestClip, seconds: number): TouchlineSample {
  const t = within(seconds, 0, 8);
  const sample = samplePlay(clip, t);
  if (!clip.groundCarries && clip.v === 2) return sample;
  faceThePlay(clip, sample, t);
  const { times, angles } = recordedBearings(clip);
  let low = 0, high = times.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (t >= times[mid]) low = mid;
    else high = mid;
  }
  const u = (t - times[low]) / (times[high] - times[low]);
  for (const actor of clip.actors) {
    const path = angles[actor.id];
    sample.actors[actor.id].heading = path[low] + angleDelta(path[low], path[high]) * u;
  }
  if (clip.v === 3) playContactPerformance(clip, sample, t);
  return sample;
}

export function recordedFrame(clip: PhysicalEyeTestClip, elapsed: number): EyeTestFrame {
  const t = evidenceTime(elapsed, clip.v === 3);
  // V3 witnesses the identical physical sample used on the pitch, including loose-ball reactions.
  const sample = clip.v === 3 ? sampleRecordedFilm(clip, t) : samplePlay(clip, t);
  // Positions for the transcript and diagrams are in pitch percentages. Their source is the exact same sample as film.
  const toPitch = (x: number, z: number): GroundPoint => [
    rounded(within(50 + (x * 100) / clip.ground.lengthM, 0, 100)),
    rounded(within(50 + (z * 100) / clip.ground.widthM, 0, 100)),
  ];
  const positions = Object.fromEntries(
    clip.actors.map((actor) => [actor.id, toPitch(sample.actors[actor.id].x, sample.actors[actor.id].z)]),
  );
  const facts: Record<string, EyeTestFact> = {};
  for (const actor of clip.actors) {
    const current = sample.actors[actor.id];
    const tags = new Set<EvidenceClassificationId>();
    const past = trackPosition(clip.tracks[actor.id], Math.max(0, t - 1.5));
    const moved = Math.hypot(current.x - past[0], current.z - past[1]);
    const recent = clip.events.findLast(
      (event) => event.actorId === actor.id && event.at <= (clip.v === 3 ? t : t + 0.0001) && event.at >= t - 1.95,
    );
    const hasBall = actor.id === sample.ownerId;
    let sentence = hasBall ? "stands over the ball." : "holds position off the ball.";
    if (recent) {
      sentence = recent.description;
      recent.classifications.forEach((tag) => tags.add(tag));
    } else if (moved >= 0.8) {
      sentence = hasBall ? "carries the ball with short touches." : "moves off the ball.";
      tags.add(hasBall ? "technicalExecution" : "offBallMovement");
      if (moved >= 4.2) tags.add("physicalExecution");
    }
    let near: EyeTestActor | undefined;
    let nearest = Infinity;
    for (const opponent of clip.actors) {
      if (opponent.side === actor.side) continue;
      const other = sample.actors[opponent.id];
      const distance = Math.hypot(current.x - other.x, current.z - other.z);
      if (distance < nearest) {
        nearest = distance;
        near = opponent;
      }
    }
    if (t > 0 && near && nearest <= 2.8 && (hasBall || recent?.kind === "receive" || recent?.kind === "kick")) {
      sentence += " " + near.name + " is within closing distance.";
      tags.add("pressureResponse");
    }
    // A reception is also the first instant where the original passer's distribution can be verified.
    const pass = clip.ballTravel.findLast(
      (journey) => journey.fromId === actor.id && journey.toId && journey.end <= t && journey.end >= t - 1.8,
    );
    const receiver = pass?.toId && clip.actors.find((shirt) => shirt.id === pass.toId);
    if (receiver && pass && receiver.id !== actor.id) {
      sentence += " The ball reaches " + receiver.name + ".";
      tags.add("technicalExecution");
      if (receiver.side === actor.side) {
        const alternative = clip.actors.find(
          (shirt) =>
            shirt.side === actor.side &&
            shirt.id !== actor.id &&
            shirt.id !== receiver.id &&
            shirt.position !== "GK" &&
            shirt.role &&
            clearPass(clip, actor, shirt, pass.start),
        );
        if (alternative) {
          tags.add("decisionMaking");
          sentence += " " + alternative.name + " also had an open passing lane at release.";
        }
      }
    }
    tags.add("noConclusion");
    facts[actor.id] = {
      id: clip.id + "/t" + Math.round(t * 1000) + "/" + actor.id,
      description: actor.name + " " + sentence,
      classifications: [...tags],
      ...(actor.contextual ? { contextual: true as const } : {}),
    };
  }
  return { seconds: t, ball: toPitch(sample.ball.x, sample.ball.z), positions, ownerId: sample.ownerId, facts };
}

function clearPass(clip: PhysicalEyeTestClip, from: EyeTestActor, to: EyeTestActor, t: number) {
  const [x, z] = trackPosition(clip.tracks[from.id], t),
    dest = trackPosition(clip.tracks[to.id], t);
  const dx = dest[0] - x,
    dz = dest[1] - z,
    len = dx * dx + dz * dz;
  if (len < 16 || len > 35 * 35) return false;
  return clip.actors.every((other) => {
    if (other.side === from.side) return true;
    const [ox, oz] = trackPosition(clip.tracks[other.id], t);
    const u = within(((ox - x) * dx + (oz - z) * dz) / len, 0, 1);
    return Math.hypot(ox - x - u * dx, oz - z - u * dz) > 1.4;
  });
}
