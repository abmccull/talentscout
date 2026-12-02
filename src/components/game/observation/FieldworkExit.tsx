"use client";

import { useMemo, useState } from "react";
import type { Activity } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";
import { getReturnMatchOpponents, getReturnWatchAlternative, RETURN_MATCHES } from "@/engine/observation/eyeTestFollowUp";
import { isUnannotatedBookmark } from "@/engine/observation/frameComparison";
import { canScheduleFieldworkPlan, fieldworkDays, fieldworkNamedPlayers, FIELDWORK_DAYS } from "@/engine/observation/fieldworkPlanning";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

export function FieldworkExit({ session, subjectId }: { session: ObservationSession; subjectId: string | null }) {
  const state = useGameStore(s => s.gameState);
  const inWeek = useGameStore(s => Boolean(s.weekSimulation));
  const [match, setMatch] = useState<keyof typeof RETURN_MATCHES>("fullPitch");
  const [preferredDay, setDay] = useState<number>();
  const available = useGameStore.getState().getAvailableCalendarActivities();
  const subject = subjectId && fieldworkNamedPlayers(session).includes(subjectId)
    ? session.players.find(player => player.playerId === subjectId) : undefined;
  const mark = session.eyeTestMarks?.findLast(item => item.playerId === subject?.playerId && !item.contextual && !isUnannotatedBookmark(item));
  const markedClip = mark && session.recordedFilm?.[mark.phaseIndex];
  const earlierOpponent = session.eyeTestFollowUp?.opponent?.clubId;
  const opponent = useMemo(() => state && subject ? getReturnMatchOpponents(state, subject.playerId, mark?.id,
    markedClip ? { clip: markedClip, previousOpponent: earlierOpponent } : undefined)[match] : undefined,
    [state, subject, mark?.id, markedClip, earlierOpponent, match]);
  if (!state || !session.fieldwork?.completedPassages?.length) return null;
  const visit: Activity | undefined = subject && {
    type: "followUpSession", slots: 1, targetId: subject.playerId, description: `Watch ${subject.name} again`,
    scoutingQuestionId: session.scoutingQuestionId,
    ...(mark ? { eyeTestFollowUp: { match, condition: "open", markId: mark.id } } : { fieldVisitReturn: { match, sourceSessionId: session.id } }),
  };
  const other = getReturnWatchAlternative(available, subject?.playerId ?? "");
  const study = available.find(activity => activity.type === "study" && activity.slots === 1);
  const choices = [visit, other, study].filter((item): item is Activity => Boolean(item));
  const days = !inWeek && choices[0] ? fieldworkDays(state, choices[0], {
    season: session.startedAtSeason, week: session.startedAtWeek, watchedDayIndex: session.watchedDayIndex,
  }) : [];
  const day = preferredDay !== undefined && days.includes(preferredDay) ? preferredDay : days[0];
  function finish(activity?: Activity) {
    const store = useGameStore.getState();
    if (!store.finishFieldwork(subject?.playerId ?? null)) return;
    if (!activity) return;
    store.keepFieldworkPlan(session.id, activity);
    if (day !== undefined && !inWeek) store.scheduleActivity({ ...activity, fieldworkPlanId: session.id }, day);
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
    {visit && <label className="flex flex-wrap items-center gap-2 text-sm">Return fixture
      <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2" value={match} onChange={event => setMatch(event.target.value as typeof match)}>
        {Object.entries(RETURN_MATCHES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select>{opponent?.name}</label>}
    <p className="my-1 text-sm text-[var(--muted-foreground)]">{day === undefined
      ? "Keep an option for the planner. No day is booked until you choose an available slot."
      : `Book one day on ${FIELDWORK_DAYS[day]}, or finish with the day free.`}</p>
    <div className="flex flex-wrap gap-2">{choices.map(choice =>
      <Button key={choice.type + choice.targetId} variant="outline" disabled={!canScheduleFieldworkPlan(state, choice, available)}
        onClick={() => finish(choice)}>{choice.description} · 1 day</Button>)}
      <Button variant="outline" onClick={() => finish()}>Finish this visit</Button>
    </div>
  </section>;
}
