"use client";

import { useMemo, useState } from "react";
import { archivedAccount, type ArchiveMark } from "@/engine/observation/archivedAccount";
import { findSavedFilm } from "@/engine/observation/frameComparison";
import type { EyeTestClip, EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import type { ScoutReport } from "@/engine/core/types";

/** Practice supplies its own bounded, anonymous preview. Never read beyond its released checkpoints. */
export function StudyFilmPlayer({ film }: { film: EyeTestPossession }) {
  const last = film.frames.at(-1);
  if (!last) return null;
  const available = film.clip.actors.filter(actor => last.facts[actor.id]);
  return <details className="my-2 max-w-2xl text-sm"><summary className="min-h-11 cursor-pointer py-3 underline">Read the practice account</summary>
    <ol className="space-y-3">{film.frames.map(frame =>
      <li key={frame.seconds}><strong>{frame.seconds}s</strong>
        <ul>{available.map(actor => frame.facts[actor.id] && <li key={actor.id}>{frame.facts[actor.id].description}</li>)}</ul>
      </li>)}</ol>
  </details>;
}

function MarkAccount({ clip, mark }: { clip?: EyeTestClip; mark: ArchiveMark }) {
  const account = useMemo(() => archivedAccount(clip, mark), [clip, mark]);
  return <div className="space-y-1 pb-2 text-sm">
    <p className="text-[var(--muted-foreground)]">{[account.ground,
      account.minute !== undefined && account.minute > 0 ? account.minute + "′" : undefined,
      account.seconds === undefined ? undefined : account.seconds + "s into the passage"].filter(Boolean).join(" · ")}</p>
    {account.description && <p>{account.description}</p>}
    {!account.sourceAvailable && <p className="text-[var(--muted-foreground)]">The original passage is unavailable.</p>}
  </div>;
}

export function ArchivedFilmReplay({ clip, mark }: { clip?: EyeTestClip; mark: ArchiveMark }) {
  const [open, setOpen] = useState(false);
  return <details data-film-replay onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="w-fit min-h-11 cursor-pointer py-3 text-sm underline">Read marked passage</summary>
    {open && <MarkAccount clip={clip} mark={mark} />}
  </details>;
}

export function OriginalReportFilm({ report, playerId }: { report?: ScoutReport; playerId: string }) {
  if (!report || report.playerId !== playerId) return null;
  const assessment = report.evidenceAssessment;
  const ownMarks = assessment?.witnessedMarks?.filter(mark => !mark.contextual && mark.playerId === playerId) ?? [];
  const mark = ownMarks.find(mark => findSavedFilm(assessment?.filedFilm, mark.clipId)) ?? ownMarks[0];
  return mark ? <div className="my-2 border-l-2 border-[var(--border)] pl-3 text-sm">
    <p className="font-semibold">From your original report · S{report.submittedSeason} W{report.submittedWeek}</p>
    <p>{mark.description}</p>
    <ArchivedFilmReplay mark={mark} clip={findSavedFilm(assessment?.filedFilm, mark.clipId)} />
  </div> : null;
}
