"use client";

import { useRef, type KeyboardEvent } from "react";
import { pitchOrientationLabel, projectEyeTestPoint, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";

const pointAt = (from: readonly number[], to: readonly number[], ratio: number) =>
  [from[0] + (to[0] - from[0]) * ratio, from[1] + (to[1] - from[1]) * ratio];

interface FilmPitchProps {
  possession: EyeTestPossession;
  seconds: number;
  selectedId: string | null;
  onSelect?: (id: string) => void;
  label: string;
}

/** The alternate transcript receives the very same frames and ball coordinates. */
export function FilmPitch({ possession, seconds, selectedId, onSelect, label }: FilmPitchProps) {
  const { clip, frames } = possession;
  const index = Math.min(frames.length - 1, Math.floor(seconds / 2));
  const current = frames[index];
  const next = frames[Math.min(index + 1, frames.length - 1)];
  const ratio = Math.min(1, Math.max(0, (seconds - current.seconds) / 2));
  const goalEnd = clip.viewpoint === "goalEnd";
  const ball = projectEyeTestPoint(pointAt(current.ball, next.ball, ratio), clip.viewpoint);
  const roster = useRef<HTMLDivElement>(null);
  const ordered = clip.actors;
  const hasSelection = ordered.some(actor => actor.id === selectedId);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, actorIndex: number) {
    const keys = ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"];
    if (!keys.includes(event.key) || !onSelect) return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    let target = (actorIndex + ordered.length + delta) % ordered.length;
    if (event.key === "Home") target = 0;
    if (event.key === "End") target = ordered.length - 1;
    onSelect(ordered[target].id);
    roster.current?.querySelectorAll<HTMLButtonElement>("[data-observation-pitch-marker]")[target]?.focus({ preventScroll: true });
  }

  return <div>
    <div className="mb-1 flex items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
      <span>{label}{clip.venue && ` · ${clip.venue === "smallSided" ? "Small-sided game" : "Full-pitch game"}`}</span>
      <span>{pitchOrientationLabel(clip.viewpoint, clip.attackingSide ?? "dark")}</span>
    </div>
    <div className="relative isolate aspect-[1.9] w-full overflow-hidden rounded border border-[#607967] bg-[#294335]" role="group" aria-label={`${label} pitch`}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-[4%] border border-[#68816e]">
        <div className={goalEnd ? "absolute top-1/2 w-full border-t border-[#68816e]" : "absolute left-1/2 h-full border-l border-[#68816e]"} />
        <div className={`absolute left-1/2 top-1/2 h-1/3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#68816e] ${goalEnd ? "w-1/4" : "aspect-square"}`} />
        <div className={goalEnd ? "absolute left-1/4 top-0 h-[14%] w-1/2 border-x border-b border-[#68816e]" : "absolute left-0 top-1/4 h-1/2 w-[14%] border-y border-r border-[#68816e]"} />
        <div className={goalEnd ? "absolute bottom-0 left-1/4 h-[14%] w-1/2 border-x border-t border-[#68816e]" : "absolute right-0 top-1/4 h-1/2 w-[14%] border-y border-l border-[#68816e]"} />
      </div>
      {clip.actors.map(actor => {
        const [x,y] = projectEyeTestPoint(pointAt(current.positions[actor.id], next.positions[actor.id], ratio), clip.viewpoint);
        const selected = actor.id === selectedId;
        const tokenClass = `inline-flex size-[1.4rem] items-center justify-center border text-xs font-bold leading-none sm:size-7 ${actor.side === "dark" ? "rounded-full border-white/70 bg-[#16271f] text-white" : "rounded-[3px] border-[#16271f] bg-[#e0e6dc] text-[#16271f]"} ${selected ? "outline outline-2 outline-offset-2 outline-[#f3cb70]" : ""}`;
        const style = { left: `${x}%`, top: `${y}%`, zIndex: selected ? 2 : undefined };
        if (!onSelect) return <span aria-hidden="true" key={actor.id} style={style} className="pointer-events-none absolute flex -translate-x-1/2 -translate-y-1/2"><span className={tokenClass}>{actor.shirt}</span></span>;
        return <button key={actor.id} type="button" tabIndex={-1} style={style} aria-label={`Select ${actor.contextual ? "unidentified " : ""}${actor.name}`}
          className="absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center sm:size-11"
          onClick={() => onSelect(actor.id)}>
          <span className={tokenClass}>{actor.shirt}</span>
        </button>;
      })}
      <span aria-hidden="true" className="pointer-events-none absolute z-[3] size-2.5 rounded-full border-2 border-[#213026] bg-[#ffe6a0] shadow-sm"
        style={{ left: `${ball[0]}%`, top: `${ball[1]}%`, transform: current.ownerId ? "translate(45%, 45%)" : "translate(-50%, -50%)" }} />
    </div>
    {onSelect && <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1" ref={roster} data-tutorial-id="observation-film-actors" role="group" aria-label="Players in view">
      {ordered.map((actor,index) => <button type="button" key={actor.id} data-observation-pitch-marker data-unidentified-shirt={actor.contextual || undefined}
        onClick={() => onSelect(actor.id)} onKeyDown={event => navigate(event, index)}
        aria-label={actor.contextual ? `Track unidentified ${actor.side} shirt ${actor.shirt}` : `Track ${actor.name}, ${actor.position}, ${actor.side} shirt ${actor.shirt}`}
        aria-pressed={actor.id === selectedId} tabIndex={actor.id === selectedId || (!hasSelection && index === 0) ? 0 : -1}
        className={`flex min-h-11 items-center gap-2 border-b-2 px-1 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)] ${actor.id === selectedId ? "border-[var(--primary)] text-[var(--foreground)]" : "border-transparent text-[var(--muted-foreground)]"}`}>
        <span className={`inline-flex size-5 items-center justify-center border text-xs font-bold ${actor.side === "dark" ? "rounded-full border-white/60 bg-[#16271f] text-white" : "rounded-sm border-[#212f24] bg-[#e0e6dc] text-[#16271f]"}`}>{actor.shirt}</span>{actor.contextual ? "Unidentified · " + actor.side : actor.name}
      </button>)}
    </div>}
  </div>;
}
