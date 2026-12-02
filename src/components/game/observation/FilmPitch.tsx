"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { canRenderGroundRecipe, pitchOrientationLabel, projectEyeTestPoint, sampleTouchlineFilm, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import { TacticalPitchSurface } from "./touchline/TacticalPitchSurface";
import { TouchlineSurface } from "./touchline/TouchlineSurface";
import { useFilmContactSound } from "./touchline/useFilmContactSound";
import type { FilmAngle, PlaybackClock } from "./touchline/filmCamera";

// Standard gamepad button indices on a Steam Deck or Xbox-style pad.
const padButtons = { select: 0, mark: 2, follow: 3, previousShirt: 14, nextShirt: 15 } as const;
const watchButtons = Object.values(padButtons);

const pointAt = (from: readonly number[], to: readonly number[], ratio: number) =>
  [from[0] + (to[0] - from[0]) * ratio, from[1] + (to[1] - from[1]) * ratio];

interface FilmPitchProps {
  possession: EyeTestPossession;
  seconds: number;
  selectedId: string | null;
  cameraId: string | null;
  onCameraChange: (id: string | null) => void;
  onSelect?: (id: string) => void;
  quickMarkButton?: RefObject<HTMLButtonElement | null>;
  label: string;
  initialAngle?: FilmAngle;
  controlledAngle?: FilmAngle;
  onAngleChange?: (angle: FilmAngle) => void;
  clock?: PlaybackClock;
  fitWorkspace?: boolean;
  onFirstPicture?: () => void;
  onPresented?: (seconds: number) => void;
}

/** The alternate transcript receives the very same frames and ball coordinates. */
export function FilmPitch(props: FilmPitchProps) {
  if (!props.possession.frames.length) return <p className="py-2 text-sm text-[var(--muted-foreground)]">
    The film for this passage is unavailable.
  </p>;
  return <RecordedPitch key={props.possession.clip.id} {...props} />;
}

