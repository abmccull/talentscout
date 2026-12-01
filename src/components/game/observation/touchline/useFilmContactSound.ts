"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { AudioEngine } from "@/lib/audio/audioEngine";
import type { EyeTestClip } from "@/engine/observation/eyeTestPossessions";
import type { PlaybackClock } from "./filmCamera";
import { filmSoundCues, presentFilmSounds, type FilmSoundCue } from "./filmSound";

export function useFilmContactSound(clip: EyeTestClip, clock: PlaybackClock | undefined, onPresented?: (seconds: number) => void) {
  const cues = useMemo(() => filmSoundCues(clip), [clip]);
  const play = useRef<((cue: FilmSoundCue) => void) | undefined>(undefined);
  const currentPan = useRef<number | undefined>(undefined);
  const previous = useRef<{ clock?: PlaybackClock; seconds: number }>({ seconds: 0 });
  useEffect(() => {
    if (!cues.length) return;
    let active = true;
    // Decode only this passage's materials while the first picture loads.
    void import("@/lib/audio/audioAssets").then(({ getHowl, contactAudioRunning }) => {
      if (!active) return;
      const samples = new Map([...new Set(cues.map(c => c.material))].map(material =>
        [material, getHowl("film-" + material, "sfx")] as const));
      play.current = cue => {
        const levels = AudioEngine.getInstance().getVolumes();
        const sample = samples.get(cue.material);
        if (levels.muted || !levels.master || !levels.sfx || sample?.state() !== "loaded" || !contactAudioRunning()) return;
        const pan = currentPan.current ?? 0;
        const overlapping = sample.playing();
        // Prepare the panner before the source starts. Leave an already ringing
        // impact in its own position if another strike uses the same sample.
        if (!overlapping && sample.stereo() !== pan) sample.stereo(pan);
        const id = sample.play();
        if (overlapping && sample.stereo() !== pan) sample.stereo(pan, id);
        sample.volume(levels.master * levels.sfx * cue.gain, id);
      };
    }).catch(() => { /* The visible recording remains playable without an audio device. */ });
    return () => { active = false; play.current = undefined; };
  }, [cues]);

  return useCallback((seconds: number, ballScreenX?: number) => {
    onPresented?.(seconds);
    currentPan.current = ballScreenX !== undefined && Number.isFinite(ballScreenX)
      ? Math.max(-1, Math.min(1, ballScreenX)) * .65 : undefined;
    const from = previous.current.clock === clock ? previous.current.seconds : clock?.startSeconds ?? seconds;
    previous.current.clock = clock;
    previous.current.seconds = seconds;
    if (clock && play.current && !document.hidden) presentFilmSounds(cues, from, seconds, play.current);
  }, [clock, cues, onPresented]);
}
