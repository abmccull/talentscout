"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import type { EyeTestMark, EyeTestMarkInput } from "@/engine/core/types";
import type { ObservationSession, SessionPhase } from "@/engine/observation/types";
import { eyeTestFrameAt, getEyeTestPossession, playEyeTestClip, projectEyeTestPoint, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import { eyeTestMarkAt } from "@/engine/observation/eyeTestNotebook";
import { evidenceTime } from "@/engine/observation/touchlineMotion";
import { earlierNamedPassage, FRAME_READ_LABELS, isUnannotatedBookmark, markTime } from "@/engine/observation/frameComparison";
import { getScoutObservationTools } from "@/engine/scout/development";
import { useGameStore } from "@/stores/gameStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { FilmPitch } from "./FilmPitch";
import { PassageAttendance } from "./passageAttendance";
import { preparedFilm, scheduleFilmPreparation } from "./prepareObservationFilm";
import { OriginalWatchRead } from "./EyeTestEvidenceNote";
import { FrameMarkForm } from "./FrameMarkForm";
import { ObservationPitch as LegacyObservationPitch } from "./LegacyObservationPitch";
import { adjacentFilmFrame, clockSeconds, type FilmAngle, type PlaybackClock } from "./touchline/filmCamera";

interface ObservationPitchProps {
  session: ObservationSession;
  phase: SessionPhase;
  selectedPlayerId: string | null;
  onSelectPlayer: (playerId: string) => void;
  showHalfTimeLink?: boolean;
}

const buttonClass = "min-h-11 rounded border border-[var(--border)] px-3 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)] disabled:opacity-45";

function FrameAccount({ film, seconds, label, angle }: { film: EyeTestPossession; seconds: number; label: string; angle?: FilmAngle }) {
  const viewpoint = angle ? (angle === "goalEnd" ? "goalEnd" : "touchline") : film.clip.viewpoint;
  const frame = eyeTestFrameAt(film, seconds);
  const owner = film.clip.actors.find(actor => actor.id === frame.ownerId);
  const [ballX,ballY] = projectEyeTestPoint(frame.ball, viewpoint);
  return <section aria-label={label} className="mt-2">
    <h4 className="text-sm font-semibold">{label} · {frame.seconds}s</h4>
    <p className="mt-1 text-sm text-[var(--muted-foreground)]">
      {film.clip.v !== 1 && film.clip.officialFixture && "Reconstructed passage from the fixture team sheet. "}
      {owner ? `${owner.name} has the ball.` : "The ball is between shirts."}{" "}
      Ball position {Math.round(ballX)}% across and {Math.round(ballY)}% down.
      {film.clip.v !== 1 && ` Positions use the ${viewpoint === "goalEnd" ? "goal-end" : "touchline"} pitch map.`}
    </p>
    <ul className="mt-2 space-y-1 text-sm text-[var(--muted-foreground)]">
      {film.clip.actors.map(actor => {
        const [x,y] = projectEyeTestPoint(frame.positions[actor.id], viewpoint);
        return <li key={actor.id}><strong className="font-medium text-[var(--foreground)]">{actor.side === "light" ? "Light" : "Dark"} {actor.shirt}.</strong>{" "}
          {frame.facts[actor.id].description} ({Math.round(x)}% across, {Math.round(y)}% down.)</li>;
      })}
    </ul>
  </section>;
}

function EyeTestPitch({ session, phase, selectedPlayerId, onSelectPlayer, showHalfTimeLink }: ObservationPitchProps) {
  const film = useMemo(() => session.recordedFilm
    ? session.recordedFilm[phase.index] && preparedFilm(session.recordedFilm[phase.index])
    : getEyeTestPossession(session, phase.index), [session, phase.index]);
  const nextClip = session.recordedFilm?.[phase.index + 1];
  const surface = useRef<HTMLElement>(null);
  const record = useGameStore(s => s.markEyeTestObservation);
  const journal = useGameStore(s => s.gameState?.reflectionJournal);
  const reports = useGameStore(s => s.gameState?.reports);
  const scout = useGameStore(s => s.gameState?.scout);
  const tools = scout && getScoutObservationTools(scout);
  const preference = useReducedMotion();
  const setting = useSettingsStore(s => s.reducedMotion);
  const reducedMotion = Boolean(preference || setting);
  const [elapsed, setElapsed] = useState(0);
  const [clock, setClock] = useState<PlaybackClock>();
  const [rate, setRate] = useState(1);
  const playing = Boolean(clock);
  // Both synchronized views use the same subject. This watch is keyed by passage;
  // changing passage resets the camera while the parent retains the notebook subject.
  const [cameraId, setCameraId] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [pinned, setPinned] = useState<{ clipId: string; playerId: string; seconds: number }>();
  const [liveAngle, setLiveAngle] = useState<FilmAngle>(session.eyeTestFollowUp?.viewpoint ?? film?.clip.viewpoint ?? "touchline");
  const [earlierAngle, setEarlierAngle] = useState<FilmAngle>();
  const [transcript, setTranscript] = useState(false);
  const [watchHelp, setWatchHelp] = useState(false);
  const [watchTools, setWatchTools] = useState(false);
  const [draft, setDraft] = useState<{ playerId: string; frameIndex: number; seconds: number; angle: FilmAngle; cameraTargetId: string | null } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const quickMarkButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const formRegion = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const presentedAt = useRef(0);
  const completedHere = useRef(false);
  const attendance = useMemo(() => new PassageAttendance(), []);
  const onPresented = useCallback((seconds: number) => {
    presentedAt.current = seconds;
    if (attendance.present(seconds) && session.fieldwork && !completedHere.current) {
      completedHere.current = true;
      useGameStore.getState().completeFieldworkPassage(session.id, phase.index);
    }
  }, [session.id, phase.index, session.fieldwork, attendance]);
  const length = (film?.frames.length ?? 1) - 1;
  const firstPicture = useCallback(() => {
    if (started.current || !length || !film || film.clip.v === 1 || reducedMotion || document.hidden) return;
    started.current = true;
    setClock({ startedAt: performance.now(), startSeconds: 0, endSeconds: length * 2 });
  }, [film, length, reducedMotion]);
  // Build the next film's witness and camera while the scout has stopped to mark or advance.
  const resting = !playing && elapsed > 0;
  useEffect(() => {
    if (!resting || !nextClip) return;
    return scheduleFilmPreparation(nextClip, () => surface.current?.querySelector("canvas")?.getBoundingClientRect());
  }, [nextClip, resting]);
  const previous = useMemo(() => {
    if (!tools?.compareMovement || !selectedPlayerId || !scout?.id
      || !film?.clip.actors.some(actor => actor.id === selectedPlayerId && !actor.contextual)
      || !session.players.some(player => player.playerId === selectedPlayerId)) return;
    const previous = earlierNamedPassage(selectedPlayerId, session.id, session.watchSourceId ?? "session:" + session.id,
      scout.id, journal, reports);
    if (previous) return { film: playEyeTestClip(previous.clip), markedSeconds: previous.markedSeconds, label: `Earlier watch · S${previous.season} W${previous.week}` };
  }, [film, scout?.id, journal, reports, selectedPlayerId, session.id, session.watchSourceId, session.players, tools?.compareMovement]);
  const comparison = compare ? previous : undefined;
  const pinnedTime = comparison && pinned?.clipId === comparison.film.clip.id && pinned.playerId === selectedPlayerId
    ? pinned.seconds : undefined;

  useEffect(() => {
    if (!clock || !length) return;
    const activeClock = clock;
    let handle = 0;
    let last = -100;
    function tick(now: number) {
      const seconds = clockSeconds(activeClock, now);
      if (now - last >= 80 || seconds >= length * 2) {
        last = now;
        setElapsed(reducedMotion ? Math.floor(seconds / 2) * 2 : seconds);
      }
      if (seconds < length * 2) handle = requestAnimationFrame(tick);
      else setClock(undefined);
    }
    function onVisibility() {
      if (document.hidden) {
        const at = clockSeconds(activeClock, performance.now());
        setElapsed(reducedMotion ? Math.floor(at / 2) * 2 : at);
        setClock(undefined);
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    handle = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(handle);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [clock, length, reducedMotion]);
  useEffect(() => {
    if (draft) formRegion.current?.querySelector<HTMLSelectElement>("select")?.focus();
  }, [draft]);

  if (!film && session.recordedFilm) return <section className="space-y-2 p-4 text-sm">
    <h2 className="font-semibold">This passage cannot be replayed.</h2>
    {session.eyeTestMarks?.filter(mark => mark.phaseIndex === phase.index).map(mark =>
      <p key={mark.id}>Saved frame · {markTime(mark)}s</p>)}
  </section>;
  if (!film) return <p className="p-4 text-sm text-[var(--muted-foreground)]">No identified players are in view during this passage.</p>;
  const selected = film.clip.actors.find(actor => actor.id === selectedPlayerId);
  const index = Math.min(length, Math.floor(elapsed / 2));
  const displayedSeconds = film.clip.v !== 1 ? Number(elapsed.toFixed(3)) : index * 2;
  const passageMarks = (session.eyeTestMarks ?? []).filter(mark => mark.clipId === film.clip.id);
  const hasMark = selected && (film.clip.v !== 3 || !playing)
    && eyeTestMarkAt(passageMarks, film.clip, selected.id, elapsed, index);
  const draftActor = draft && film.clip.actors.find(actor => actor.id === draft.playerId);
  const existing = draft && eyeTestMarkAt(passageMarks, film.clip, draft.playerId, draft.seconds, draft.frameIndex);
  const ages = film.clip.actors.filter(actor => !actor.contextual && actor.side !== selected?.side && actor.age !== undefined).map(actor => actor.age!);

  function step(frameIndex: number) {
    started.current = true;
    setClock(undefined);
    const seconds = Math.max(0, Math.min(length, frameIndex)) * 2;
    attendance.seek(seconds);
    setElapsed(seconds);
  }
  function pauseAtPlayhead() {
    started.current = true;
    // During a slow frame the wall clock can already be on the far side of a touch.
    // Freeze the picture the scout actually saw before looking up its notebook evidence.
    const actual = presentedAt.current;
    const seconds = film!.clip.v !== 1 ? eyeTestFrameAt(film!, actual).seconds : Math.floor(actual / 2) * 2;
    setClock(undefined);
    setElapsed(actual);
    return seconds;
  }
  function playPause() {
    started.current = true;
    if (playing) { pauseAtPlayhead(); return; }
    const startSeconds = elapsed >= length * 2 ? 0 : elapsed;
    attendance.seek(startSeconds);
    setElapsed(startSeconds);
    setClock({ startedAt: performance.now(), startSeconds, endSeconds: length * 2, rate });
  }
  function changeSpeed() {
    const nextRate = rate === 1 ? 0.5 : 1;
    if (clock) {
      const now = performance.now();
      const at = clockSeconds(clock, now);
      setElapsed(at);
      setClock({ ...clock, startSeconds: at, startedAt: now, rate: nextRate });
    }
    setRate(nextRate);
  }
  function beginMark() {
    if (!selected) return;
    const seconds = pauseAtPlayhead();
    setAnnouncement("");
    setDraft({ playerId: selected.id, frameIndex: Math.floor(seconds / 2), seconds, angle: liveAngle, cameraTargetId: cameraId });
  }
  function keepFrame() {
    if (!selected || !film) return;
    const seconds = session.fieldwork && film.clip.v !== 1 ? evidenceTime(presentedAt.current, true) : pauseAtPlayhead();
    const savedFrame = eyeTestMarkAt(passageMarks, film.clip, selected.id, seconds, Math.floor(seconds / 2));
    if (savedFrame) {
      setAnnouncement(`Frame already saved for ${selected.name} at ${markTime(savedFrame)}s.`);
      return;
    }
    const fact = eyeTestFrameAt(film, seconds).facts[selected.id];
    const saved = record({
      phaseIndex: phase.index, frameIndex: Math.floor(seconds / 2), playerId: selected.id, factId: fact.id,
      ...(film.clip.v !== 1 && { atSeconds: seconds, cameraAngle: liveAngle, cameraTargetId: cameraId }),
      interpretation: "noConclusion", confidence: "tentative", reaction: "needs_more_data", nextTest: "",
    });
    setAnnouncement(saved
      ? `Mark saved for ${selected.name} at ${seconds}s. You can leave your read open.`
      : "The frame could not be saved. Select it again to retry.");
    if (saved) {
      if (!session.fieldwork || !playing) openButton.current?.focus({ preventScroll: true });
      else if (document.activeElement === quickMarkButton.current) playButton.current?.focus({ preventScroll: true });
    }
  }
  function closeMark() {
    setDraft(null);
    openButton.current?.focus({ preventScroll: true });
  }
  function save(input: EyeTestMarkInput) {
    if (!draft || !record(film && film.clip.v !== 1 ? { ...input, cameraAngle: draft.angle, cameraTargetId: draft.cameraTargetId } : input)) return false;
    setAnnouncement(`Mark saved for ${draftActor?.name} at ${input.atSeconds ?? input.frameIndex * 2}s.`);
    closeMark();
    return true;
  }
  function revisit(mark: EyeTestMark) {
    started.current = true;
    setClock(undefined);
    setDraft(null);
    attendance.seek(markTime(mark));
    setElapsed(markTime(mark));
    onSelectPlayer(mark.playerId);
    setCameraId(mark.cameraTargetId === undefined ? mark.playerId : mark.cameraTargetId);
    if (mark.cameraAngle) setLiveAngle(mark.cameraAngle);
    setAnnouncement(`Returned to ${markTime(mark)}s.`);
    surface.current?.querySelector('[data-camera-target]')?.scrollIntoView({ block: "nearest" });
  }
  const editor = draft && draftActor && <div ref={formRegion}>
    <FrameMarkForm key={`${draft.playerId}:${draft.seconds}`} actor={draftActor} phaseIndex={phase.index}
      caseNotes={film.clip.v === 3 && film.clip.observationRevision === 3 && !draftActor.contextual}
      returnHypothesis={session.eyeTestFollowUp?.playerId === draftActor.id ? session.eyeTestFollowUp.hypothesis : undefined}
      frameIndex={draft.frameIndex} atSeconds={film.clip.v !== 1 ? draft.seconds : undefined} fact={eyeTestFrameAt(film, draft.seconds).facts[draft.playerId]}
      existing={existing || undefined} onSave={save} onClose={closeMark} />
  </div>;
  return <section ref={surface} className="min-w-0 bg-[var(--surface)] px-2 py-2 sm:px-4 lg:px-5" aria-labelledby="observation-pitch-heading" data-testid="observation-pitch" data-field-watch>
    <header className="mb-1 flex items-baseline justify-between gap-2 text-sm">
      <h2 id="observation-pitch-heading" tabIndex={-1} className="font-editorial text-lg">{film.clip.v !== 1 ? (film.clip.ground?.groundName ?? "Touchline watch") : "Touchline watch"}</h2>
      {showHalfTimeLink && <button type="button" className="min-h-11 text-sm font-semibold text-[var(--primary)]" onClick={() => document.getElementById("halftime-read-title")?.focus()}>Half-time choices</button>}
      <span className="text-sm tabular-nums text-[var(--muted-foreground)]">{phase.minute}′ · Passage {phase.index + 1}</span>
    </header>
    <div className={comparison ? "grid gap-3 xl:grid-cols-2" : ""}>
      <FilmPitch fitWorkspace possession={film} seconds={elapsed} clock={reducedMotion ? undefined : clock} selectedId={selectedPlayerId} cameraId={cameraId} onCameraChange={setCameraId} onSelect={onSelectPlayer} quickMarkButton={quickMarkButton} controlledAngle={liveAngle} onAngleChange={setLiveAngle} onFirstPicture={firstPicture} onPresented={onPresented} label="Live passage" />
      {comparison && <div className="min-w-0">
        <FilmPitch fitWorkspace possession={comparison.film} seconds={pinnedTime ?? elapsed}
          clock={reducedMotion || pinnedTime !== undefined ? undefined : clock}
          selectedId={selectedPlayerId} cameraId={cameraId} onCameraChange={setCameraId}
          initialAngle={earlierAngle} onAngleChange={setEarlierAngle} label={comparison.label} />
        {comparison.markedSeconds.length > 0 && <label className="flex min-h-11 flex-wrap items-center gap-2 text-sm">
          Earlier picture
          <select className={buttonClass} value={pinnedTime ?? ""} onChange={event => {
            const value = event.target.value;
            setPinned(value === "" || !selectedPlayerId ? undefined
              : { clipId: comparison.film.clip.id, playerId: selectedPlayerId, seconds: Number(value) });
          }}>
            <option value="">Play both together</option>
            {comparison.markedSeconds.map(time => <option key={time} value={time}>Hold my mark at {time}s</option>)}
          </select>
        </label>}
      </div>}
    </div>
    <div role="group" aria-label="Passage playback" className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" ref={quickMarkButton} aria-label="Mark this frame" aria-keyshortcuts="M" title="Mark this frame (M or controller X)" data-tutorial-id="observation-flag-moment" className="min-h-11 rounded bg-[var(--primary)] px-3 text-sm font-semibold text-[var(--primary-foreground)] disabled:opacity-50" disabled={!selected || Boolean(hasMark)} onClick={keepFrame}>
        {hasMark ? `Saved · ${markTime(hasMark)}s` : "Mark this frame"}
      </button>
      <button type="button" ref={playButton} className={buttonClass} onClick={playPause} aria-label={playing ? "Pause passage" : elapsed >= length * 2 ? "Replay passage" : "Play passage"}>{playing ? "Pause" : elapsed >= length * 2 ? "Replay" : "Play"}</button>
      {session.fieldwork && playing && <button type="button" className={buttonClass} aria-expanded={watchTools}
        onClick={() => setWatchTools(!watchTools)}>Watch tools</button>}
      {(!session.fieldwork || !playing || watchTools) && <>
        {film.clip.v !== 1 && <button type="button" className={buttonClass} aria-pressed={rate === .5} aria-label="Half speed" onClick={changeSpeed}>½×</button>}
      <button type="button" className={buttonClass} disabled={elapsed <= 0} onClick={() => step(Math.ceil(elapsed / 2) - 1)} aria-label="Previous passage landmark" title="Previous two-second passage landmark">← 2s</button>
      <button type="button" className={buttonClass} disabled={index === length} onClick={() => step(index + 1)} aria-label="Next passage landmark" title="Next two-second passage landmark">2s →</button>
      <label className="flex min-h-11 min-w-24 flex-1 items-center gap-2">
        <input type="range" aria-label="Passage frame" aria-valuetext={`${displayedSeconds} of ${length * 2} seconds`} className="min-w-12 flex-1 accent-[var(--primary)]"
          min={0} max={length} step={film.clip.v !== 1 ? .025 : 1} value={displayedSeconds / 2} onChange={e => step(Number(e.target.value))} />
        <span className="w-16 text-right text-xs tabular-nums">{displayedSeconds} / {length * 2}s</span>
      </label>
      </>}
      {session.fieldwork && playing && !watchTools && <span aria-hidden="true" className="text-xs tabular-nums text-[var(--muted-foreground)]">{elapsed.toFixed(1)} / {length * 2}s</span>}
    </div>
    <p className="mt-1 text-sm text-[var(--muted-foreground)] empty:hidden" role="status">{announcement}</p>
    {passageMarks.length > 0 && <section className="mt-1 flex flex-wrap items-baseline gap-x-4 border-t border-[var(--border)]" aria-labelledby="observation-evidence-heading" data-tutorial-id="observation-evidence-feed">
      <h3 id="observation-evidence-heading" className="font-editorial text-lg">Your bookmarks</h3>
      <ul className="flex flex-wrap gap-x-3">
        {passageMarks.map(mark => {
          const actor = film.clip.actors.find(shirt => shirt.id === mark.playerId);
          return <li key={mark.id}>
            <button type="button" className="min-h-11 text-left text-sm underline" onClick={() => revisit(mark)}
              aria-label={`Return to ${actor?.name ?? "shirt"} at ${markTime(mark)} seconds`}>
              {markTime(mark)}s · {actor?.name ?? "Unidentified shirt"}
            </button>
            {!isUnannotatedBookmark(mark) && <p className="text-sm text-[var(--muted-foreground)]">{FRAME_READ_LABELS[mark.interpretation]} · {mark.confidence} confidence</p>}
            {mark.note && <p className="max-w-prose text-sm">Private note · {mark.note}</p>}
          </li>;
        })}
      </ul>
    </section>}
    {!playing && film.clip.v !== 1 && <details className="text-sm">
      <summary className="w-fit cursor-pointer py-2">Inspect frames</summary>
      <div className="flex items-center gap-2">
        <button type="button" className={buttonClass} disabled={elapsed <= 0} onClick={() => step(adjacentFilmFrame(elapsed, -1) / 2)}>Previous frame</button>
        <button type="button" className={buttonClass} disabled={elapsed >= length * 2} onClick={() => step(adjacentFilmFrame(elapsed, 1) / 2)}>Next frame</button>
      </div>
    </details>}
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <button type="button" ref={openButton} data-observation-interpret className={buttonClass} disabled={!selected} onClick={beginMark}>Interpret this frame</button>
      <button type="button" aria-expanded={transcript} className={buttonClass} onClick={() => { pauseAtPlayhead(); setTranscript(!transcript); }}>Frame transcript</button>
      <button type="button" aria-expanded={watchHelp} aria-controls="watch-reading-help" className="min-h-11 px-2 text-sm underline"
        onClick={() => { pauseAtPlayhead(); setWatchHelp(!watchHelp); }}>How to watch</button>
      {previous && <button type="button" aria-pressed={compare} className={buttonClass} onClick={() => setCompare(!compare)}>Compare earlier passage</button>}
    </div>
    <p id="watch-reading-help" hidden={!watchHelp} className="mt-2 max-w-prose text-sm text-[var(--muted-foreground)]">
      Pick a shirt and watch the player before the ball arrives. Where do they look? Which foot takes the touch? Who closes the space?
      Use the arrows or controller D-pad to browse shirts, then Enter or controller A to select. Follow play (F or controller Y) brings the ball back into view. In the watch, M or controller X marks the selected shirt. Pause to inspect individual frames. You can save what you see before deciding what it means.
    </p>
    {!selected && <p className="mt-1 text-sm text-[var(--muted-foreground)]">Select a shirt to mark a moment.</p>}
    {tools?.physicalContext && selected?.age && ages.length > 0 ? <p className="mt-2 text-sm text-[var(--muted-foreground)]">Known age context · {selected.name} is {selected.age}. Identified opposition: {Math.min(...ages) === Math.max(...ages) ? Math.min(...ages) : `${Math.min(...ages)}–${Math.max(...ages)}`}.</p> : null}
    {session.eyeTestFollowUp && <details className="mt-2 text-sm">
      <summary className="w-fit cursor-pointer py-2">Earlier watch and planned test</summary>
      <p>{session.eyeTestFollowUp.question}</p>
      <OriginalWatchRead plan={session.eyeTestFollowUp} />
    </details>}
    {editor}
    {transcript && <div className="mt-3 border-t border-[var(--border)] pt-2">
      <FrameAccount film={film} seconds={elapsed} angle={liveAngle} label="Live frame transcript" />
      {comparison && <FrameAccount film={comparison.film} seconds={pinnedTime ?? elapsed} angle={earlierAngle} label={comparison.label} />}
    </div>}
  </section>;
}

export const ObservationPitch = memo(function ObservationPitch(props: ObservationPitchProps) {
  return props.session.eyeTestVersion === 1
    ? <EyeTestPitch key={`${props.session.id}:${props.phase.index}`} {...props} />
    : <LegacyObservationPitch {...props} />;
});
