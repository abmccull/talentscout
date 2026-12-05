"use client";

import type { Fixture } from "@/engine/core/types";
import { isPlayableEyeTestClip } from "@/engine/observation/checkTouchlineRecording";

/** Old final-whistle captures establish a venue, minute and any linked public goal.
 * Their reconstructed cast is not a list of actions the scout witnessed. */
export function OfficialMatchFilm({ fixture, initialOpen = false }: { fixture: Fixture; initialOpen?: boolean }) {
  const clips = Array.isArray(fixture.attendedFilm) ? fixture.attendedFilm.filter(clip =>
    isPlayableEyeTestClip(clip) && clip.officialFixture?.id === fixture.id) : [];
  if (!clips.length) return null;
  return <details open={initialOpen || undefined} className="border-y border-[var(--border)]">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Read archived match accounts</summary>
    <ol className="space-y-3 pb-3 text-sm">{clips.map(clip => {
      const goal = clip.officialFixture?.goalContext;
      const scorer = goal && clip.actors.find(actor => actor.id === goal.scorerId && !actor.contextual);
      return <li key={clip.id}><strong>{clip.minute}′ · {clip.ground.groundName}</strong>
        <p>{goal ? "Match record · Goal at " + goal.minute + "′" + (scorer ? " by " + scorer.name : "") + "."
          : "The archive records a visit at this minute."}</p></li>;
    })}</ol>
  </details>;
}
