"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { archivedCameraTarget, findSavedFilm, markTime } from "@/engine/observation/frameComparison";
import { eyeTestFrameAt, isPlayableEyeTestClip, playEyeTestClip, type EyeTestClip, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import type { EyeTestMark, ScoutReport } from "@/engine/core/types";
import { useSettingsStore } from "@/stores/settingsStore";
import { adjacentFilmFrame, clockSeconds, type PlaybackClock } from "./touchline/filmCamera";

const FilmPitch = dynamic(() => import("./FilmPitch").then(module => module.FilmPitch), { ssr: false });
type FilmMark = Pick<EyeTestMark, "frameIndex" | "atSeconds" | "playerId" | "clipId" | "cameraAngle" | "cameraTargetId">;

/** A read-only study window. All coordinates and facts come from the recording at filing. */
function Replay({ clip, mark }: { clip: EyeTestClip; mark: FilmMark }) {
  const film = useMemo(() => playEyeTestClip(clip), [clip]);
  return <StudyFilmPlayer film={film} mark={mark} />;
}

export function StudyFilmPlayer({ film, mark }: { film: EyeTestPossession; mark?: FilmMark }) {
  const [cameraId, setCameraId] = useState(() => archivedCameraTarget(mark));
  const [angle, setAngle] = useState(mark?.cameraAngle ?? film.clip.viewpoint ?? "touchline");
  const [subjectId, setSubjectId] = useState<string | null>(mark?.playerId ?? null);
  const markAt = mark ? markTime(mark) : 0;
  const start = Math.max(0, markAt - 2);
  const duration = film.frames.at(-1)!.seconds;
  const end = mark ? Math.min(duration, markAt + 2) : duration;
  const [seconds, setSeconds] = useState(markAt);
  const [clock, setClock] = useState<PlaybackClock>();
  const [hasPlayed, setHasPlayed] = useState(false);
  const osMotion = useReducedMotion();
  const reducedMotion = useSettingsStore(state => state.reducedMotion) || osMotion;
  useEffect(() => {
    if (!clock) return;
    const update = () => {
      const now = clockSeconds(clock, performance.now());
      setSeconds(now);
      if (now >= clock.endSeconds || document.hidden || reducedMotion) setClock(undefined);
    };
    update();
    const timer = window.setInterval(update, 120);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [clock, reducedMotion]);
  function seek(to: number) {
    setClock(undefined);
    setHasPlayed(true);
    setSeconds(to);
  }
  const frame = eyeTestFrameAt(film, seconds);
  const label = mark ? "Archived passage" : film.clip.v !== 1 && film.clip.officialFixture ? "Recorded match passage" : "Practice film";
  return <div className="my-2 max-w-2xl space-y-2">
    <FilmPitch possession={film} seconds={seconds} clock={reducedMotion ? undefined : clock}
      selectedId={subjectId} cameraId={cameraId} onCameraChange={setCameraId} onSelect={setSubjectId} controlledAngle={angle} onAngleChange={setAngle} label={label} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {end > start && (reducedMotion
        ? <button type="button" className="min-h-11 underline" onClick={() => seek(seconds >= end ? start : Math.min(end, seconds + (film.clip.v === 1 ? 2 : 0.5)))}>Next still</button>
        : <button type="button" className="min-h-11 underline" onClick={() => {
          if (clock) { seek(clockSeconds(clock, performance.now())); return; }
          const from = !hasPlayed || seconds >= end ? start : seconds;
          setHasPlayed(true); setSeconds(from);
          setClock({ startedAt: performance.now(), startSeconds: from, endSeconds: end });
        }}>{clock ? "Pause excerpt" : "Play excerpt"}</button>)}
      {!clock && film.clip.v !== 1 && <details>
        <summary className="cursor-pointer py-2">Inspect frames</summary>
        <button type="button" className="min-h-11 px-2 underline" disabled={seconds <= start} onClick={() => seek(adjacentFilmFrame(seconds, -1, start, end))}>Previous frame</button>
        <button type="button" className="min-h-11 px-2 underline" disabled={seconds >= end} onClick={() => seek(adjacentFilmFrame(seconds, 1, start, end))}>Next frame</button>
      </details>}
      {mark && <button type="button" className="min-h-11 underline" onClick={() => {
        seek(markAt); setSubjectId(mark.playerId); setCameraId(archivedCameraTarget(mark));
        setAngle(mark.cameraAngle ?? film.clip.viewpoint ?? "touchline");
      }}>Return to my mark</button>}
      <label className="flex min-h-11 items-center gap-2">Film time
        <input type="range" min={start} max={end} step={film.clip.v === 1 ? 2 : 0.05} value={seconds} aria-valuetext={`${frame.seconds} seconds`}
          onChange={event => seek(Number(event.target.value))} />
      </label>
    </div>
    {mark ? <p className="text-sm">{frame.facts[mark.playerId]?.description}</p>
      : <details><summary className="cursor-pointer py-2">Read this frame</summary>
        <ul>{Object.values(frame.facts).map(fact => <li key={fact.id}>{fact.description}</li>)}</ul>
      </details>}
  </div>;
}

export function ArchivedFilmReplay({ clip, mark }: { clip?: EyeTestClip; mark: FilmMark }) {
  const [open, setOpen] = useState(false);
  const playable = useMemo(() => isPlayableEyeTestClip(clip), [clip]);
  const time = markTime(mark);
  if (!clip || !playable || clip.id !== mark.clipId || !Number.isFinite(time) || time < 0 || time > 8
    || !clip.actors.some(actor => actor.id === mark.playerId)) return null;
  return <details data-film-replay onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="w-fit cursor-pointer py-2 text-sm underline">Replay marked passage</summary>
    {open && <Replay key={clip.id + "/" + mark.playerId + "/" + markTime(mark)} clip={clip} mark={mark} />}
  </details>;
}

/** Revisit the prediction as it stood at filing alongside its subsequent career outcome. */
export function OriginalReportFilm({ report, playerId }: { report?: ScoutReport; playerId: string }) {
  if (!report || report.playerId !== playerId) return null;
  const assessment = report.evidenceAssessment;
  const ownMarks = assessment?.witnessedMarks?.filter(mark => !mark.contextual && mark.playerId === playerId) ?? [];
  const mark = ownMarks.find(mark => findSavedFilm(assessment?.filedFilm, mark.clipId)) ?? ownMarks[0];
  const clip = mark && findSavedFilm(assessment?.filedFilm, mark.clipId);
  return mark ? <div className="my-2 border-l-2 border-[var(--border)] pl-3 text-sm">
    <p className="font-semibold">From your original report · S{report.submittedSeason} W{report.submittedWeek}</p>
    <p>{mark.description}</p>
    {clip && <ArchivedFilmReplay mark={mark} clip={clip} />}
  </div> : null;
}
