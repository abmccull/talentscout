"use client";

import { useMemo, useState } from "react";
import { isPlayableEyeTestClip, playEyeTestClip } from "@/engine/observation/eyeTestPossessions";
import type { Fixture } from "@/engine/core/types";
import { StudyFilmPlayer } from "./ArchivedFilmReplay";

/** Replay saved at the final whistle. Watching the film never writes game state. */
export function OfficialMatchFilm({ fixture, initialOpen = false }: { fixture: Fixture; initialOpen?: boolean }) {
  const [selection, setSelection] = useState(0);
  const [open, setOpen] = useState(initialOpen);
  const clips = useMemo(() => Array.isArray(fixture.attendedFilm)
    ? fixture.attendedFilm.filter(clip => isPlayableEyeTestClip(clip) && clip.officialFixture?.id === fixture.id)
    : [], [fixture]);
  const clip = clips[selection] ?? clips[0];
  const film = useMemo(() => open && clip ? playEyeTestClip(clip) : undefined, [open, clip]);
  if (!clip) return null;
  const context = clip.officialFixture?.goalContext;
  const actor = context ? clip.actors.find(p => p.id === context.scorerId && !p.contextual) : undefined;
  return <details open={open} className="rounded border border-white/15 bg-black/20 px-3"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Watch match film</summary>
    {open && film && <section className="space-y-3 pb-3" aria-label="Recorded fixture passages">
      <div className="flex flex-wrap gap-2" aria-label="Choose a match passage">
        {clips.map((passage, index) => <button type="button" key={passage.id}
          aria-pressed={clip.id === passage.id} className="min-h-11 rounded border border-white/20 px-3 text-sm aria-pressed:border-white"
          onClick={() => setSelection(index)}>{passage.minute}′</button>)}
      </div>
      <p className="text-sm">{clip.ground.groundName} · Reconstructed passage at {clip.minute}′</p>
      {context && <p className="text-sm">Match record · Goal at {context.minute}′{actor ? " by " + actor.name : ""}.</p>}
      <StudyFilmPlayer key={clip.id} film={film} />
    </section>}
  </details>;
}
