import {
  sampleTouchlineFilm,
  type EyeTestPossession,
} from "@/engine/observation/eyeTestPossessions";
import type {
  EyeTestClipV2,
  TouchlineActorPose,
} from "@/engine/observation/touchlineFilmTypes";
import type { FootballerPose, createFootballer } from "./footballer";
import type { ContactAnchor } from "./contactPlacement";
import type { RecordedMotion } from "./capturedMotion";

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
  clip: EyeTestClipV2,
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
    (e) =>
      e.kind === state.pose &&
      e.actorId === actorId &&
      Math.abs(seconds - e.at) <= e.span / 2 + 0.001,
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
  const recorded = film.clip;
  if (recorded.v !== 2) throw new Error("A physical pitch is required");
  const anchors = new Map<string, Map<number, ContactAnchor>>();
  function contactAnchor(
    actorId: string,
    seconds: number,
    foot: "left" | "right",
  ): ContactAnchor {
    let actorContacts = anchors.get(actorId);
    if (!actorContacts) {
      actorContacts = new Map();
      anchors.set(actorId, actorContacts);
    }
    const existing = actorContacts.get(seconds);
    if (existing) return existing;
    const at = sampleTouchlineFilm(film, seconds);
    const body = at.actors[actorId],
      lateral = foot === "right" ? -0.14 : 0.14;
    const anchor = {
      ball: at.ball,
      plant: {
        x:
          body.x +
          Math.sin(body.heading) * lateral -
          Math.cos(body.heading) * 0.025,
        z:
          body.z -
          Math.cos(body.heading) * lateral -
          Math.sin(body.heading) * 0.025,
        y: 0.008,
      },
    };
    actorContacts.set(seconds, anchor);
    return anchor;
  }
  return (
    model: ReturnType<typeof createFootballer>,
    actorId: string,
    state: TouchlineActorPose,
    seconds: number,
  ) => {
    model.root.position.set(state.x, 0, state.z);
    model.root.rotation.y = Math.PI / 2 - state.heading;
    const motion =
      state.motion ??
      (state.gaitPhase === undefined
        ? archivedMotion(recorded, actorId, state, seconds)
        : undefined);
    return model.pose({
      action: ACTION[state.pose] ?? "idle",
      phase: (state.gaitPhase ?? state.phase) * Math.PI * 2,
      stride: Math.min(1, state.speed / 4.4),
      actionProgress: state.phase,
      speed: state.speed,
      seconds,
      motion,
      contact:
        motion?.contactAt !== undefined
          ? contactAnchor(actorId, motion.contactAt, state.foot)
          : undefined,
      look: -state.headTurn,
      side: state.foot === "left" ? -1 : 1,
    });
  };
}
