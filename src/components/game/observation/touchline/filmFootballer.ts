import { rigSideForFilm } from "@/engine/observation/filmSides";
import { MathUtils } from "three";
import { sampleBallSegments } from "@/engine/observation/ballPhysicsV3";
import { sampleTouchlineFilm, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import type { PhysicalEyeTestClip, RecordedContact, TouchlineActorPose, TouchlineSample } from "@/engine/observation/touchlineFilmTypes";
import type { FootballerPose, createFootballer } from "./footballer";
import type { ContactAnchor } from "./contactPlacement";
import type { RecordedMotion } from "./capturedMotion";
import { planFootballSteps } from "./footballerFootwork";
import { preparePressurePerformance, pressureFootContacts } from "./pressurePerformance";
import { contactPerformance, movingPassHeading, strikeBearing } from "./contactPerformance";
import { recordedGlance } from "./outfieldGaze";
import { matchBallRadius } from "./matchBallRoll";
import { keeperThrowGrip, lowCatchStance, type KeeperThrowGrip, type LowCatchStance } from "./keeperGather";

const ACTION: Record<string, FootballerPose["action"]> = {
  run: "run",
  idle: "idle",
  open: "turn",
  scan: "scan",
  receive: "receive",
  kick: "pass",
  jockey: "shield",
  header: "jump",
  dive: "dive",
  catch: "catch",
  throw: "throw",
};

function archivedMotion(
  clip: PhysicalEyeTestClip,
  actorId: string,
  state: TouchlineActorPose,
  seconds: number,
): RecordedMotion | undefined {
  // Older physical recordings already know the actor, limb and exact time of release.
  // Skin their original action without inventing touches or altering saved evidence.
  const kind =
    state.pose === "kick"
      ? "pass"
      : state.pose === "receive"
        ? "receive"
        : state.pose === "jockey"
          ? "defend"
          : state.pose === "dive"
            ? "save"
            : undefined;
  if (!kind) return;
  const event = clip.events.find(
    (e) => e.kind === state.pose && e.actorId === actorId && Math.abs(seconds - e.at) <= e.span / 2 + 0.001,
  );
  if (!event) return;
  const phase = state.phase;
  const edge = Math.max(0, Math.min(1, Math.min(phase, 1 - phase) / 0.2));
  return {
    kind,
    phase,
    weight: edge * edge * (3 - 2 * edge),
    ...(kind === "pass" || kind === "receive" ? { contactAt: event.at } : {}),
  };
}

/** Actor and ball samples share one event timeline, so replaying backwards or changing lens cannot move contact. */
export function createFilmPoseSampler(film: EyeTestPossession) {
  if (film.clip.v === 1) throw new Error("A physical pitch is required");
  const recorded = film.clip;
  const revised = recorded.v === 3 && recorded.performanceRevision === 2;
  const revisedFootwork = recorded.v === 3 && recorded.observationRevision === 3;
  const glances = revised ? recorded.events.filter(e => e.kind === "scan" && e.turn !== undefined) : [];
  const headers = recorded.v === 3 && recorded.watchRevision === 1 && !recorded.officialFixture
    ? recorded.contacts.filter(c => c.header) : [];
  // The pose solver, authored correction and footprint offsets all operate in socket space.
  // Translate once here. Notes, archived footage and the tactical view retain football-side labels.
  const rigContacts = new Map(recorded.v === 3 ? recorded.contacts.map(contact => [contact, {
    ...contact, foot: rigSideForFilm(recorded, contact.foot), supportFoot: rigSideForFilm(recorded, contact.supportFoot),
  }] as const) : []);
  const anchors = new Map<string, Map<number, ContactAnchor>>();
  const footwork = new Map<string, ReturnType<typeof planFootballSteps>>();
  const bearings = new Map<number, TouchlineSample["actors"]>();
  function actorsAt(time: number) {
    let sample = bearings.get(time);
    if (!sample) { sample = sampleTouchlineFilm(film, time).actors; bearings.set(time, sample); }
    return sample;
  }
  // Terminal-ball reactions depart from the original run track. Plan every
  // footprint on the final route sampled by the career film.
  const hasReaction = recorded.v === 3 && recorded.ballTravel.some(path => path.landing === "free");
  const reception = recorded.pressureReception;
  const pressure = preparePressurePerformance(film, recorded);
  const duelFootwork = recorded.v === 2 ? pressureFootContacts(recorded) : undefined;
  const shirts = new Map(recorded.actors.map(actor => [actor.id, actor.shirt]));
  const keepers = new Set(recorded.actors.filter((actor) => actor.position === "GK").map((actor) => actor.id));
  const distributions = recorded.ballTravel.filter(path => path.startHeight > .3 && keepers.has(path.fromId)
    && (recorded.v === 2 || recorded.contacts.some(c => c.motion === "throw" && c.actorId === path.fromId && c.at === path.start)));
  const catches = recorded.ballTravel.filter((path) => path.landing === "hands" && path.toId);
  const gatherAttempts = recorded.v === 3 && recorded.observationRevision === 3 && !recorded.officialFixture
    ? recorded.contacts.filter(contact => keepers.has(contact.actorId) && (contact.take === "drop" ||
      (contact.take === "catch" && catches.some(path => path.toId === contact.actorId && path.end === contact.at)))).map(save => ({
        save, outlet: recorded.contacts.find(c => c.actorId === save.actorId && c.motion === "throw" && c.at > save.at),
      })) : [];
  function contactAnchor(actorId: string, seconds: number, foot: "left" | "right", contact?: RecordedContact): ContactAnchor {
    let actorContacts = anchors.get(actorId);
    if (!actorContacts) {
      actorContacts = new Map();
      anchors.set(actorId, actorContacts);
    }
    const existing = actorContacts.get(seconds);
    if (existing) return existing;
    contact ??= recorded.v === 3 ? recorded.contacts.find(c => c.actorId === actorId && c.at === seconds) : undefined;
    const at = sampleTouchlineFilm(film, seconds);
    const body = at.actors[actorId],
      lateral = foot === "right" ? -0.14 : 0.14;
    const anchor: ContactAnchor = {
      ball: at.ball,
      plant: {
        x: body.x + Math.sin(body.heading) * lateral - Math.cos(body.heading) * 0.025,
        z: body.z - Math.cos(body.heading) * lateral - Math.sin(body.heading) * 0.025,
        y: 0.008,
      },
    };
    if (contact) {
      if (recorded.v === 3 && recorded.performanceRevision === 2 && !recorded.officialFixture && contact.motion === "save") {
        anchor.keeperRead = {};
        if (contact.take === "parry") {
          const incoming = recorded.ballSegments.find(s => Math.abs(s.end - seconds) < .00001);
          const outgoing = recorded.ballSegments.find(s => Math.abs(s.start - seconds) < .00001 && s.event === "parry");
          if (incoming && outgoing) {
            const dt = incoming.end - incoming.start;
            const [x,y,z] = outgoing.v.map((v,i) => v - incoming.v[i] - incoming.a[i]*dt);
            const length = Math.hypot(x,y,z);
            if (length > .1) anchor.keeperRead.parryNormal = {x:x/length, y:y/length, z:z/length};
          }
        } else if (contact.outcome === "miss") {
          const x = at.ball.x - body.x, z = at.ball.z - body.z;
          const distance = Math.hypot(x,z);
          const reach = Math.min(.68, Math.max(.03, distance - .23));
          const low = at.ball.y < .65;
          anchor.keeperRead.missTarget = {
            x:body.x + x / Math.max(.001, distance) * reach,
            y:low ? Math.max(.17, at.ball.y + .06) : Math.max(.27, at.ball.y - .22),
            z:body.z + z / Math.max(.001, distance) * reach,
          };
          if (!low) {
            const before = sampleTouchlineFilm(film, Math.max(0,seconds - .03)).ball;
            const vx = at.ball.x - before.x, vz = at.ball.z - before.z;
            const speed = Math.max(.001,Math.hypot(vx,vz));
            const side = x * vz - z * vx < 0 ? -1 : 1;
            anchor.keeperRead.missTarget = {x:at.ball.x - side * .40 * vz / speed, y:at.ball.y + .08, z:at.ball.z + side * .40 * vx / speed};
            if (recorded.observationRevision === 3) {
              // A beaten keeper commits away from the line of flight. The trailing
              // leg must follow the pelvis when the untouched cross passes it.
              const nx = -vz / speed, nz = vx / speed;
              const separation = -x * nx - z * nz;
              const shift = Math.sign(separation) * MathUtils.clamp(.47 - Math.abs(separation), 0, .17);
              anchor.keeperRead.wrongFoot = { x: nx * shift, z: nz * shift };
            }
          }
        }
      }
      const travel = body.travelHeading ?? body.heading;
      anchor.turn = Math.atan2(Math.sin(contact.heading - travel), Math.cos(contact.heading - travel));
      anchor.origin = { x: body.x, z: body.z };
      anchor.radius = matchBallRadius(recorded.ground.ball === "lowBounce");
      // The support leg belongs on its own side of the running lane even
      // when the player's gaze turns nearly backwards toward an incoming ball.
      const strike = contact.motion === "pass" || contact.motion === "shoot";
      const openPass = revised && contact.motion === "pass" && contact.take !== "disguised" && contact.approachSpeed >= 1.8;
      const lead = openPass ? Math.min(.145, contact.approachSpeed * .028) : Math.min(.075, contact.approachSpeed * .012);
      const bearing = travel + (strike ? Math.max(-1.3, Math.min(1.3, anchor.turn)) * (openPass ? .57 : 1) : 0);
      const width = lateral * (openPass ? 1.32 : 1);
      anchor.plant.x = body.x + Math.sin(bearing) * width - lead * Math.cos(travel);
      anchor.plant.z = body.z - Math.cos(bearing) * width - lead * Math.sin(travel);
      if (revised && strike) {
        // Choose the footprint outside the incoming ball's corridor before the
        // athlete loads it. A sole beside the ball at impact can still lie
        // directly in its path two strides earlier.
        // A rapid return may follow a reception inside the 200 ms window.
        // Its standing foot must clear the new lane, which can turn sharply
        // from the incoming pass before this plant begins.
        const lastTouch = revisedFootwork && recorded.v === 3
          ? recorded.ballSegments.find(s => s.start < seconds && s.end >= seconds)
          : undefined;
        const since = Math.max(0, seconds - .20, Math.min(lastTouch?.start ?? 0, contact.plantAt));
        const incoming = sampleTouchlineFilm(film, since).ball;
        const vx = at.ball.x - incoming.x, vz = at.ball.z - incoming.z;
        const distance = Math.hypot(vx, vz);
        if (revisedFootwork && distance <= .12) {
          // A creeping or stationary ball has no reliable travel normal. Pick
          // an outside support point before loading the foot, using both ends
          // of its short approach so the sole never has to yield after landing.
          const dx = anchor.plant.x - at.ball.x, dz = anchor.plant.z - at.ball.z;
          const separation = Math.hypot(dx, dz);
          const nx = separation > .015 ? dx / separation : Math.sign(lateral) * Math.sin(bearing);
          const nz = separation > .015 ? dz / separation : -Math.sign(lateral) * Math.cos(bearing);
          const near = Math.min(separation, (anchor.plant.x - incoming.x) * nx + (anchor.plant.z - incoming.z) * nz);
          const clear = Math.min(.26, Math.max(0, anchor.radius + .17 - near));
          anchor.plant.x += nx * clear;
          anchor.plant.z += nz * clear;
          anchor.approachSide = {x:nx, z:nz};
        } else if (distance > .12) {
          const nx = -vz / distance, nz = vx / distance;
          const px = anchor.plant.x - at.ball.x, pz = anchor.plant.z - at.ball.z;
          const along = (vx * px + vz * pz) / distance;
          const across = nx * px + nz * pz;
          if (along >= -distance - .23 && along <= .24) {
            const clear = Math.min(.24, Math.max(0, anchor.radius + .19 - Math.abs(across)));
            const side = Math.sign(across) || Math.sign(lateral);
            anchor.approachSide = { x: side * nx, z: side * nz };
            anchor.plant.x += side * nx * clear;
            anchor.plant.z += side * nz * clear;
          }
        }
      }
    } else if (recorded.pressureReception?.at === seconds && recorded.pressureReception.receiverId === actorId) {
      const ballRadius = matchBallRadius(recorded.ground.ball === "lowBounce");
      anchor.firstTouch = { surface: recorded.pressureReception.outcome === "heavy" ? "toe" : "instep", ballRadius };
      anchor.ball = { ...at.ball, y: ballRadius + Math.max(0, at.ball.y - 0.11) };
    }
    actorContacts.set(seconds, anchor);
    return anchor;
  }
  return (
    model: ReturnType<typeof createFootballer>,
    actorId: string,
    state: TouchlineActorPose,
    seconds: number,
    sample?: TouchlineSample,
  ) => {
    model.root.position.set(state.x, 0, state.z);
    let steps = footwork.get(actorId);
    if (!steps && state.gaitPhase !== undefined) {
      steps = planFootballSteps(recorded.tracks[actorId], recorded.duration, shirts.get(actorId)!,
        t => actorsAt(t)[actorId].heading, !keepers.has(actorId), recorded.v === 3 ? actorId : undefined,
        hasReaction ? t => { const actor = actorsAt(t)[actorId]; return [actor.x, actor.z]; } : undefined,
        revised && recorded.groundCarries?.some(c => c.actorId === actorId) ? t => {
          const at = sampleBallSegments(recorded.ballSegments, t);
          return at?.ownerId === actorId && at.ball.y < .26 ? at.ball : undefined;
        } : undefined, revisedFootwork);
      footwork.set(actorId, steps);
    }
    const step = steps?.(seconds, state.heading);
    const record = state.contact && rigContacts.get(state.contact);
    const rigFoot = record?.foot ?? rigSideForFilm(recorded, state.foot);
    const anchor = record && contactAnchor(actorId, record.at, record.foot, record);
    const performance = record && contactPerformance(record, seconds, anchor?.turn ?? 0, revised, revisedFootwork);
    const striking = record?.motion === "pass" || record?.motion === "shoot";
    const baseHeading = step?.hipsHeading ?? state.heading;
    let hipsHeading = performance?.openPass ? movingPassHeading(baseHeading, state.travelHeading ?? state.heading, performance)
      : baseHeading + (striking && performance ? strikeBearing(performance) : 0);
    const approach = headers.find(c => c.actorId === actorId && seconds > c.at - .8 && seconds < c.recoveryAt + .15);
    if (approach?.header) {
      const set = MathUtils.smoothstep(seconds, approach.at - .8, approach.backswingAt)
        * (1 - MathUtils.smoothstep(seconds, approach.followThroughAt, approach.recoveryAt + .15));
      const turn = approach.header.bearing - hipsHeading;
      hipsHeading += Math.atan2(Math.sin(turn), Math.cos(turn)) * set;
    }
    let keeperSet = 0;
    let throwGrip: KeeperThrowGrip | undefined;
    let lowStance: LowCatchStance | undefined;
    const gather = gatherAttempts.find(({save,outlet}) => save.actorId === actorId && seconds >= save.at - .31 &&
      (seconds <= save.at || sample?.ownerId === actorId || (save.take === "drop" && seconds < save.at + .43) ||
        (outlet && seconds >= outlet.at && seconds < outlet.at + .18)));
    if (gather && sample) {
      // Set toward the receiving pocket on the last adjustment step. During
      // absorption the ball and gloves stay in front until the throwing turn.
      const {save,outlet} = gather;
      const arrival = contactAnchor(actorId, save.at, rigFoot, save);
      if (arrival.origin) lowStance = lowCatchStance(seconds, save.at, arrival.origin, arrival.ball);
      const releaseBlend = save.take === "drop" ? 1 - MathUtils.smoothstep(seconds - save.at, .19, .43)
        : outlet ? MathUtils.smoothstep(outlet.at - seconds, 0, .30) : 1;
      keeperSet = MathUtils.smoothstep(seconds - save.at, -.31, -.07) * releaseBlend;
      const ball = seconds >= save.at && save.take !== "drop" ? sample.ball : arrival.ball;
      const facing = Math.atan2(ball.z - state.z, ball.x - state.x);
      hipsHeading += Math.atan2(Math.sin(facing - hipsHeading), Math.cos(facing - hipsHeading)) * keeperSet;
      if (outlet && seconds >= outlet.plantAt) {
        const hand = rigSideForFilm(recorded, outlet.foot);
        throwGrip = keeperThrowGrip(seconds, outlet, hand === "left" ? -1 : 1,
          contactAnchor(actorId, outlet.at, hand, outlet).ball, sample.ball);
      }
    }
    if (revisedFootwork && !recorded.officialFixture && record?.take === "parry" && anchor?.origin) {
      lowStance = lowCatchStance(seconds, record.at, anchor.origin, anchor.ball);
    }
    const glance = glances.find(e => e.actorId === actorId && Math.abs(e.at - seconds) < e.span / 2);
    const subject = glance?.lookAtId && sample?.actors[glance.lookAtId];
    const gaze = glance ? recordedGlance(glance, seconds, state.travelHeading ?? state.heading,
      subject ? Math.atan2(subject.z - state.z, subject.x - state.x) : undefined, recorded.watchRevision === 1)
      : performance?.openPass ? {
        heading: record!.heading, chest: .62 * performance.weight, neck: .50 * performance.weight, eyes: .76 * performance.weight,
      } : undefined;
    model.root.rotation.y = Math.PI / 2 - hipsHeading;
    // A player following a pass with the eyes can keep the shoulders half-open to the next play.
    // Only an explicitly recorded shoulder check turns the head away from the ball to scan.
    const dx = (sample?.ball.x ?? state.x) - state.x, dz = (sample?.ball.z ?? state.z) - state.z;
    const ballDistance = Math.hypot(dx, dz);
    const localX = Math.sin(state.heading) * dx - Math.cos(state.heading) * dz;
    const localZ = Math.cos(state.heading) * dx + Math.sin(state.heading) * dz;
    const tracking = Math.min(1, ballDistance / 1.2) * (1 - Math.min(1, Math.abs(state.headTurn)));
    const eyeTurn = Math.atan2(localX, Math.max(0.55, localZ)) * tracking;
    const motion =
      state.motion ??
      (state.gaitPhase === undefined ? archivedMotion(recorded, actorId, state, seconds) : undefined);
    let heldBall: ContactAnchor["ball"] | undefined;
    let release: FootballerPose["release"];
    let gripWeight = 1;
    if (revised && recorded.restart?.kind==="throwIn" && recorded.restart.takerId===actorId &&
        sample && seconds>=recorded.restart.readyAt && seconds<=recorded.restart.takenAt) {
      heldBall=sample.ball;
    }
    if (keepers.has(actorId) && sample) {
      const outgoing = distributions.find(
        (path) => path.fromId === actorId && Math.abs(path.start - seconds) < 0.3,
      );
      if (outgoing) {
        release = {
          anchor: record?.motion === "throw" && anchor ? anchor : contactAnchor(actorId, outgoing.start, rigFoot),
          phase: (seconds - outgoing.start) / 0.6 + 0.5,
        };
        gripWeight = Math.max(0, Math.min(1, (outgoing.start - seconds) / 0.23));
      }
      if (sample.ownerId === actorId && sample.ball.y >= 0.3) {
        heldBall = sample.ball;
        const incoming = catches.find(
          (path) => path.toId === actorId && seconds >= path.end && seconds < path.end + 0.2,
        );
        if (incoming && recorded.v === 2) gripWeight *= (seconds - incoming.end) / 0.2;
      }
    }
    const underPressure = pressure?.(actorId, seconds);
    const duelActor = reception?.receiverId === actorId || reception?.markerId === actorId;
    const touch = duelActor ? duelFootwork?.(actorId, seconds) : undefined;
    return model.pose({
      action: ACTION[state.pose] ?? "idle",
      phase: step?.phase ?? (state.gaitPhase ?? state.phase) * Math.PI * 2,
      step,
      ballLook: Math.min(1, Math.max(-1, eyeTurn)) * (gaze?.check ? 1-gaze.eyes : 1),
      ballDip: sample ? Math.min(0.33, Math.max(-0.18,
        Math.atan2(1.48 - sample.ball.y, Math.max(0.2, ballDistance)) * 0.43)) : 0,
      stride: Math.min(1, state.speed / 4.4),
      actionProgress: state.phase,
      actionWeight: state.actionWeight,
      travelYaw: hipsHeading - (state.travelHeading ?? state.heading),
      speed: state.speed,
      seconds,
      motion,
      pressure: underPressure,
      gaze,
      carrying: revised && sample?.ownerId === actorId && sample.ball.y < .26,
      keeperSet,
      keeperCup: Boolean(gather),
      throwGrip,
      lowStance,
      revisedSteps: revised,
      performance,
      physicalContact: anchor,
      liveBall: sample?.ball,
      ballRadius: matchBallRadius(recorded.ground.ball === "lowBounce"),
      documented: recorded.v === 3,
      duelActor,
      duelTouch: touch && { anchor: contactAnchor(actorId, touch.at, rigFoot), weight: touch.weight,
        plant: touch.plant, plantWeight: touch.plantWeight },
      heldBall,
      pickingUp: revised && recorded.restart?.kind==="throwIn" && recorded.restart.takerId===actorId &&
        seconds>=recorded.restart.readyAt-.35 && seconds<=recorded.restart.takenAt,
      gripWeight,
      release,
      contact: motion?.contactAt !== undefined ? contactAnchor(actorId, motion.contactAt, rigFoot) : undefined,
      look: glance ? 0 : -state.headTurn,
      side: rigFoot === "left" ? -1 : 1,
    });
  };
}
