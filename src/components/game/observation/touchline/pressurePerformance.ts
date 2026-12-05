import { MathUtils, type Bone } from "three";
import { sampleTouchlineFilm, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import type { PhysicalEyeTestClip } from "@/engine/observation/touchlineFilmTypes";
import { applyCapture, type FootballMotionLibrary } from "./capturedMotion";

type Outcome = NonNullable<PhysicalEyeTestClip["pressureReception"]>["outcome"];
export interface PressurePerformance {
  outcome: Outcome;
  role: "receiver" | "marker";
  side: -1 | 1;
  time: number;
  at: number;
  lungeTime: number;
  recordedLooks?: boolean;
}

/** Make room for the non-kicking leg before the pass, and for a touch between two
 * fast strides. This clock is independent of when the upper-body expression changes. */
export function pressureFootContacts(clip: PhysicalEyeTestClip) {
  const reception = clip.pressureReception;
  if (!reception) return;
  const contacts = new Map<string, { at: number; plant: boolean; approach: number; release: number }[]>();
  for (const id of [reception.receiverId, reception.markerId]) {
    const touches = [
      ...clip.events.filter(e => e.actorId === id && (e.kind === "kick" || e.kind === "receive"))
        .map(e => ({ at: e.at, plant: true })),
      ...(clip.groundCarries ?? []).filter(c => c.actorId === id && c.timedContacts)
        .flatMap(c => c.touches.slice(1, -1).map(k => ({ at: k.at, plant: false }))),
    ].sort((a, b) => a.at - b.at);
    contacts.set(id, touches.map((touch, i) => ({
      ...touch,
      approach: Math.min(0.29, (touch.at - (touches[i - 1]?.at ?? -2)) * 0.52),
      release: Math.min(0.24, ((touches[i + 1]?.at ?? 10) - touch.at) * 0.48),
    })));
  }
  return (id: string, t: number) => {
    const touch = contacts.get(id)?.find(k => t > k.at - k.approach && t < k.at + k.release);
    if (!touch) return;
    const weight = t <= touch.at
      ? MathUtils.smoothstep(t, touch.at - touch.approach, touch.at)
      : 1 - MathUtils.smoothstep(t, touch.at, touch.at + touch.release);
    // The supporting boot accepts the load before the striking boot meets the ball.
    // Hold that print through impact, then let the player step out of the action.
    const plantWeight = touch.plant ? envelope(t, touch.at - touch.approach,
      touch.at - Math.min(0.07, touch.approach * 0.4), touch.at + Math.min(0.05, touch.release * 0.35),
      touch.at + touch.release) : 0;
    return { at: touch.at, plant: touch.plant, plantWeight, weight };
  };
}

/** Derive blocking once from the recording. Camera direction and seeking never affect the performers. */
export function preparePressurePerformance(film: EyeTestPossession, clip: PhysicalEyeTestClip) {
  const receive = clip.pressureReception;
  if (!receive) return;
  const { receiverId, markerId, at, outcome } = receive;
  const contact = sampleTouchlineFilm(film, at);
  const receiver = contact.actors[receiverId], marker = contact.actors[markerId];
  if (!receiver || !marker) return;
  function sideOf(x: number, z: number, heading: number): -1 | 1 {
    return x * Math.sin(heading) - z * Math.cos(heading) < 0 ? -1 : 1;
  }
  const dx = marker.x - receiver.x, dz = marker.z - receiver.z;
  const receiverSide = sideOf(dx, dz, receiver.heading);
  const markerSide = sideOf(-dx, -dz, marker.heading);
  // A heavy first touch gives the marker time to play the loose ball. On a cut or
  // shield they reach where the ball was, at closest approach on their own track.
  let challenge = at;
  let closest = Infinity;
  for (let frame = -5; frame <= 14; frame++) {
    const t = at + frame / 30;
    const moment = sampleTouchlineFilm(film, t);
    const defender = moment.actors[markerId];
    const distance = Math.hypot(defender.x - moment.ball.x, defender.z - moment.ball.z);
    if (distance < closest) { closest = distance; challenge = t; }
  }
  if (outcome === "heavy") {
    const arrival = clip.ballTravel.find(path => path.toId === markerId && path.end >= at);
    if (arrival && arrival.end < at + 1.7) challenge = arrival.end;
  }
  return (actorId: string, seconds: number): PressurePerformance | undefined => {
    const time = seconds - at;
    if (time < -1.28 || time > Math.max(1.65, challenge - at + 0.65)) return;
    const role = actorId === receiverId ? "receiver" : actorId === markerId ? "marker" : undefined;
    if (!role) return;
    return { role, outcome, side: role === "receiver" ? receiverSide : markerSide,
      at, time, recordedLooks: clip.watchRevision === 1, lungeTime: seconds - challenge };
  };
}

function envelope(t: number, start: number, crest: number, release: number, end: number) {
  return MathUtils.smoothstep(t, start, crest) * (1 - MathUtils.smoothstep(t, release, end));
}

/** Shape load, contact and recovery over the retargeted take. Foot IK follows this layer. */
export function posePressurePerformance(
  bones: Record<string, Bone>,
  library: FootballMotionLibrary,
  performance: PressurePerformance,
  bootSide: number,
  stridePhase: number,
  contactWeight: number,
) {
  const { outcome, role, side, time, lungeTime } = performance;
  const arm = side > 0 ? "R" : "L", farArm = side > 0 ? "L" : "R";
  const reach = bones["shoulder" + arm], elbow = bones["elbow" + arm];
  if (role === "marker") {
    const challenge = envelope(lungeTime, -0.48, -0.21, 0.16, 0.49);
    // Match frame 450 of the 416-480 Defending 02 excerpt to the marker's challenge.
    const clock = MathUtils.clamp((34 + lungeTime * 60) / 64, 0, 1);
    // The marker can receive the loose ball. Leave that boot's actual touch intact.
    applyCapture(library, bones, "pressLunge", clock, challenge * (1 - contactWeight), side < 0, 0.38);
    const brake = envelope(lungeTime, -0.35, -0.10, 0.04, 0.35);
    const recover = envelope(lungeTime, 0.01, 0.27, 0.38, 0.63);
    bones.pelvis.position.y -= brake * 0.056;
    bones.chest.rotateZ(side * (brake * -0.14 + recover * 0.18));
    bones.neck.rotateY(side * (brake * 0.17 - recover * 0.31));
    return;
  }
  // Separate the glance off the shoulder from looking down to take the pass.
  const check = performance.recordedLooks ? 0 : envelope(time, -1.28, -0.89, -0.72, -0.38) * (outcome === "heavy" ? 0.31 : 1);
  const set = envelope(time, -0.49, -0.13, 0.04, 0.36);
  const exit = envelope(time, -0.055, 0.22, 0.7, 1.55);
  bones.chest.rotateY(side * check * 0.17);
  bones.neck.rotateY(side * check * 0.30);
  bones.head.rotateY(side * check * 0.56);
  bones.head.rotateX(0.12 * set);
  const ankle = bones[bootSide < 0 ? "ankleL" : "ankleR"];
  if (outcome === "protect") {
    const shield = envelope(time, -0.50, -0.08, 0.41, 0.86);
    bones.pelvis.position.y -= shield * 0.083;
    bones.pelvis.rotateY(-side * shield * 0.30);
    bones.chest.rotateY(side * shield * 0.28);
    bones.chest.rotateZ(-side * shield * 0.19);
    reach.rotateZ(side * shield * 0.76);
    reach.rotateX(-shield * 0.28);
    elbow.rotateX(-shield * 0.37);
    bones["shoulder" + farArm].rotateZ(-side * shield * 0.20);
    ankle.rotateY(bootSide * set * 0.27);
  } else if (outcome === "turn") {
    bones.pelvis.rotateY(-side * (set * 0.19 + exit * 0.32));
    bones.chest.rotateY(-side * (set * 0.13 + exit * 0.23));
    bones.pelvis.position.y -= set * 0.058;
    bones.chest.rotateZ(side * exit * 0.18);
    reach.rotateZ(side * (set * 0.23 + exit * 0.30));
    ankle.rotateY(bootSide * set * 0.34);
    bones.head.rotateY(-side * exit * 0.32);
  } else {
    // The long toe contact leads the centre of mass. The chest follows late;
    // then opposing arms drive the three recovery steps toward the escaping ball.
    const drive = exit * Math.sin(stridePhase);
    bones.pelvis.rotateX(0.11 * set + 0.14 * exit);
    bones.chest.rotateX(0.15 * set + 0.24 * exit);
    bones.head.rotateX(0.13 * set - 0.09 * exit);
    bones.shoulderR.rotateX(drive * 0.39);
    bones.shoulderL.rotateX(-drive * 0.39);
    bones.elbowR.rotateX(-exit * 0.19);
    bones.elbowL.rotateX(-exit * 0.19);
    ankle.rotateX(set * 0.18);
  }
}
