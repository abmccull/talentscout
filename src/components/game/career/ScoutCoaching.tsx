"use client";

import { useMemo, useState } from "react";
import type { GameState, ScoutSkill } from "@/engine/core/types";
import { getCheckedSources, getCoachingPatterns, getPreReceptionSheet, getReviewedCalls, recommendedPracticeSkill, type ReceptionFilter } from "@/engine/scout/careerCoaching";
import { getPracticeProspects } from "@/engine/scout/developmentPractice";
import { nextPracticeExercise } from "@/engine/scout/practiceExercises";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { DAY_LABELS } from "../calendar/activityPlanning";
import { SKILL_LABELS } from "./careerScreenModel";

import { FilmPitch } from "../observation/FilmPitch";
import type { EyeTestPossession } from "@/engine/observation/eyeTestPossessions";

function StudyFilm({ preview }: { preview: EyeTestPossession }) {
  const [frame, setFrame] = useState(0);
  const seconds = preview.frames[frame]?.seconds ?? 0;
  return <div className="max-w-xl space-y-2">
    <FilmPitch possession={preview} seconds={seconds} selectedId={null} label="Practice before the pass" />
    {preview.frames.length > 1 && <label className="flex items-center gap-3">Replay the approach
      <input type="range" min={0} max={preview.frames.length - 1} value={frame}
        aria-valuetext={`${seconds} seconds`} onChange={event => setFrame(Number(event.target.value))} />
    </label>}
    <details><summary className="cursor-pointer py-1">Read this frame</summary>
      <ul>{Object.values(preview.frames[frame].facts).map(f => <li key={f.id}>{f.description}</li>)}</ul>
    </details>
  </div>;
}

