import {
  AnimationClip,
  Bone,
  Interpolant,
  MathUtils,
  Quaternion,
  Vector3,
} from "three";
import type { TouchlineActorPose } from "@/engine/observation/touchlineFilmTypes";

type CaptureName =
  "pass" | "shoot" | "dribble" | "receive" | "defend" | "dive" | "catch" | "jog" | "walk"
  | "cutTouch" | "reachingTouch" | "pressLunge";
interface MotionTrack {
  bone: string;
  opposite: string;
  position: boolean;
  lowerBody: boolean;
  curve: Interpolant;
}
interface Capture {
  name: CaptureName;
  duration: number;
  tracks: MotionTrack[];
  contactPhase: number;
  sourceSide: number;
  rightStrikePhase: number;
  support: number;
}
export type FootballMotionLibrary = ReadonlyMap<string, Capture>;

/** These interpolants read immutable GLB tracks at an absolute film time, including after a seek. */
export function compileFootballMotions(
  clips: readonly AnimationClip[],
): FootballMotionLibrary {
  const library = new Map<string, Capture>();
  for (const clip of clips) {
    if (
      ![
        "pass",
        "shoot",
        "dribble",
        "receive",
        "cutTouch",
        "reachingTouch",
        "pressLunge",
        "defend",
        "dive",
        "catch",
        "jog",
        "walk",
      ].includes(clip.name)
    )
      continue;
    const tracks: MotionTrack[] = [];
    for (const track of clip.tracks) {
      const [bone, property] = track.name.split(".");
      // The standalone GLB plays these helpers directly. In game they follow
      // the final solved knee after the recorded and procedural poses blend.
      if (bone.startsWith("patella")) continue;
      if (
        property !== "quaternion" &&
        !(bone === "pelvis" && property === "position")
      )
        continue;
      const opposite = bone.replace(/[LR]$/, (side) =>
        side === "L" ? "R" : "L",
      );
      tracks.push({
        bone,
        opposite,
        position: property === "position",
        lowerBody: bone === "pelvis" || /^(hip|knee|ankle)/.test(bone),
        curve: track.InterpolantFactoryMethodLinear(),
      });
    }
    const { contactPhase, contactJoint, stanceIntervals, oppositeStrikePhase } =
      clip.userData;
    if (
      !tracks.length ||
      typeof contactPhase !== "number" ||
      typeof contactJoint !== "string"
    )
      continue;
    const right = (stanceIntervals as { ankleR?: number[] } | undefined)
      ?.ankleR;
    library.set(clip.name, {
      name: clip.name as CaptureName,
      tracks,
      duration: clip.duration,
      contactPhase,
      sourceSide: contactJoint.endsWith("L") ? -1 : 1,
      rightStrikePhase:
        contactJoint.endsWith("L") && typeof oppositeStrikePhase === "number"
          ? oppositeStrikePhase
          : 0,
      support: right ? right[1] - right[0] : 0,
    });
  }
  return library;
}

const rotation = new Quaternion();
const position = new Vector3();
export function applyCapture(
  library: FootballMotionLibrary,
  bones: Record<string, Bone>,
  name: CaptureName,
  phase: number,
  weight: number,
  mirror: boolean,
  lowerBodyWeight = 1,
): string | undefined {
  const clip = library.get(name);
  if (!clip || weight <= 0.001) return;
  const time = MathUtils.clamp(phase, 0, 1) * clip.duration;
  for (const track of clip.tracks) {
    const target = bones[mirror ? track.opposite : track.bone];
    if (!target) continue;
    const blend = track.lowerBody ? weight * lowerBodyWeight : weight;
    const value = track.curve.evaluate(time);
    if (track.position) {
      position.set(mirror ? -value[0] : value[0], value[1], value[2]);
      target.position.lerp(position, blend);
    } else {
      rotation.set(
        value[0],
        mirror ? -value[1] : value[1],
        mirror ? -value[2] : value[2],
        value[3],
      );
      target.quaternion.slerp(rotation, blend);
    }
  }
  return clip.name;
}

export type RecordedMotion = NonNullable<TouchlineActorPose["motion"]>;

export function poseRecordedAction(
  library: FootballMotionLibrary,
  bones: Record<string, Bone>,
  motion: RecordedMotion,
  side: number,
  lowSave: boolean,
  lowerBodyWeight = 1,
  take?: "cutTouch" | "reachingTouch",
) {
  const { kind, phase, weight } = motion;
  const name =
    kind === "save"
      ? lowSave
        ? "catch"
        : "dive"
      : kind === "receive" && take ? take : kind;
  const clip = library.get(name);
  if (!clip) return;
  // The film marks contact at the midpoint; GLTFLoader puts the actual measured impact from this take in userData.
  const clock =
    phase <= 0.5
      ? phase * 2 * clip.contactPhase
      : clip.contactPhase + (phase - 0.5) * 2 * (1 - clip.contactPhase);
  return applyCapture(
    library,
    bones,
    name,
    clock,
    weight,
    side !== clip.sourceSide,
    lowerBodyWeight,
  );
}
