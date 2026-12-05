"use client";

import { useMemo, useState } from "react";
import type {
  FiledFrameCitation, FiledFrameComparison, FrameComparisonInput, ReflectionJournalEntry, ScoutingEvidenceCard,
} from "@/engine/core/types";
import {
  comparisonWatchOrder, fileFrameComparison, findSavedFilm, FRAME_READ_LABELS, illustrateFrame, isSeparateComparisonWatch, isWitnessedFrame, savedFilmList, watchedSource,
} from "@/engine/observation/frameComparison";
import { pitchOrientationLabel, type EyeTestClip } from "@/engine/observation/eyeTestPossessions";
import { markedTimeLabel } from "@/engine/observation/archivedAccount";
import { ArchivedFilmReplay } from "./ArchivedFilmReplay";
import { DAY_LABELS } from "../calendar/activityPlanning";
import { Button } from "@/components/ui/button";

const selectClass = "mt-1 min-h-11 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-sm";
const ROLES = [
  ["original", "First impression"], ["support", "What supports it"], ["challenge", "What challenges it"],
] as const;
const VERDICTS = { kept: "My first read still holds", revised: "I've changed my read", open: "I'm leaving this open" } as const;

function watchDate(date?: ScoutingEvidenceCard["observedAt"]) {
  if (!date) return "";
  return `S${date.season} W${date.week}${date.dayIndex === undefined ? "" : " " + DAY_LABELS[date.dayIndex]} · `;
}

function Still({ frame }: { frame: FiledFrameCitation }) {
  if (!frame.still) return null;
  const { shirts, ball, viewpoint } = frame.still;
  if (!Array.isArray(ball) || !Array.isArray(shirts) || !shirts.every(shirt => Array.isArray(shirt?.point))) return null;
  return <><div aria-hidden="true" className="relative my-2 aspect-[1.9] overflow-hidden rounded border border-[#607967] bg-[#294335]">
    <div className="absolute inset-[4%] border border-[#68816e]"><div className={viewpoint === "goalEnd"
      ? "absolute top-1/2 w-full border-t border-[#68816e]" : "absolute left-1/2 h-full border-l border-[#68816e]"} /></div>
    {shirts.map(shirt => <span key={shirt.side + shirt.number} style={{ left: shirt.point[0] + "%", top: shirt.point[1] + "%" }}
      className={`absolute inline-flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center text-xs font-semibold ${shirt.side === "dark" ? "rounded-full border border-white bg-[#16271f] text-white" : "rounded-sm bg-[#e0e6dc] text-[#16271f]"} ${shirt.selected ? "z-[1] outline outline-2 outline-offset-1 outline-[#f3cb70]" : ""}`}>{shirt.number}</span>)}
    <span style={{ left: ball[0] + "%", top: ball[1] + "%" }} className="absolute z-[2] size-1.5 translate-x-1 translate-y-1 rounded-full border border-[#213026] bg-[#ffe6a0]" />
  </div>
    <details className="mb-1 text-sm">
      <summary className="cursor-pointer py-2 underline">Read frame positions</summary>
      <p>Ball · {Math.round(ball[0])}% across, {Math.round(ball[1])}% down.</p>
      <ul>{shirts.map(shirt => <li key={shirt.side + shirt.number}>{shirt.side === "dark" ? "Dark" : "Light"} {shirt.number}
        {shirt.selected && " (your player)"} · {Math.round(shirt.point[0])}% across, {Math.round(shirt.point[1])}% down.</li>)}</ul>
    </details>
  </>;
}

export function FiledFrameReview({ comparison, showVerdict = true, film }: {
  comparison: FiledFrameComparison; showVerdict?: boolean; film?: readonly EyeTestClip[];
}) {
  const knownFirst = [comparison.support, comparison.challenge].every(frame => !frame
    || comparisonWatchOrder(comparison.original.observedAt, frame.observedAt) > 0);
  return <section aria-label="Witnessed evidence comparison" className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
      {ROLES.map(([role,label]) => {
        const frame = comparison[role];
        if (!frame) return null;
        return <figure key={role} className="min-w-0 border-l-2 border-[var(--border)] pl-3 sm:has-[[data-film-replay][open]]:col-span-full">
          <figcaption className="font-semibold">{role === "original" && !knownFirst ? "Mark under review" : label}</figcaption>
          <p className="text-sm text-[var(--muted-foreground)]">{role !== "original" &&
            (comparisonWatchOrder(comparison.original.observedAt, frame.observedAt) > 0 ? "Later watch · " : "Another watch · ")}
            {watchDate(frame.observedAt)}Passage {frame.phaseIndex + 1} · {markedTimeLabel(frame)}</p>
          <Still frame={frame} />
          <ArchivedFilmReplay mark={frame} clip={findSavedFilm(film, frame.clipId)} />
          {frame.still && <p className="text-xs text-[var(--muted-foreground)]">{pitchOrientationLabel(frame.still.viewpoint, frame.still.attackingSide)}</p>}
          <p className="text-sm">{frame.description}</p>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">At the time · {FRAME_READ_LABELS[frame.interpretation]} · {frame.confidence}</p>
        </figure>;
      })}
    </div>
    {showVerdict && <p className="text-sm font-semibold">{VERDICTS[comparison.verdict]}{comparison.revisedRead && ` · ${FRAME_READ_LABELS[comparison.revisedRead]}`}</p>}
    {showVerdict && comparison.publicReason && <p className="text-sm">{comparison.publicReason}</p>}
  </section>;
}

