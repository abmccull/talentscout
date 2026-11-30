"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "framer-motion";
import type { EyeTestMarkInput } from "@/engine/core/types";
import type { ObservationSession, SessionPhase } from "@/engine/observation/types";
import { getEyeTestPossession, playEyeTestClip, projectEyeTestPoint, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import { getScoutObservationTools } from "@/engine/scout/development";
import { useGameStore } from "@/stores/gameStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { FilmPitch } from "./FilmPitch";
import { FrameMarkForm } from "./FrameMarkForm";
import { ObservationPitch as LegacyObservationPitch } from "./LegacyObservationPitch";

interface ObservationPitchProps {
  session: ObservationSession;
  phase: SessionPhase;
  selectedPlayerId: string | null;
  onSelectPlayer: (playerId: string) => void;
}

const buttonClass = "min-h-11 rounded border border-[var(--border)] px-3 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)] disabled:opacity-45";

function FrameAccount({ film, index, label }: { film: EyeTestPossession; index: number; label: string }) {
  const frame = film.frames[index];
  const owner = film.clip.actors.find(actor => actor.id === frame.ownerId);
  const [ballX,ballY] = projectEyeTestPoint(frame.ball, film.clip.viewpoint);
  return <section aria-label={label} className="mt-2">
    <h4 className="text-sm font-semibold">{label} · {frame.seconds}s</h4>
    <p className="mt-1 text-sm text-[var(--muted-foreground)]">
      {owner ? `${owner.name} has the ball.` : "The ball is between shirts."}{" "}
      Ball position {Math.round(ballX)}% across and {Math.round(ballY)}% down.
    </p>
    <ul className="mt-2 space-y-1 text-sm text-[var(--muted-foreground)]">
      {film.clip.actors.map(actor => {
        const [x,y] = projectEyeTestPoint(frame.positions[actor.id], film.clip.viewpoint);
        return <li key={actor.id}><strong className="font-medium text-[var(--foreground)]">{actor.side === "light" ? "Light" : "Dark"} {actor.shirt}.</strong>{" "}
          {frame.facts[actor.id].description} ({Math.round(x)}% across, {Math.round(y)}% down.)</li>;
      })}
    </ul>
  </section>;
}

function EyeTestPitch({ session, phase, selectedPlayerId, onSelectPlayer }: ObservationPitchProps) {
  const film = useMemo(() => getEyeTestPossession(session, phase.index), [session, phase.index]);
  const record = useGameStore(s => s.markEyeTestObservation);
  const journal = useGameStore(s => s.gameState?.reflectionJournal);
  const scout = useGameStore(s => s.gameState?.scout);
  const tools = scout && getScoutObservationTools(scout);
  const preference = useReducedMotion();
  const setting = useSettingsStore(s => s.reducedMotion);
  const reducedMotion = Boolean(preference || setting);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [compare, setCompare] = useState(false);
  const [transcript, setTranscript] = useState(false);
  const [watchHelp, setWatchHelp] = useState(false);
  const [draft, setDraft] = useState<{ playerId: string; frameIndex: number } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const openButton = useRef<HTMLButtonElement>(null);
  const formRegion = useRef<HTMLDivElement>(null);
  const resumeAt = useRef(0);
  const length = (film?.frames.length ?? 1) - 1;
  const previous = useMemo(() => {
    if (!tools?.compareMovement || !selectedPlayerId || !journal || !session.players.some(player => player.playerId === selectedPlayerId)) return;
    const records = Object.values(journal).filter(entry => entry.sessionId !== session.id
      && (!session.watchSourceId || entry.watchSourceId !== session.watchSourceId)
      && entry.eyeTestMarks?.some(mark => mark.playerId === selectedPlayerId));
    records.sort((a,b) => b.season - a.season || b.week - a.week || b.id.localeCompare(a.id));
    for (const entry of records) {
      const mark = entry.eyeTestMarks?.findLast(candidate => candidate.playerId === selectedPlayerId);
      const clip = entry.eyeTestClips?.find(candidate => candidate.id === mark?.clipId && candidate.v === 1);
      if (clip) return { film: playEyeTestClip(clip), label: `Earlier watch · S${entry.season} W${entry.week}` };
    }
  }, [journal, selectedPlayerId, session.id, session.watchSourceId, session.players, tools?.compareMovement]);
  const comparison = compare ? previous : undefined;

  useEffect(() => {
    if (!playing || !length) return;
    const start = performance.now() - resumeAt.current * 1000;
    let handle = 0;
    let last = -100;
    function tick(now: number) {
      const seconds = Math.min(length * 2, (now - start) / 1000);
      if (now - last >= 80 || seconds >= length * 2) {
        last = now;
        setElapsed(reducedMotion ? Math.floor(seconds / 2) * 2 : seconds);
      }
      if (seconds < length * 2) handle = requestAnimationFrame(tick);
      else setPlaying(false);
    }
    function onVisibility() { if (document.hidden) setPlaying(false); }
    document.addEventListener("visibilitychange", onVisibility);
    handle = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(handle);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [playing, length, reducedMotion]);
  useEffect(() => {
    if (draft) formRegion.current?.querySelector<HTMLSelectElement>("select")?.focus();
  }, [draft]);

  if (!film) return <p className="p-4 text-sm text-[var(--muted-foreground)]">No identified players are in view during this passage.</p>;
  const selected = film.clip.actors.find(actor => actor.id === selectedPlayerId);
  const index = Math.min(length, Math.floor(elapsed / 2));
  const hasMark = session.eyeTestMarks?.some(mark => mark.phaseIndex === phase.index && mark.playerId === selected?.id);
  const draftActor = draft && film.clip.actors.find(actor => actor.id === draft.playerId);
  const existing = draft && session.eyeTestMarks?.find(mark => mark.phaseIndex === phase.index && mark.playerId === draft.playerId);
  const ages = film.clip.actors.filter(actor => !actor.contextual && actor.side !== selected?.side && actor.age !== undefined).map(actor => actor.age!);

  function step(frameIndex: number) {
    setPlaying(false);
    setElapsed(Math.max(0, Math.min(length, frameIndex)) * 2);
  }
  function playPause() {
    if (playing) { setPlaying(false); return; }
    resumeAt.current = elapsed >= length * 2 ? 0 : elapsed;
    setElapsed(resumeAt.current);
    setPlaying(true);
  }
  function beginMark() {
    if (!selected) return;
    step(index);
    setAnnouncement("");
    setDraft({ playerId: selected.id, frameIndex: index });
  }
  function keepFrame() {
    if (!selected || !film || hasMark) return;
    step(index);
    const fact = film.frames[index].facts[selected.id];
    const saved = record({
      phaseIndex: phase.index, frameIndex: index, playerId: selected.id, factId: fact.id,
      interpretation: "noConclusion", confidence: "tentative", reaction: "needs_more_data", nextTest: "",
    });
    setAnnouncement(saved
      ? `Mark saved for ${selected.name} at ${index * 2}s. You can leave your read open.`
      : "The frame could not be saved. Select it again to retry.");
    if (saved) openButton.current?.focus({ preventScroll: true });
  }
  function closeMark() {
    setDraft(null);
    openButton.current?.focus({ preventScroll: true });
  }
  function save(input: EyeTestMarkInput) {
    if (!record(input)) return false;
    setAnnouncement(`Mark saved for ${draftActor?.name} at ${input.frameIndex * 2}s.`);
    closeMark();
    return true;
  }
  function select(id: string) {
    setPlaying(false);
    onSelectPlayer(id);
  }
  const notebook = draft && document.getElementById("eye-test-notebook-editor");
  const editor = draft && draftActor && <div ref={formRegion}>
    <FrameMarkForm key={`${draft.playerId}:${draft.frameIndex}`} actor={draftActor} phaseIndex={phase.index}
      frameIndex={draft.frameIndex} fact={film.frames[draft.frameIndex].facts[draft.playerId]}
      existing={existing || undefined} onSave={save} onClose={closeMark} />
  </div>;
  return <section className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[var(--surface)] px-3 py-3 sm:px-5" aria-labelledby="observation-pitch-heading" data-testid="observation-pitch">
    <header className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="observation-pitch-heading" className="font-editorial text-xl">Touchline watch</h2>
      <span className="text-sm tabular-nums text-[var(--muted-foreground)]">{phase.minute}′ · Passage {phase.index + 1}</span>
    </header>
    <div className={comparison ? "grid gap-3 xl:grid-cols-2" : ""}>
      <FilmPitch possession={film} seconds={elapsed} selectedId={selectedPlayerId} onSelect={select} label="Live passage" />
      {comparison && <FilmPitch possession={comparison.film} seconds={elapsed} selectedId={selectedPlayerId} label={comparison.label} />}
    </div>
    <div role="group" aria-label="Passage playback" className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass} onClick={playPause} aria-label={playing ? "Pause passage" : elapsed >= length * 2 ? "Replay passage" : "Play passage"}>{playing ? "Pause" : elapsed >= length * 2 ? "Replay" : "Play"}</button>
      <button type="button" className={buttonClass} disabled={index === 0} onClick={() => step(index - 1)} aria-label="Previous frame">←</button>
      <button type="button" className={buttonClass} disabled={index === length} onClick={() => step(index + 1)} aria-label="Next frame">→</button>
      <label className="flex min-h-11 min-w-24 flex-1 items-center gap-2">
        <input type="range" aria-label="Passage frame" aria-valuetext={`Frame ${index + 1} of ${length + 1}, ${index * 2} seconds`} className="min-w-12 flex-1 accent-[var(--primary)]"
          min={0} max={length} step={1} value={index} onChange={e => step(Number(e.target.value))} />
        <span className="w-10 text-right text-xs tabular-nums">{index * 2} / {length * 2}s</span>
      </label>
    </div>
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <button type="button" data-tutorial-id="observation-flag-moment" className="min-h-11 rounded bg-[var(--primary)] px-3 text-sm font-semibold text-[var(--primary-foreground)] disabled:opacity-50" disabled={!selected || hasMark} onClick={keepFrame}>
        Mark this frame
      </button>
      <button type="button" ref={openButton} data-observation-interpret className={buttonClass} disabled={!selected} onClick={beginMark}>Interpret this frame</button>
      <button type="button" aria-expanded={transcript} className={buttonClass} onClick={() => { step(index); setTranscript(!transcript); }}>Frame transcript</button>
      <button type="button" aria-expanded={watchHelp} aria-controls="watch-reading-help" className="min-h-11 px-2 text-sm underline"
        onClick={() => { setPlaying(false); setWatchHelp(!watchHelp); }}>How to watch</button>
      {previous && <button type="button" aria-pressed={compare} className={buttonClass} onClick={() => setCompare(!compare)}>Compare earlier passage</button>}
    </div>
    <p id="watch-reading-help" hidden={!watchHelp} className="mt-2 max-w-prose text-sm text-[var(--muted-foreground)]">
      Each numbered shirt is a player. The small yellow dot is the ball. Follow one shirt through a pass. Did they move into open space before the pass or after it?
      Use the arrows or Frame transcript to take it one step at a time. You can save what you see before deciding what it means.
    </p>
    {!selected && <p className="mt-1 text-sm text-[var(--muted-foreground)]">Pick a shirt to follow. When something catches your eye, mark the frame.</p>}
    {tools?.physicalContext && selected?.age && ages.length > 0 ? <p className="mt-2 text-sm text-[var(--muted-foreground)]">Known age context · {selected.name} is {selected.age}. Identified opposition: {Math.min(...ages) === Math.max(...ages) ? Math.min(...ages) : `${Math.min(...ages)}–${Math.max(...ages)}`}.</p> : null}
    <p className="mt-1 text-sm text-[var(--muted-foreground)]" role="status">{announcement}</p>
    {notebook ? createPortal(editor, notebook) : editor}
    {transcript && <div className="mt-3 border-t border-[var(--border)] pt-2">
      <FrameAccount film={film} index={index} label="Live frame transcript" />
      {comparison && <FrameAccount film={comparison.film} index={index} label={comparison.label} />}
    </div>}
  </section>;
}

export const ObservationPitch = memo(function ObservationPitch(props: ObservationPitchProps) {
  return props.session.eyeTestVersion === 1
    ? <EyeTestPitch key={`${props.session.id}:${props.phase.index}`} {...props} />
    : <LegacyObservationPitch {...props} />;
});
