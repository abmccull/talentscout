import type { EyeTestClip } from "@/engine/observation/eyeTestPossessions";
import type { BallSegmentV3 } from "@/engine/observation/touchlineFilmTypes";

export type ImpactMaterial = "boot" | "glove" | "header" | "grass" | "floor" | "hardcourt" | "board" | "frame" | "wall" | "net";
export interface FilmSoundCue { at: number; material: ImpactMaterial; gain: number }

function momentumChange(before: BallSegmentV3 | undefined, after: BallSegmentV3 | undefined, at: number) {
  const dt = before ? Math.max(0, Math.min(at, before.end) - before.start) : 0;
  const change = [0, 1, 2].map(i => (after?.v[i] ?? 0) - (before ? before.v[i] + before.a[i] * dt : 0));
  return Math.hypot(...change);
}

/** Only real contact makes sound. A goal line, a failed reach and a tactical marker are silent. */
export function filmSoundCues(clip: EyeTestClip): FilmSoundCue[] {
  if (clip.v !== 3 || clip.performanceRevision !== 2) return [];
  const cues: FilmSoundCue[] = [];
  const segments = clip.ballSegments;
  const floor = clip.ground.surface;
  const bounce = floor === "wood" || floor === "resin" ? "floor" :
    floor === "asphalt" || floor === "concrete" ? "hardcourt" : "grass";
  function add(at: number, material: ImpactMaterial, change: number) {
    cues.push({ at, material, gain: Math.min(.86, .12 + change * .045) });
  }
  for (const contact of clip.contacts) {
    if (contact.outcome === "miss" || contact.motion === "throw" || contact.surface === "hand") continue;
    const before = segments.findLast(segment => segment.start < contact.at - .00001);
    const after = segments.find(segment => Math.abs(segment.start - contact.at) < .001);
    const material = contact.surface === "glove" ? "glove" : contact.surface === "head" ? "header" : "boot";
    add(contact.at, material, momentumChange(before, after, contact.at));
  }
  for (const [index, segment] of segments.entries()) {
    const material = segment.event === "ground" ? bounce :
      segment.event === "post" || segment.event === "crossbar" ? "frame" :
      segment.event === "wall" || segment.event === "board" || segment.event === "net" ? segment.event : undefined;
    if (!material || !index) continue;
    const change = momentumChange(segments[index - 1], segment, segment.start);
    if (change > .65) add(segment.start, material, change);
  }
  return cues.sort((a, b) => a.at - b.at);
}

/** A seek, scrub or long interruption must never play a backlog of impacts. */
export function presentFilmSounds(cues: FilmSoundCue[], previous: number, now: number, play: (cue: FilmSoundCue) => void) {
  if (now <= previous) return;
  // The tactical board presents at 80 ms intervals. Count the full interval for
  // a regular picture, including a delayed animation frame at 40 Hz.
  const earliest = now - previous <= .135 ? previous : now - .055;
  for (const cue of cues) {
    if (cue.at > now) break;
    if (cue.at > earliest) play(cue);
  }
}