function frameLabel(card: ScoutingEvidenceCard) {
  const mark = card.eyeTestMark!;
  return `${watchDate(card.observedAt)}Passage ${mark.phaseIndex + 1}, ${markedTimeLabel(mark)} · ${mark.description}`;
}

export function ReportFrameComparison({ cards, journal, attachment, onAttach }: {
  cards: ScoutingEvidenceCard[];
  journal?: Record<string, ReflectionJournalEntry>;
  attachment?: FrameComparisonInput;
  onAttach: (value?: FrameComparisonInput) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FrameComparisonInput>(attachment ?? { originalId: "", verdict: "open" });
  const frames = useMemo(() => cards.filter(isWitnessedFrame).sort((a,b) =>
    (a.observedAt?.season ?? 0) - (b.observedAt?.season ?? 0)
    || (a.observedAt?.week ?? 0) - (b.observedAt?.week ?? 0)
    || (a.observedAt?.dayIndex ?? -1) - (b.observedAt?.dayIndex ?? -1)
    || a.minute - b.minute || a.eyeTestMark.frameIndex - b.eyeTestMark.frameIndex), [cards]);
  const original = frames.find(card => card.id === draft.originalId);
  const later = original ? frames.filter(card => isSeparateComparisonWatch(original, card)) : [];
  const { supportId, challengeId } = draft;
  const previewFilm = useMemo(() => {
    if (!open) return [];
    const ids = new Set(frames.filter(card => [draft.originalId, supportId, challengeId].includes(card.id)).map(card => card.eyeTestMark.clipId));
    return Object.values(journal ?? {}).flatMap(entry => savedFilmList(entry.eyeTestClips).filter(clip => ids.has(clip?.id)));
  }, [open, frames, draft.originalId, supportId, challengeId, journal]);
  const preview = useMemo(() => {
    if (!open || !original) return;
    const comparison = fileFrameComparison({ originalId: original.id, supportId, challengeId, verdict: "open" }, frames, original.playerId);
    if (!comparison) return;
    return { ...comparison, original: illustrateFrame(comparison.original, journal),
      ...(comparison.support && { support: illustrateFrame(comparison.support, journal) }),
      ...(comparison.challenge && { challenge: illustrateFrame(comparison.challenge, journal) }),
    };
  }, [challengeId, frames, journal, open, original, supportId]);
  if (new Set(frames.map(watchedSource)).size < 2) return null;
  function change(next: FrameComparisonInput) {
    setDraft(next);
    if (attachment) onAttach(undefined);
  }
  return <details className="my-4 border-y border-[var(--border)] py-2" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer content-center font-semibold">Compare saved observations{attachment ? " · attached" : " (optional)"}</summary>
    {open && <div className="space-y-3 pb-3 text-sm">
      <p>Choose an observation to review and a mark from another watch that supports or challenges it.</p>
      <label className="block">Original observation<select className={selectClass} value={draft.originalId} onChange={event => change({
        originalId: event.target.value, verdict: "open",
      })}><option value="">Choose a marked observation</option>
        {frames.filter(card => frames.some(other => isSeparateComparisonWatch(card, other))).map(card => <option key={card.id} value={card.id}>{frameLabel(card)}</option>)}
      </select></label>
      {original && <div className="grid gap-3 sm:grid-cols-2">
        {(["supportId", "challengeId"] as const).map(key => <label key={key}>{key === "supportId" ? "Supporting observation" : "Challenging observation"}
          <select className={selectClass} value={draft[key] ?? ""} onChange={event => change({ ...draft, [key]: event.target.value || undefined })}>
            <option value="">Leave out</option>
            {later.filter(card => card.id !== draft[key === "supportId" ? "challengeId" : "supportId"]).map(card => <option key={card.id} value={card.id}>{frameLabel(card)}</option>)}
          </select></label>)}
      </div>}
      {preview && <FiledFrameReview comparison={preview} film={previewFilm} showVerdict={false} />}
      {(draft.supportId || draft.challengeId) && <>
        <label className="block">My judgment now<select className={selectClass} value={draft.verdict} onChange={event => change({
          ...draft, verdict: event.target.value as FrameComparisonInput["verdict"], revisedRead: undefined,
        })}>{Object.entries(VERDICTS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {draft.verdict === "revised" && <label className="block">My revised reading<select className={selectClass} value={draft.revisedRead ?? ""} onChange={event => change({
          ...draft, revisedRead: event.target.value as FrameComparisonInput["revisedRead"],
        })}><option value="">Choose a reading</option>
          {Object.entries(FRAME_READ_LABELS).filter(([id]) => id !== "noConclusion").map(([id,label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>}
        <label className="block">Reason to include in my report (optional)
          <input className={selectClass} maxLength={180} value={draft.publicReason ?? ""} onChange={event => change({ ...draft, publicReason: event.target.value })} />
        </label>
      </>}
      {attachment ? <Button variant="outline" type="button" onClick={() => onAttach(undefined)}>Remove comparison</Button>
        : <Button variant="outline" type="button" disabled={!preview || (draft.verdict === "revised" && !draft.revisedRead)} onClick={() => onAttach(draft)}>Attach comparison</Button>}
      <span role="status" className="ml-2">{attachment && "Included in this report."}</span>
    </div>}
  </details>;
}
