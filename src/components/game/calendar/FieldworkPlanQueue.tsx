"use client";

import { useGameStore } from "@/stores/gameStore";
import { canScheduleFieldworkPlan, fieldworkDays, FIELDWORK_DAYS } from "@/engine/observation/fieldworkPlanning";
import { Button } from "@/components/ui/button";

export function FieldworkPlanQueue() {
  const state = useGameStore(s => s.gameState);
  const inWeek = useGameStore(s => Boolean(s.weekSimulation));
  if (!state?.fieldworkPlans?.length) return null;
  const store = useGameStore.getState();
  const available = store.getAvailableCalendarActivities();
  return <section aria-label="From your field visits" className="space-y-2 border-y border-[var(--border)] py-3">
    <h2 className="font-editorial text-xl">From your field visits</h2>
    {state.fieldworkPlans.map(({ sessionId, activity }) => {
      const visit = state.reflectionJournal?.[sessionId];
      const day = visit && !inWeek && canScheduleFieldworkPlan(state, activity, available) ? fieldworkDays(state, activity, visit)[0] : undefined;
      return <div className="flex flex-wrap items-center gap-2" key={sessionId}>
        <span className="grow text-sm">{activity.description} · 1 day</span>
        <Button variant="outline" disabled={day === undefined} onClick={() => {
          if (day !== undefined) store.scheduleActivity({ ...activity, fieldworkPlanId: sessionId }, day);
        }}>{day === undefined ? "No available slot" : `Book ${FIELDWORK_DAYS[day]}`}</Button>
        <Button variant="ghost" onClick={() => store.dismissFieldworkPlan(sessionId)}>Leave the day open</Button>
      </div>;
    })}
  </section>;
}
