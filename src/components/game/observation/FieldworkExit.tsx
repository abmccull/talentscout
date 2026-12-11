"use client";

import { useId, useMemo, useState } from "react";
import type { Activity } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";
import { getReturnMatchOpponents, getReturnWatchAlternative, RETURN_MATCHES } from "@/engine/observation/eyeTestFollowUp";
import { returnDayAlternative } from "@/engine/observation/returnWatchDecision";
import { practiceConditions, questionPracticeFormat } from "@/engine/observation/watchQuestionDefinitions";
import { isUnannotatedBookmark } from "@/engine/observation/frameComparison";
import { describeFieldVisitResult } from "@/engine/observation/eyeTestRetest";
import { canScheduleFieldworkPlan, fieldworkDays, FIELDWORK_DAYS } from "@/engine/observation/fieldworkPlanning";
import { fieldworkNamedPlayers } from "@/engine/observation/eyeTestPossessions";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

export function FieldworkExit({ session, subjectId }: { session: ObservationSession; subjectId: string | null }) {
  const state = useGameStore(s => s.gameState);
  const inWeek = useGameStore(s => Boolean(s.weekSimulation));
  const [chosenFormat, setFormat] = useState<{subjectId:string; match:keyof typeof RETURN_MATCHES}>();
  const [preferredDay, setDay] = useState<number>();
  const fixtureId = useId();
  const conditionsId = useId();
  const available = useGameStore.getState().getAvailableCalendarActivities();
  const planned = session.eyeTestFollowUp;
  const targetId = planned?.playerId ?? subjectId;
  const subject = targetId && (planned || fieldworkNamedPlayers(session).includes(targetId))
    ? session.players.find(player => player.playerId === targetId) : undefined;
  const mark = session.eyeTestMarks?.findLast(item => item.playerId === subject?.playerId && !item.contextual && !isUnannotatedBookmark(item));
  const basisMarkId = mark?.id ?? planned?.markId;
  const commissioned = subject ? state?.followUpQuestions?.[subject.playerId]?.question : undefined;
  const pressure = mark?.interpretation === "pressureResponse" || mark?.hypothesis?.question === "receivingSpace" || mark?.hypothesis?.question === "pressExit";
  const suggested = planned?.match ?? (commissioned ? questionPracticeFormat(commissioned)
    : pressure || session.scoutingQuestionId === "pressure" ? "smallSided" : "fullPitch");
  const match = subject && chosenFormat?.subjectId === subject.playerId ? chosenFormat.match : suggested;
  const watchQuestion = mark?.nextTest.trim() || planned?.question;
  const markedClip = mark && session.recordedFilm?.[mark.phaseIndex];
  const earlierOpponent = session.eyeTestFollowUp?.opponent?.clubId;
  const opponent = useMemo(() => state && subject ? getReturnMatchOpponents(state, subject.playerId, basisMarkId,
    { clip: markedClip, previousOpponent: earlierOpponent })[match] : undefined,
    [state, subject, basisMarkId, markedClip, earlierOpponent, match]);
  if (!state || !session.fieldwork?.completedPassages?.length) return null;
  const visit: Activity | undefined = subject && {
    type: "followUpSession", slots: 1, targetId: subject.playerId, description: `Watch ${subject.name} again`,
    scoutingQuestionId: session.scoutingQuestionId,
    ...(mark ? { eyeTestFollowUp: { match, condition: mark.interpretation === "pressureResponse" ? "underPressure"
      : mark.interpretation === "offBallMovement" ? "withoutBall" : mark.interpretation === "physicalRepeatability" ? "repeatEffort" : "open",
      markId: mark.id } } : planned ? { eyeTestFollowUp: { match, condition: planned.condition,
        viewpoint: planned.viewpoint, markId: planned.markId } } : { fieldVisitReturn: { match, sourceSessionId: session.id } }),
  };
  const other = getReturnWatchAlternative(available, subject?.playerId ?? "");
  const study = available.find(activity => activity.type === "study" && activity.slots === 1);
  const first = visit ?? other ?? study;
  const days = !inWeek && first ? fieldworkDays(state, first, {
    season: session.startedAtSeason, week: session.startedAtWeek, watchedDayIndex: session.watchedDayIndex,
  }) : [];
  const day = preferredDay !== undefined && days.includes(preferredDay) ? preferredDay : days[0];
  const comparison = day !== undefined && subject ? returnDayAlternative(state,available,subject.playerId,day) : other;
  const choices = [visit, comparison, study]
    .filter((item): item is Activity => Boolean(item));
  function finish(activity?: Activity) {
    const store = useGameStore.getState();
    if (!store.finishFieldwork(subject?.playerId ?? null)) return;
    if (!activity) return;
    const canKeep = activity.slots === 1 && ["followUpSession","watchVideo","study"].includes(activity.type);
    if (canKeep) store.keepFieldworkPlan(session.id, activity);
    if (day !== undefined && !inWeek) store.scheduleActivity(canKeep ? { ...activity, fieldworkPlanId: session.id } : activity, day);
    if (!inWeek) store.setScreen("calendar");
  }
  return <section aria-label="Next working day" className="border-t border-[var(--border)] px-3 py-3 sm:px-5">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="font-editorial text-xl">Next working day</h2>
      {days.length > 0 && <label className="flex items-center gap-2 text-sm">Available day
        <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2" value={day} onChange={event => setDay(Number(event.target.value))}>
          {days.map(index => <option key={index} value={index}>{FIELDWORK_DAYS[index]}</option>)}
        </select></label>}
    </div>
    <p className="my-1 text-sm">{describeFieldVisitResult(session)}</p>
    {visit && <div className="my-2 space-y-1 text-sm">
      {watchQuestion && <p>{watchQuestion}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={fixtureId}>Return fixture</label>
        <select
          id={fixtureId}
          aria-describedby={conditionsId}
          className="min-h-11 min-w-0 max-w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
          value={match}
          onChange={event => subject && setFormat({subjectId:subject.playerId,match:event.target.value as typeof match})}
        >
          {Object.entries(RETURN_MATCHES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
        {opponent && <span className="min-w-0 break-words">{opponent.name}</span>}
      </div>
      <p id={conditionsId} className="text-[var(--muted-foreground)]">{practiceConditions(match)}</p>
    </div>}
    <p className="my-1 text-sm text-[var(--muted-foreground)]">{day === undefined
      ? "Keep an option for the planner. No day is booked until you choose an available slot."
      : `Book one day on ${FIELDWORK_DAYS[day]}, or finish with the day free.`}</p>
    <div className="flex flex-wrap gap-2">{choices.map(choice =>
      <Button key={choice.type + choice.targetId} variant="outline" disabled={!canScheduleFieldworkPlan(state, choice, available)}
        onClick={() => finish(choice)}>{choice.description} · {choice.slots} {choice.slots === 1 ? "day" : "days"}</Button>)}
      <Button variant="outline" onClick={() => finish()}>Finish this visit</Button>
    </div>
  </section>;
}
