import { actorContactSide } from "./filmSides";
import { angleDelta, carryCompatible, contactPoint, locomotion, rounded, smooth, trackPosition, within } from "./touchlineTracks";
export { contactPoint, recordGroundCarries, rounded, trackPosition, within } from "./touchlineTracks";
import { applyLooseBallReactions, sampleBallSegments } from "./ballPhysicsV3";
import { applyRecordedLooseRuns } from "./looseBallRuns";
import type { EvidenceClassificationId } from "../core/types";
import type { EyeTestActor, EyeTestFact, EyeTestFrame } from "./legacyEyeTestFilm";
import type {
  CapturedMotion,
  PhysicalEyeTestClip,
  RecordedContact,
  FilmEvent,
  GroundPoint,
  RunTrack,
  TouchlineActorPose,
  TouchlineSample,
} from "./touchlineFilmTypes";

export function evidenceTime(seconds: number, witnessedOnly = false) {
  const ticks = within(Number.isFinite(seconds) ? seconds : 0, 0, 8) * 20;
  return (witnessedOnly ? Math.floor(ticks) : Math.round(ticks)) / 20;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Distance covered by a full pair of steps, in pitch metres. */
export const strideCycleMetres = (speed: number) => within(0.82 + 0.43 * speed, 0.95, 3.8);
// High resolution physical tracks repeat across camera framing, replay and rendering. Integrate once.
const runningDistances = new WeakMap<RunTrack, { metres: number[]; cycles: number[] }>();
function fineTrackDistance(track: RunTrack) {
  let saved=runningDistances.get(track);
  if(saved) return saved;
  saved={metres:[0],cycles:[0]};
  const interval=8/(track.length-1);
  for(let i=1;i<track.length;i++){
    const d=Math.hypot(track[i][0]-track[i-1][0],track[i][1]-track[i-1][1]);
    saved.metres.push(saved.metres[i-1]+d);
    saved.cycles.push(saved.cycles[i-1]+d/strideCycleMetres(d/interval));
  }
  runningDistances.set(track,saved);
  return saved;
}
function gaitAt(track: RunTrack, x: number, z: number, t: number, shirt: number) {
  const interval = 8 / (track.length - 1);
  const segment = Math.min(track.length - 2, Math.floor(t / interval));
  let cycles = (shirt % 4) / 4;
  if(track.length>9){
    const prefix=fineTrackDistance(track);
    const segmentLength=prefix.metres[segment+1]-prefix.metres[segment];
    const moved=Math.hypot(x-track[segment][0],z-track[segment][1]);
    return (cycles+prefix.cycles[segment]+moved/strideCycleMetres(segmentLength/interval))%1;
  }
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
  if(track.length>9) travel+=fineTrackDistance(track).metres[i];
  else for (let p = 1; p <= i; p++) travel += Math.hypot(track[p][0] - track[p - 1][0], track[p][1] - track[p - 1][1]);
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
      const kind = event.capture === "saveAttempt" || event.capture === "pickup" ? "save" : event.capture ??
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
    foot: reachSide ?? actorContactSide(clip, actor),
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
    const inHands = clip.performanceRevision===2 && restart.kind==="throwIn" && t>=restart.readyAt;
    return { actors, ball: { x: restart.spot[0], z: boundary, y: 0.11 + lift }, ...(inHands && {ownerId:restart.takerId}) };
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
    if (clip.v === 3) placeRecordedBall(clip, sample, at);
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
  pass: "kick", shoot: "kick", receive: "receive", dribble: "run", save: "dive", header: "header", throw: "throw", collect:"catch",
};

function placeRecordedBall(clip: Extract<PhysicalEyeTestClip, { v: 3 }>, sample: TouchlineSample, t: number) {
  const path = sampleBallSegments(clip.ballSegments, t);
  if (path) {
    sample.ball = path.ball;
    sample.ownerId = path.ownerId;
    sample.ballSpin = path.spin;
  } else {
    // v2 possession heights are referenced to an 11 cm ball. The v3 renderer reads physical centre height.
    sample.ball.y = (clip.ground.ball === "lowBounce" ? .1 : .11) + Math.max(0, sample.ball.y - .11);
  }
}

const contactGestures = new Set<TouchlineActorPose["pose"]>(["kick", "receive", "throw", "header", "dive", "catch"]);

/** The authored contact owns this window even when an unrelated gait or scan overlaps it. */
function playContactPerformance(clip: Extract<PhysicalEyeTestClip, { v: 3 }>, sample: TouchlineSample, t: number) {
  // Remove the old symmetric gesture envelope. Otherwise a quick v3 push pass or touch
  // can play its old wind-up before the recorded plant and restart after its recovery.
  for (const state of Object.values(sample.actors)) {
    if (!contactGestures.has(state.pose) && (!state.motion || state.motion.kind === "defend")) continue;
    state.pose = state.speed > .22 ? "run" : "idle";
    state.phase = state.gaitPhase ?? 0;
    state.actionWeight = undefined;
    state.motion = undefined;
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
      kind: contact.motion==="collect"?"save":contact.motion, phase, weight, ...(contact.outcome !== "miss" && { contactAt: contact.at }),
    };
  }
  if (clip.performanceRevision === 2 && !clip.officialFixture) applyRecordedLooseRuns(clip.looseBallRuns ?? [],t,sample);
  else applyLooseBallReactions(clip, clip.ballSegments, t, sample);
}

export function sampleRecordedFilm(clip: PhysicalEyeTestClip, seconds: number): TouchlineSample {
  const t = within(seconds, 0, 8);
  const sample = samplePlay(clip, t);
  if (!clip.groundCarries && clip.v === 2) return sample;
  if (clip.v === 3) placeRecordedBall(clip, sample, t);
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
