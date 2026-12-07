import { isPlayableEyeTestClip } from "./checkTouchlineRecording";
import { eyeTestFrameAt, playEyeTestClip, type EyeTestClip } from "./eyeTestPossessions";
import type { EyeTestMark } from "../core/types";
import { isFieldArea, type FieldArea } from "../fieldwork/areas";
import { witnessedGroundLabel } from "../fieldwork/witnessedGround";

export type ArchiveMark = Pick<EyeTestMark, "clipId" | "playerId" | "frameIndex" | "atSeconds">
  & Partial<Pick<EyeTestMark, "description" | "cameraAngle" | "cameraTargetId" | "contextual" | "witnessedMinute" | "witnessedGround" | "witnessedArea">>;

export interface RecordedFieldPosition {
  seconds: number;
  point: readonly [number, number];
}

interface ArchivedAccount {
  description?: string;
  minute?: number;
  seconds?: number;
  ground?: string;
  area?: FieldArea;
  sourceAvailable: boolean;
}

/** Only show the same shirt's separately filed instants from an actual legacy recording. */
export function recordedFieldPositions(clip: EyeTestClip | undefined, mark: ArchiveMark, filed: readonly ArchiveMark[]): RecordedFieldPosition[] {
  if (clip?.v !== 3 || clip.officialFixture || clip.id !== mark.clipId || !isPlayableEyeTestClip(clip)
    || !clip.actors.some(actor => actor.id === mark.playerId && !actor.contextual)) return [];
  function filedTime(candidate: ArchiveMark): number | undefined {
    const time = candidate.atSeconds;
    if (candidate.clipId !== mark.clipId || candidate.playerId !== mark.playerId || candidate.contextual
      || (candidate.cameraTargetId && candidate.cameraTargetId !== mark.playerId)
      || time === undefined || !Number.isFinite(time) || time < 0 || time > 8
      || candidate.frameIndex !== Math.floor(time / 2)) return;
    return time;
  }
  const selectedTime = filedTime(mark);
  if (selectedTime === undefined) return [];
  const times = new Set<number>();
  for (const candidate of filed) {
    const time = filedTime(candidate);
    if (time !== undefined) times.add(time);
  }
  if (!times.has(selectedTime) || times.size < 2) return [];
  const nearbyTimes = [...times].sort((a, b) => Math.abs(a - selectedTime) - Math.abs(b - selectedTime)).slice(0, 3);
  const film = playEyeTestClip(clip);
  return nearbyTimes.sort((a, b) => a - b).flatMap(seconds => {
    const frame = eyeTestFrameAt(film, seconds);
    const point = frame.positions[mark.playerId];
    return point && frame.facts[mark.playerId] ? [{ seconds, point }] : [];
  });
}

export function markedTimeLabel(mark: Pick<ArchiveMark, "clipId" | "atSeconds" | "frameIndex" | "witnessedMinute">) {
  if (typeof mark.clipId === "string" && mark.clipId.startsWith("field:")) return mark.witnessedMinute === undefined ? "" : mark.witnessedMinute + "′";
  return (mark.atSeconds ?? mark.frameIndex * 2) + "s";
}

/** A filing authorizes one subject and instant. Old recordings are decoded only to that boundary. */
export function archivedAccount(clip: EyeTestClip | undefined, mark: ArchiveMark): ArchivedAccount {
  if (typeof mark.clipId === "string" && mark.clipId.startsWith("field:")) return {
    description: mark.description, minute: mark.witnessedMinute, sourceAvailable: !!mark.description,
    ...(mark.witnessedGround && { ground: witnessedGroundLabel(mark.witnessedGround) }),
    ...(isFieldArea(mark.witnessedArea) && { area: mark.witnessedArea }),
  };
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
