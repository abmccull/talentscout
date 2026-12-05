import { isPlayableEyeTestClip } from "./checkTouchlineRecording";
import { eyeTestFrameAt, playEyeTestClip, type EyeTestClip } from "./eyeTestPossessions";
import type { EyeTestMark } from "../core/types";

export type ArchiveMark = Pick<EyeTestMark, "clipId" | "playerId" | "frameIndex" | "atSeconds">
  & Partial<Pick<EyeTestMark, "description" | "cameraAngle" | "cameraTargetId" | "witnessedMinute">>;

export function markedTimeLabel(mark: Pick<ArchiveMark, "clipId" | "atSeconds" | "frameIndex" | "witnessedMinute">) {
  if (typeof mark.clipId === "string" && mark.clipId.startsWith("field:")) return mark.witnessedMinute === undefined ? "" : mark.witnessedMinute + "′";
  return (mark.atSeconds ?? mark.frameIndex * 2) + "s";
}

/** A filing authorizes one subject and instant. Old recordings are decoded only to that boundary. */
export function archivedAccount(clip: EyeTestClip | undefined, mark: ArchiveMark) {
  if (typeof mark.clipId === "string" && mark.clipId.startsWith("field:")) return { description: mark.description, minute: mark.witnessedMinute, sourceAvailable: !!mark.description };
  const seconds = mark.atSeconds ?? mark.frameIndex * 2;
  const dated = Number.isFinite(seconds) && seconds >= 0 && seconds <= 8;
  const saved = typeof mark.description === "string" && mark.description.trim() ? mark.description : undefined;
  if (!dated || !isPlayableEyeTestClip(clip) || clip.id !== mark.clipId
    || !clip.actors.some(actor => actor.id === mark.playerId)
    || !Number.isInteger(mark.frameIndex) || mark.frameIndex !== Math.floor(seconds / 2)
    || (clip.v === 1 && seconds !== mark.frameIndex * 2)) {
    return { description: saved, seconds: dated ? seconds : undefined, sourceAvailable: false };
  }
  const description = saved ?? eyeTestFrameAt(playEyeTestClip(clip), seconds).facts[mark.playerId]?.description;
  return { description, seconds, minute: clip.minute, ground: clip.v === 1 ? undefined : clip.ground.groundName,
    sourceAvailable: true };
}
