"use client";

import { useMemo, useState } from "react";
import type { GameState, ScoutDevelopmentLesson, ScoutSkill } from "@/engine/core/types";
import {
  ACTIVITY_FATIGUE_COSTS,
  ACTIVITY_SLOT_COSTS,
  canScheduleActivity,
} from "@/engine/core/calendar";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import {
  DEVELOPMENT_FOCUSES,
  getScoutObservationTools,
  PHYSICAL_CONTEXT_LEVEL,
  TACTICAL_COMPARISON_LEVEL,
} from "@/engine/scout/development";
import { getPracticeProspects } from "@/engine/scout/developmentPractice";
import { resolvePlayerDisplayName, resolvePlayerEntity } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { DAY_LABELS } from "../calendar/activityPlanning";
import { SKILL_LABELS } from "./careerScreenModel";

import { ScoutCoaching } from "./ScoutCoaching";
import { ArchivedFilmReplay } from "../observation/ArchivedFilmReplay";

const selectClass = "min-h-11 w-full rounded-md border border-white/20 bg-[var(--background)] px-3 py-2 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]";
const studyActivity = { type: "study" as const, slots: ACTIVITY_SLOT_COSTS.study, description: "Case study" };

export function DevelopmentLessons({
  lessons,
  gameState,
  linkToRecord = false,
}: {
  lessons: ScoutDevelopmentLesson[];
  gameState: GameState;
  linkToRecord?: boolean;
}) {
  const openFiledReport = useGameStore((state) => state.openFiledReport);
  const openDashboardTarget = useGameStore((state) => state.openDashboardTarget);

  return (
    <ul className="divide-y divide-white/10">
      {lessons.map((lesson) => {
        const original = lesson.reportId ? gameState.reports[lesson.reportId] : undefined;
        const report = original?.scoutId === gameState.scout.id ? original : undefined;
        const player = resolvePlayerEntity(gameState, lesson.playerId);
        const name = player ? `${player.player.firstName} ${player.player.lastName}` : resolvePlayerDisplayName(gameState, lesson.playerId);
        const gains = Object.entries(lesson.skillXp)
          .filter(([, amount]) => amount > 0)
          .map(([skill, amount]) => `${SKILL_LABELS[skill as ScoutSkill]} +${amount} XP`);
        return (
          <li key={lesson.id} className="space-y-1 py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="font-medium text-white">{name}</span>
              <span className="text-xs text-[var(--muted-foreground)]">Season {lesson.season} · Week {lesson.week}</span>
            </div>
            <p className="leading-relaxed text-zinc-200">{lesson.description}</p>
            {lesson.practiceAccount && <details>
              <summary className="min-h-11 cursor-pointer py-3 underline">Read the practice case</summary>
              <p>{lesson.practiceAccount.prompt}</p><p>{lesson.practiceAccount.question}</p>
              <p>Your answer · {lesson.practiceAccount.answer}</p><p>{lesson.practiceAccount.feedback}</p>
            </details>}
            {lesson.practiceFilm?.clip && <ArchivedFilmReplay clip={lesson.practiceFilm.clip} mark={{
              clipId: lesson.practiceFilm.clip.id, playerId: lesson.practiceFilm.actorId,
              atSeconds: lesson.practiceFilm.seconds, frameIndex: Math.floor(lesson.practiceFilm.seconds / 2),
            }} />}
            {gains.length > 0 && <p className="text-xs text-emerald-200">{gains.join(" · ")}</p>}
            {linkToRecord && (report || player) && (
              <button
                type="button"
                aria-label={`${report ? "Open original report" : "Open dossier"} for ${name}`}
                className="min-h-8 text-xs text-[var(--primary)] underline underline-offset-4 focus-visible:outline"
                onClick={() => {
                  if (report) openFiledReport(report.id);
                  else if (player) openDashboardTarget({ screen: "playerProfile", playerId: player.playerId });
                }}
              >
                {report ? "Open original report" : "Open dossier"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ScoutDevelopmentPanel({ gameState }: { gameState: GameState }) {
  const setFocus = useGameStore((state) => state.setScoutDevelopmentFocus);
  const schedulePractice = useGameStore((state) => state.scheduleScoutPractice);
  const setScreen = useGameStore((state) => state.setScreen);
  const [playerChoice, setPlayerChoice] = useState("");
  const [dayChoice, setDayChoice] = useState("");
  const [feedback, setFeedback] = useState("");
  const { scout, schedule } = gameState;
  const focus = DEVELOPMENT_FOCUSES.find((entry) => entry.skill === scout.development?.focus);
  const prospects = useMemo(() => getPracticeProspects(gameState), [gameState]);
  const planningLocked = isWeekPlanningLocked(gameState);
  const availableDays = DAY_LABELS.flatMap((label, index) =>
    !planningLocked && canScheduleActivity(schedule, studyActivity, index, scout)
      ? [{ label, index }] : [],
  );
  const prospect = prospects.find((entry) => entry.id === playerChoice);
  const tools = getScoutObservationTools(scout);
  const dayIndex = availableDays.find((day) => String(day.index) === dayChoice)?.index
    ?? availableDays[0]?.index;
  const lessons = scout.development?.lessons ?? [];
  const bookings = schedule.activities.flatMap((activity, index) =>
    activity?.scoutPractice && activity.targetId
      ? [`${DAY_LABELS[index]} · ${SKILL_LABELS[activity.scoutPractice.skill]} with ${resolvePlayerDisplayName(gameState, activity.targetId)}`]
      : [],
  );
  const level = focus ? scout.skills[focus.skill] : 0;
  const xp = focus ? scout.skillXp?.[focus.skill] ?? 0 : 0;

  return (
    <Card role="region" aria-label="Scout development">
      <CardHeader className="pb-3">
        <CardTitle as="h2" className="font-editorial text-2xl">Practice and recent lessons</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <ScoutCoaching gameState={gameState} dayIndex={availableDays[0]?.index} onFeedback={setFeedback} />
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium text-white">
            <span>Training focus</span>
            <select
              value={focus?.skill ?? ""}
              className={selectClass}
              onChange={(event) => {
                const next = DEVELOPMENT_FOCUSES.find((entry) => entry.skill === event.target.value);
                if (!next) return;
                setFocus(next.skill);
                setFeedback("");
              }}
            >
              <option value="" disabled>Choose a skill</option>
              {DEVELOPMENT_FOCUSES.map((entry) => <option key={entry.skill} value={entry.skill}>{entry.label}</option>)}
            </select>
          </label>
          {focus && (
            <div className="self-end space-y-1.5 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span>Level {level} of 20</span>
                <span className="text-xs text-[var(--muted-foreground)]">
                  {level >= 20 ? "Mastered" : `${xp} / ${level * 10} XP toward level ${level + 1}`}
                </span>
              </div>
              {level < 20 && <Progress aria-label={`${focus.label} progress toward the next level`} value={xp} max={level * 10} />}
              <p className="text-xs text-[var(--muted-foreground)]">{focus.benefit}</p>
            </div>
          )}
        </div>

        {focus && level < 20 && (
          <form className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            if (!prospect || dayIndex === undefined) return;
            if (schedulePractice(prospect.id, dayIndex)) {
              setFeedback(`Booked ${focus.label} practice with ${prospect.name} for ${DAY_LABELS[dayIndex]}.`);
              setPlayerChoice("");
              setDayChoice("");
            } else {
              setFeedback("That session could not be booked. Check the case and the available days.");
            }
          }}>
            <p className="text-sm text-zinc-200">Review fresh evidence from a prospect on one study day. The lesson is recorded when the work is complete.</p>
            {prospects.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">Make another observation to bring a case into practice.</p>
            ) : availableDays.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">There is no available study day this week.</p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(6rem,1fr)_auto] sm:items-end">
                  <label className="space-y-1.5 text-sm">
                    <span>Prospect to study</span>
                    <select className={selectClass} value={prospect?.id ?? ""} onChange={(event) => { setPlayerChoice(event.target.value); setFeedback(""); }}>
                      <option value="">Choose a prospect</option>
                      {prospects.map((prospect) => <option key={prospect.id} value={prospect.id}>{prospect.name}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span>Study day</span>
                    <select className={selectClass} value={dayIndex} onChange={(event) => { setDayChoice(event.target.value); setFeedback(""); }}>
                      {availableDays.map((day) => <option key={day.index} value={day.index}>{day.label}</option>)}
                    </select>
                  </label>
                  <Button type="submit" className="h-11" disabled={!prospect}>Book practice</Button>
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">1 planner day · {ACTIVITY_FATIGUE_COSTS.study} base fatigue · No fee</p>
              </>
            )}
          </form>
        )}
        <div role="status" className={feedback ? "text-sm text-[var(--primary)]" : "sr-only"}>{feedback}</div>
        {bookings.length > 0 && (
          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-white/10 pt-3">
            <div>
              <h3 className="text-sm font-medium">Booked this week</h3>
              <ul className="mt-1 space-y-1 text-sm text-[var(--muted-foreground)]">
                {bookings.map((booking) => <li key={booking}>{booking}</li>)}
              </ul>
            </div>
            <Button size="sm" variant="outline" onClick={() => setScreen("calendar")}>View in Planner</Button>
          </div>
        )}

        <details className="border-t border-white/10 pt-3">
          <summary className="cursor-pointer text-sm font-medium">Observation tools</summary>
          <ul className="mt-3 space-y-2 text-sm text-zinc-300">
            <li><strong>Compare movement.</strong> Align two marked possessions to compare the same prospect’s movement. {tools.compareMovement ? "Available." : `Unlocks at Tactical Understanding ${TACTICAL_COMPARISON_LEVEL}.`}</li>
            <li><strong>Age context.</strong> Compare the ages in an encounter when those records are available. {tools.physicalContext ? "Available." : `Unlocks at Physical Assessment ${PHYSICAL_CONTEXT_LEVEL}.`}</li>
          </ul>
        </details>
        <div className="border-t border-white/10 pt-4">
          <h3 className="text-sm font-semibold">Recent lessons</h3>
          {lessons.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">Lessons from case study, firsthand watches and placement reviews will appear here.</p>
          ) : (
            <>
              <DevelopmentLessons lessons={lessons.slice(0, 3)} gameState={gameState} linkToRecord />
              {lessons.length > 3 && (
                <details>
                  <summary className="cursor-pointer text-sm text-[var(--primary)]">Earlier lessons ({lessons.length - 3})</summary>
                  <DevelopmentLessons lessons={lessons.slice(3)} gameState={gameState} linkToRecord />
                </details>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
