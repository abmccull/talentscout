import type { EvidenceClassificationId } from "../core/types";
import type { EyeTestActor, EyeTestFact, EyeTestFrame } from "./legacyEyeTestFilm";
import type {
  EyeTestClipV2,
  GroundPoint,
  RunTrack,
  TouchlineActorPose,
  TouchlineSample,
} from "./touchlineFilmTypes";

export const rounded = (value: number) => Math.round(value * 1000) / 1000;
export const within = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const evidenceTime = (seconds: number) =>
  Math.round(within(Number.isFinite(seconds) ? seconds : 0, 0, 8) * 20) / 20;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Cubic Hermite interpolation gives a planted change of direction without teleporting at a key. */
export function trackPosition(track: RunTrack, seconds: number): GroundPoint {
  const s = within(seconds, 0, 8) / 2;
  const i = Math.min(Math.floor(s), 3);
  const t = s - i,
    t2 = t * t,
    t3 = t2 * t;
  function coordinate(axis: 0 | 1) {
    const first = track[i][axis],
      second = track[i + 1][axis];
    const before = track[Math.max(0, i - 1)][axis],
      after = track[Math.min(4, i + 2)][axis];
    const a = (second - before) * (i === 0 ? 1 : 0.5),
      b = (after - first) * (i === 3 ? 1 : 0.5);
    return within(
      (2 * t3 - 3 * t2 + 1) * first + (t3 - 2 * t2 + t) * a + (-2 * t3 + 3 * t2) * second + (t3 - t2) * b,
      Math.min(first, second),
      Math.max(first, second),
    );
  }
  return [coordinate(0), coordinate(1)];
}

function locomotion(clip: EyeTestClipV2, actor: EyeTestActor, t: number) {
  const track = clip.tracks[actor.id];
  const [x, z] = trackPosition(track, t);
  const from = trackPosition(track, Math.max(0, t - 0.05));
  const to = trackPosition(track, Math.min(8, t + 0.05));
  const dx = to[0] - from[0],
    dz = to[1] - from[1];
  const dt = Math.min(8, t + 0.05) - Math.max(0, t - 0.05);
  const speed = Math.hypot(dx, dz) / dt;
  return { x, z, speed, heading: speed > 0.16 ? Math.atan2(dz, dx) : actor.side === "dark" ? 0 : Math.PI };
}

/** Horizontal boot and glove positions are deterministic in metres and are shared by event and ball samplers. */
export function contactPoint(
  clip: EyeTestClipV2,
  actor: EyeTestActor,
  t: number,
  height: number,
  bearing?: number,
): GroundPoint {
  const move = locomotion(clip, actor, t);
  const { x, z } = move;
  const heading = bearing ?? move.heading;
  const lead = height > 1.35 ? 0.09 : height > 0.42 ? 0.32 : 0.24;
  const foot = clip.contactFeet?.[actor.id] ?? (actor.shirt % 2 ? "right" : "left");
  const lateral = height > 0.42 ? 0 : foot === "right" ? -0.1 : 0.1;
  return [
    rounded(x + lead * Math.cos(heading) - lateral * Math.sin(heading)),
    rounded(z + lead * Math.sin(heading) + lateral * Math.cos(heading)),
  ];
}

function playerPose(clip: EyeTestClipV2, actor: EyeTestActor, t: number): TouchlineActorPose {
  const move = locomotion(clip, actor, t);
  let pose: TouchlineActorPose["pose"] = move.speed > 0.22 ? "run" : "idle";
  let headTurn = 0;
  let bodyHeading = move.heading;
  // Integrated displacement gives a repeatable gait phase across changes of pace and camera cuts.
  const track = clip.tracks[actor.id];
  const i = Math.min(3, Math.floor(t / 2));
  let travel = Math.hypot(move.x - track[i][0], move.z - track[i][1]);
  for (let p = 1; p <= i; p++) travel += Math.hypot(track[p][0] - track[p - 1][0], track[p][1] - track[p - 1][1]);
  let phase = (travel / 1.55 + (actor.shirt % 4) / 4) % 1;
  let best = Infinity;
  for (const event of clip.events) {
    if (event.actorId !== actor.id) continue;
    const distance = Math.abs(t - event.at) / (event.span / 2);
    if (distance > 1 || distance >= best) continue;
    best = distance;
    pose = event.kind;
    phase = within((t - event.at) / event.span + 0.5, 0, 1);
    headTurn = (event.turn ?? 0) * Math.sin(phase * Math.PI);
    const delta = (event.facing ?? move.heading) - move.heading;
    bodyHeading = move.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * Math.sin(phase * Math.PI);
  }
  return {
    ...move,
    heading: bodyHeading,
    headTurn,
    pose,
    phase,
    foot: clip.contactFeet?.[actor.id] ?? (actor.shirt % 2 ? "right" : "left"),
  };
}

export function sampleRecordedFilm(clip: EyeTestClipV2, seconds: number): TouchlineSample {
  const t = within(seconds, 0, 8);
  const actors: TouchlineSample["actors"] = {};
  let holder: string | undefined = clip.firstOwner,
    height = clip.initialBallHeight;
  let free: GroundPoint | undefined;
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
    // A header or a parry knocks the ball away. Never attach a waiting ball to a running forehead.
    if (journey.landing === "head") height = lerp(height, 0.11, within((t - journey.end) / 0.45, 0, 1));
  }
  if (holder) {
    const actor = clip.actors.find((player) => player.id === holder)!;
    const [x, z] = contactPoint(clip, actor, t, height, actors[holder].heading);
    return { actors, ball: { x, y: height, z }, ownerId: holder };
  }
  return { actors, ball: { x: free![0], z: free![1], y: 0.11 } };
}

export function recordedFrame(clip: EyeTestClipV2, elapsed: number): EyeTestFrame {
  const t = evidenceTime(elapsed);
  const sample = sampleRecordedFilm(clip, t);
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
      (event) => event.actorId === actor.id && event.at <= t + 0.0001 && event.at >= t - 1.95,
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

function clearPass(clip: EyeTestClipV2, from: EyeTestActor, to: EyeTestActor, t: number) {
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