export function ScoutCoaching({ gameState, dayIndex, onFeedback }: {
  gameState: GameState; dayIndex?: number; onFeedback: (feedback: string) => void;
}) {
  const schedulePractice = useGameStore(s => s.scheduleScoutPractice);
  const openReport = useGameStore(s => s.openFiledReport);
  const [showTools, setShowTools] = useState(false);
  const [receptionFilter, setReceptionFilter] = useState<ReceptionFilter>("all");
  const [answer, setAnswer] = useState<{ id: string; index: number }>();
  const calls = useMemo(() => getReviewedCalls(gameState), [gameState]);
  const patterns = useMemo(() => getCoachingPatterns(calls), [calls]);
  const suggested = useMemo(() => {
    if (gameState.schedule.activities.some(activity => activity?.scoutPractice)) return;
    const skill = recommendedPracticeSkill(gameState, calls);
    const first = getPracticeProspects(gameState, skill)[0];
    if (first) return { skill, prospect: first };
    if (skill !== "playerJudgment") {
      const fallback = getPracticeProspects(gameState, "playerJudgment")[0];
      if (fallback) return { skill: "playerJudgment" as ScoutSkill, prospect: fallback };
    }
    return undefined;
  }, [gameState, calls]);
  const exercise = useMemo(() => suggested && nextPracticeExercise(gameState, suggested.skill), [gameState, suggested]);
  const study = (withExercise: boolean) => {
    if (!suggested || dayIndex === undefined || (withExercise && (!answer || answer.id !== exercise?.id))) return;
    const booked = schedulePractice(suggested.prospect.id, dayIndex,
      withExercise && answer ? { exerciseId: answer.id, answer: answer.index } : undefined, suggested.skill);
    onFeedback(booked ? `Booked ${SKILL_LABELS[suggested.skill]} with ${suggested.prospect.name} for ${DAY_LABELS[dayIndex]}. Your lesson arrives after the week.`
      : "This day or source is already in use. Check the planner.");
    setAnswer(undefined);
  };
  const film = useMemo(() => showTools ? getPreReceptionSheet(gameState, receptionFilter) : [], [gameState, showTools, receptionFilter]);
  const sources = useMemo(() => showTools ? getCheckedSources(gameState) : [], [gameState, showTools]);
  const skills = gameState.scout.skills;
  return <section aria-label="Scout coaching" className="space-y-3 border-b border-white/10 pb-4">
    {suggested && dayIndex !== undefined && <>
      <h3 className="text-sm font-semibold">Suggested practice</h3>
      <p className="text-sm text-zinc-200">Study {suggested.prospect.name} on {DAY_LABELS[dayIndex]} to practise {SKILL_LABELS[suggested.skill].toLowerCase()}. One study day, no fee.</p>
      <Button type="button" onClick={() => study(false)}>Book suggested study</Button>
      {exercise && <details className="text-sm">
        <summary className="cursor-pointer py-2 text-[var(--primary)]">Try an unfamiliar example during that study</summary>
        {exercise.preview && <StudyFilm key={exercise.id} preview={exercise.preview} />}
        <p className="my-2 leading-relaxed">{exercise.prompt}</p>
        <fieldset className="space-y-1"><legend className="font-medium">{exercise.question}</legend>
          {exercise.options.map((option,index) => <label key={option} className="flex min-h-10 cursor-pointer items-center gap-2">
            <input type="radio" name="scout-practice-answer" checked={answer?.id === exercise.id && answer.index === index}
              onChange={() => setAnswer({ id: exercise.id, index })}/>{option}
          </label>)}
        </fieldset>
        <Button variant="outline" type="button" disabled={answer?.id !== exercise.id} onClick={() => study(true)}>Book study with my prediction</Button>
      </details>}
    </>}
    <details className="text-sm"><summary className="cursor-pointer py-2 font-medium">Your forecasting record</summary>
      <p className="my-2 text-[var(--muted-foreground)]">Dated calls about senior football. Patterns appear after three different players with the same forecast and position group have had a fair review.</p>
      {patterns.map(p => <p className="my-2" key={p.group}><strong>{p.assessment}</strong> · {p.group}. {p.supported} of {p.peers.length} calls backed by later play.</p>)}
      {!calls.length && <p>No reviewed forecasts yet. You can make a prediction in a report before placing a player.</p>}
      {calls.length > 0 && <ul className="max-h-64 space-y-2 overflow-auto">{calls.map(c => <li key={c.reportId}>
        <button type="button" onClick={() => openReport(c.reportId)} className="min-h-9 text-left text-[var(--primary)] underline">{resolvePlayerDisplayName(gameState, c.playerId)} · Season {c.season}, week {c.week}</button>
        <p>{c.group}. {c.explanation} Reviewed in season {c.reviewedSeason}, week {c.reviewedWeek} · {c.verdict === "open" ? "still open" : c.verdict}.</p>
      </li>)}</ul>}
    </details>
    <details className="space-y-3 text-sm" onToggle={event => setShowTools(event.currentTarget.open)}>
      <summary className="cursor-pointer py-2 font-medium">Tools from your training</summary>
      {showTools && <>
        <h4 className="font-medium">Before the ball arrived</h4>
        {skills.tacticalUnderstanding >= 15 && <label className="flex flex-wrap items-center gap-2">Compare passes received
          <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
            value={receptionFilter} onChange={e => setReceptionFilter(e.target.value as ReceptionFilter)}>
            <option value="all">In any situation</option><option value="marked">With a defender close</option><option value="space">In space</option>
          </select>
        </label>}
        {skills.tacticalUnderstanding < 15 ? <p>Reach Tactical Understanding 15 to line up the last step before a pass for three different players you marked.</p>
          : film.length ? <ul className="grid gap-3 sm:grid-cols-3">{film.map(row => <li key={row.playerId}><strong>{row.name}</strong><p>{row.date}</p><p>{row.frame}</p><p>{row.received}</p></li>)}</ul>
            : <p>No marked receivers match this situation yet. Keep a passage where someone you mark receives the ball.</p>}
        <h4 className="font-medium">How club promises held up</h4>
        {skills.potentialAssessment < 12 ? <p>Reach Potential Assessment 12 to compare clubs’ promised pathways with recorded opportunities across your placements.</p>
          : calls.some(c => c.pathway) ? <ul className="space-y-2">{calls.filter(c => c.pathway).slice(0, 6).map(c => <li key={c.reportId}><strong>{c.club}</strong> · {resolvePlayerDisplayName(gameState,c.playerId)}. {c.pathway}</li>)}</ul>
            : <p>A review of a signed offer with a forecast will supply the first comparison.</p>}
        <h4 className="font-medium">Check a second opinion</h4>
        {skills.psychologicalRead < 12 ? <p>Reach Psychological Read 12 to lay an employee’s account beside your independent check.</p>
          : sources.length ? <ul className="space-y-2">{sources.slice(-6).map(s => <li key={s.id}><strong>{resolvePlayerDisplayName(gameState,s.name)}</strong> · {s.date}<p>{s.author}: {s.reported}</p><p>Your check: {s.checked}</p></li>)}</ul>
            : <p>Verify an employee’s named second watch to compare both accounts here.</p>}
      </>}
    </details>
  </section>;
}
