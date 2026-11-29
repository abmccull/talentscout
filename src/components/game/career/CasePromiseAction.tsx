"use client";
import { Button } from "@/components/ui/button";
import { canScheduleActivity } from "@/engine/core/calendar";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import type { GameState } from "@/engine/core/types";
import type { Obligation } from "@/engine/consequences/types";
import { buildCaseWorkActivity } from "@/engine/youth/caseWork";
import { useGameStore } from "@/stores/gameStore";

export function CasePromiseAction({ state, promise }: { state: GameState; promise: Obligation }) {
  const scheduleActivity = useGameStore(s => s.scheduleActivity);
  if (!promise.metadata?.familyId) return null;
  const actor = String(promise.metadata.actorName ?? "the stakeholder");
  if (promise.kind === "confidentiality") {
    return <p className="mt-2 text-sm text-[var(--muted-foreground)]">Keep the case private for {actor} through the deadline. Sharing it outside the agreed channel breaks the promise.</p>;
  }
  const task = buildCaseWorkActivity(promise);
  if (!task) return null;
  const booked = state.schedule.activities.some(a => a?.caseObligationId === promise.id);
  const day = state.schedule.activities.findIndex((_, i) => canScheduleActivity(state.schedule, task, i, state.scout));
  const locked = isWeekPlanningLocked(state);
  return <div className="mt-2">
    <p className="mb-2 text-sm text-[var(--muted-foreground)]">{task.description} · {task.slots} {task.slots === 1 ? "day" : "days"}</p>
    <Button size="sm" variant="outline" disabled={booked || day < 0 || locked}
      onClick={() => scheduleActivity(task, day)}>
      {booked ? "Scheduled this week" : locked ? "Week in progress" : day < 0 ? "Free a day in Planner" : "Schedule case work"}
    </Button>
  </div>;
}