function RecordedPitch({ possession, seconds, selectedId, cameraId, onCameraChange, onSelect, quickMarkButton, label, clock, fitWorkspace, initialAngle, controlledAngle, onAngleChange, onFirstPicture, onPresented }: FilmPitchProps) {
  const { clip, frames } = possession;
  const present = useFilmContactSound(clip, onSelect ? clock : undefined, onPresented);
  const container = useRef<HTMLDivElement>(null);
  const follow = useCallback(() => onCameraChange(null), [onCameraChange]);
  const track = (id: string) => { onCameraChange(id); onSelect?.(id); };
  const [localAngle, setAngle] = useState<FilmAngle>(initialAngle ?? clip.viewpoint ?? "touchline");
  const angle = controlledAngle ?? localAngle;
  const [renderState, setRenderState] = useState<"loading" | "ready" | "unavailable">("loading");
  const physicalGround = clip.v !== 1 && canRenderGroundRecipe(clip.ground) ? clip.ground : undefined;
  const cinematic = physicalGround && angle !== "tactical";
  const board = !cinematic || renderState !== "ready";
  useEffect(() => {
    if (!cinematic || renderState !== "loading") onFirstPicture?.();
  }, [cinematic, renderState, onFirstPicture]);

  useEffect(() => {
    if (!physicalGround && !quickMarkButton) return;
    const activeWatch = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false;
      const focused = document.activeElement;
      const focusedFilm = focused?.closest("[data-clip-id]");
      if (focusedFilm) return focusedFilm === container.current;
      const surface = container.current?.closest("[data-field-watch]");
      return Boolean(quickMarkButton && surface && (focused === document.body || surface.contains(focused))
        && surface.querySelector("[data-clip-id]") === container.current);
    };
    const shortcut = (event: globalThis.KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key !== "f" && key !== "m") return;
      const editing = event.target instanceof HTMLElement && event.target.closest("form,input,textarea,select,[contenteditable=true]");
      if (editing || event.isComposing || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !activeWatch()) return;
      if (key === "f") {
        event.preventDefault();
        follow();
      } else if (quickMarkButton?.current && !quickMarkButton.current.disabled) {
        event.preventDefault();
        quickMarkButton.current.click();
      }
    };
    const readButtons = () => {
      try {
        let bits = 0;
        for (const pad of navigator.getGamepads?.() ?? []) {
          if (pad?.mapping !== "standard") continue;
          for (const button of watchButtons) if (pad.buttons[button]?.pressed) bits |= 1 << button;
        }
        return bits;
      } catch { return 0; } // Embedded hosts may restrict gamepad access.
    };
    let previous = readButtons();
    const poll = window.setInterval(() => {
      const pressed = readButtons();
      const down = pressed & ~previous;
      previous = pressed;
      if (!down || document.hidden || !activeWatch()) return;
      const focused = document.activeElement;
      if (focused?.closest("form,select,textarea,input,[contenteditable=true]")) return;
      const pressedNow = (button: number) => Boolean(down & (1 << button));
      if (pressedNow(padButtons.follow)) follow();
      if (pressedNow(padButtons.mark)) quickMarkButton?.current?.click();
      const shirts = Array.from(container.current?.querySelectorAll<HTMLButtonElement>("[data-observation-pitch-marker]") ?? []);
      if (!shirts.length) return;
      const index = shirts.findIndex(shirt => shirt === focused);
      if (pressedNow(padButtons.previousShirt) || pressedNow(padButtons.nextShirt)) {
        const delta = pressedNow(padButtons.previousShirt) ? -1 : 1;
        const next = index < 0 ? shirts.find(shirt => shirt.tabIndex === 0) : shirts[(index + delta + shirts.length) % shirts.length];
        next?.focus();
      } else if (pressedNow(padButtons.select) && index >= 0) shirts[index].click();
    }, 24);
    document.addEventListener("keydown", shortcut);
    return () => { window.clearInterval(poll); document.removeEventListener("keydown", shortcut); };
  }, [physicalGround, follow, quickMarkButton]);
  const viewpoint = clip.v !== 1 ? (angle === "goalEnd" ? angle : "touchline") : clip.viewpoint;
  const index = Math.min(frames.length - 1, Math.floor(seconds / 2));
  const current = frames[index];
  const next = frames[Math.min(index + 1, frames.length - 1)];
  const ratio = Math.min(1, Math.max(0, (seconds - current.seconds) / 2));
  const goalEnd = viewpoint === "goalEnd";
  const physical = board && clip.v !== 1 ? sampleTouchlineFilm(possession, seconds) : undefined;
  const pitchCoverage = physicalGround ? 92 : 100;
  const toBoard = (point: { x: number; z: number }) => clip.v !== 1
    ? [50 + point.x / clip.ground.lengthM * pitchCoverage, 50 + point.z / clip.ground.widthM * pitchCoverage] : [50, 50];
  const ball = projectEyeTestPoint(physical ? toBoard(physical.ball) : pointAt(current.ball, next.ball, ratio), viewpoint);
  const boardBallX = clip.v === 3 && clip.observationRevision === 3 ? ball[0] / 50 - 1 : undefined;
  useLayoutEffect(() => {
    if (board) present(seconds, boardBallX);
  }, [board, boardBallX, present, seconds]);
  const roster = useRef<HTMLDivElement>(null);
  const ordered = useMemo(() => [...clip.actors].sort((a, b) => Number(Boolean(a.contextual)) - Number(Boolean(b.contextual))), [clip.actors]);
  const [focusedShirt, setFocusedShirt] = useState<string | null>(null);
  const tabStop = focusedShirt ?? selectedId ?? ordered[0]?.id;
  useEffect(() => {
    const strip = roster.current;
    const button = strip?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!strip || !button) return;
    const { left, right } = button.getBoundingClientRect();
    const bounds = strip.getBoundingClientRect();
    if (left < bounds.left) strip.scrollLeft -= bounds.left - left;
    else if (right > bounds.right) strip.scrollLeft += right - bounds.right;
  }, [selectedId]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, actorIndex: number) {
    const keys = ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"];
    if (!keys.includes(event.key) || !onSelect) return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    let target = (actorIndex + ordered.length + delta) % ordered.length;
    if (event.key === "Home") target = 0;
    if (event.key === "End") target = ordered.length - 1;
    const focus = roster.current?.querySelectorAll<HTMLButtonElement>("[data-observation-pitch-marker]")[target];
    focus?.focus({ preventScroll: true });
    focus?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return <div ref={container} className={fitWorkspace ? "flex min-w-0 flex-col" : undefined} data-camera-target={cameraId ?? "play"} data-note-subject={selectedId ?? undefined} data-film-seconds={seconds} data-clip-id={clip.id}>
    <div className={`mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)] ${fitWorkspace ? "order-2" : ""}`}>
      <span>{label} · {physicalGround ? <><strong className="font-semibold text-[var(--foreground)]">{physicalGround.groundName}</strong>{" · "}{physicalGround.pitchName} · {physicalGround.locality}</>
        : clip.v !== 1 ? "Recorded pitch" : clip.venue === "smallSided" ? "Small-sided game" : "Full-pitch game"}</span>
      {physicalGround ? <div className="flex items-center gap-2">
        <button type="button" aria-keyshortcuts="F" title="Follow play (F or controller Y)" aria-pressed={cameraId === null} onClick={follow}
          className="min-h-11 rounded border border-[var(--border)] px-2 font-medium text-[var(--foreground)] aria-pressed:border-[var(--primary)]">Follow play</button>
        <label className="inline-flex min-h-11 items-center gap-1.5">Camera
        <select aria-label="Camera angle" value={angle}
          onChange={event => { if (angle === "tactical") setRenderState("loading");
            const nextAngle = event.target.value as FilmAngle; setAngle(nextAngle); onAngleChange?.(nextAngle); }}
          className="min-h-11 rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--foreground)]">
          <option value="touchline">Touchline</option><option value="goalEnd">Behind the goal</option>
          <option value="wide">Wide touchline</option><option value="tactical">Tactical board</option>
        </select>
      </label></div> : <span>{pitchOrientationLabel(viewpoint, clip.attackingSide ?? "dark")}</span>}
    </div>
    <div className={`relative isolate w-full overflow-hidden rounded border border-[#607967] bg-[#294335] ${fitWorkspace ? "order-1 h-[clamp(14rem,43dvh,23rem)] sm:h-[clamp(17rem,50dvh,32rem)] lg:h-[clamp(17rem,calc(100dvh-21rem),72dvh)]" : "aspect-[1.9]"}`} role="group" aria-label={`${label} pitch`}>
      {board && <div className="absolute inset-0" data-testid="touchline-tactical-board">
      {physicalGround ? <TacticalPitchSurface ground={physicalGround} goalEnd={goalEnd} /> : <div aria-hidden="true" className="pointer-events-none absolute inset-[4%] border border-[#68816e]">
        <div className={goalEnd ? "absolute top-1/2 w-full border-t border-[#68816e]" : "absolute left-1/2 h-full border-l border-[#68816e]"} />
        <div className={`absolute left-1/2 top-1/2 h-1/3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#68816e] ${goalEnd ? "w-1/4" : "aspect-square"}`} />
        <div className={goalEnd ? "absolute left-1/4 top-0 h-[14%] w-1/2 border-x border-b border-[#68816e]" : "absolute left-0 top-1/4 h-1/2 w-[14%] border-y border-r border-[#68816e]"} />
        <div className={goalEnd ? "absolute bottom-0 left-1/4 h-[14%] w-1/2 border-x border-t border-[#68816e]" : "absolute right-0 top-1/4 h-1/2 w-[14%] border-y border-l border-[#68816e]"} />
      </div>}
      {clip.actors.map(actor => {
        const recorded = physical?.actors[actor.id];
        const [x,y] = projectEyeTestPoint(recorded ? toBoard(recorded) : pointAt(current.positions[actor.id], next.positions[actor.id], ratio), viewpoint);
        const selected = actor.id === selectedId;
        const tokenClass = `inline-flex size-[1.4rem] items-center justify-center border text-xs font-bold leading-none sm:size-7 ${actor.side === "dark" ? "rounded-full border-white/70 bg-[#16271f] text-white" : "rounded-[3px] border-[#16271f] bg-[#e0e6dc] text-[#16271f]"} ${selected ? "outline outline-2 outline-offset-2 outline-[#f3cb70]" : ""}`;
        const style = { left: `${x}%`, top: `${y}%`, zIndex: selected ? 2 : undefined };
        if (!onSelect) return <span aria-hidden="true" key={actor.id} style={style} className="pointer-events-none absolute flex -translate-x-1/2 -translate-y-1/2"><span className={tokenClass}>{actor.shirt}</span></span>;
        return <button key={actor.id} type="button" tabIndex={-1} style={style} aria-label={`Select ${actor.contextual ? "unidentified " : ""}${actor.name}`}
          className="absolute flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center sm:size-11"
          onClick={() => track(actor.id)}>
          <span className={tokenClass}>{actor.shirt}</span>
        </button>;
      })}
      <span aria-hidden="true" className="pointer-events-none absolute z-[3] size-2.5 rounded-full border-2 border-[#213026] bg-[#ffe6a0] shadow-sm"
        style={{ left: `${ball[0]}%`, top: `${ball[1]}%`, transform: !physical && current.ownerId ? "translate(45%, 45%)" : "translate(-50%, -50%)" }} />
      </div>}
      {cinematic && <TouchlineSurface possession={possession} seconds={seconds} cameraId={cameraId} selectedId={selectedId}
        angle={angle} clock={clock} onSelect={onSelect ? track : undefined} onPresented={present} onRenderState={setRenderState} />}
    </div>
    {clip.v !== 1 && <div className="order-4 mt-1 flex flex-wrap justify-between gap-x-2 text-xs text-[var(--muted-foreground)]">
      <span>{clip.officialFixture && "Reconstructed passage · "}{clip.venue === "smallSided" ? "Small-sided game" : "Full-pitch game"}{physicalGround && ` · ${physicalGround.playersPerSide} a side · ${physicalGround.surface} · ${physicalGround.indoor ? "indoors" : physicalGround.weather}`}</span>
      <span>{!physicalGround ? "Tactical view · venue artwork unavailable" : cinematic && renderState === "unavailable" ? "Tactical view · 3D unavailable" : pitchOrientationLabel(viewpoint, clip.attackingSide)}</span>
    </div>}
    {onSelect && <div className="order-3 flex min-w-0 items-center gap-1">
      <div className="flex min-w-0 flex-1 snap-x snap-proximity gap-x-2 overflow-x-auto overscroll-x-contain [scrollbar-color:var(--muted-foreground)_var(--surface)] [scrollbar-width:thin]" ref={roster} data-tutorial-id="observation-film-actors" role="group" aria-label="Players in view">
        {ordered.map((actor,index) => <button type="button" key={actor.id} data-observation-pitch-marker data-unidentified-shirt={actor.contextual || undefined}
          onClick={() => track(actor.id)} onFocus={() => setFocusedShirt(actor.id)} onKeyDown={event => navigate(event, index)}
          aria-label={actor.contextual ? `Track unidentified ${actor.side} shirt ${actor.shirt}` : `Track ${actor.name}, ${actor.position}, ${actor.side} shirt ${actor.shirt}`}
          aria-pressed={actor.id === selectedId} tabIndex={actor.id === tabStop ? 0 : -1}
          className={`flex min-h-11 min-w-0 shrink-0 basis-[calc((100%-0.5rem)/2)] snap-start items-center gap-2 border-b-2 px-1 text-left text-sm [overflow-wrap:anywhere] sm:basis-auto sm:whitespace-nowrap focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--primary)] ${actor.id === selectedId ? "border-[var(--primary)] text-[var(--foreground)]" : "border-transparent text-[var(--muted-foreground)]"}`}>
          <span className={`inline-flex size-5 shrink-0 items-center justify-center border text-xs font-bold ${actor.side === "dark" ? "rounded-full border-white/60 bg-[#16271f] text-white" : "rounded-sm border-[#212f24] bg-[#e0e6dc] text-[#16271f]"}`}>{actor.shirt}</span>{actor.contextual ? "Unidentified · " + actor.side : actor.name}
        </button>)}
      </div>
      {ordered.length > 2 && <button type="button" className="min-h-11 w-16 shrink-0 rounded border border-[var(--border)] px-2 text-sm text-[var(--foreground)] sm:hidden"
        aria-label={`Show the next shirts (${ordered.length} players in view)`} onClick={() => {
          const strip = roster.current;
          if (!strip) return;
          const more = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
          strip.scrollLeft = more ? strip.scrollLeft + strip.clientWidth : 0;
        }}>More <span aria-hidden="true">›</span></button>}
    </div>}
  </div>;
}
