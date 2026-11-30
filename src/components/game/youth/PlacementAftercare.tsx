"use client";

import type { AlumniRecord, GameState } from "@/engine/core/types";
import { canScheduleActivity } from "@/engine/core/calendar";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { clubPathwayHistory, openPlacementAftercare } from "@/engine/youth/placementAftercare";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { DelegatePlacementCheck } from "@/components/game/agency/DelegatePlacementCheck";

export function PlacementAftercare({ state }: { state: GameState }) {
  const respond = useGameStore(s => s.respondToPlacementCheck);
  const visit = openPlacementAftercare(state);
  if (!visit) return null;
  const personal = state.schedule.activities.some(a => a?.instanceId === `aftercare:${visit.id}`);
  const delegated = state.finances?.employees?.some(e => e.currentAssignment?.placementCheckId === visit.id);
  const freeDay = state.schedule.activities.findIndex(a => !a);
  const canVisit = freeDay >= 0 && !isWeekPlanningLocked(state)
    && canScheduleActivity(state.schedule, { type: "placementCheck", slots: 1, description: "" }, freeDay, state.scout);
  return <section aria-label="Placement follow-up" className="space-y-2 border-t border-[var(--border)] py-3">
    <h3 className="font-editorial text-xl">{resolvePlayerDisplayName(state, visit.playerId)} · Family check-in</h3>
    <p className="text-sm">{state.clubs[visit.clubId].name} · {visit.detail}</p>
    <p className="text-sm text-[var(--muted-foreground)]">Optional through season {visit.lastWeek.season}, week {visit.lastWeek.week}. You can keep your other plans.</p>
    {personal ? <p role="status" className="text-sm">Booked for this week. Your findings will go in the alumni record.</p> : <>
      {!delegated && <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!canVisit} onClick={() => respond(visit.id, "visit")}>Check the pathway · 1 day</Button>
        <Button variant="ghost" disabled={isWeekPlanningLocked(state)} onClick={() => respond(visit.id, "file")}>Leave it on file</Button>
      </div>}
      {!canVisit && !delegated && <p className="text-sm">{freeDay < 0
        ? "Your week is full. Free a day in Planner to check personally."
        : "Your scout cannot take another visit this week."}</p>}
      <DelegatePlacementCheck state={state} eventId={visit.id} />
    </>}
  </section>;
}

export function ClubPathwayHistory({ state, clubId }: { state: GameState; clubId: string }) {
  const rows = clubPathwayHistory(state, clubId);
  if (!rows.length) return null;
  return <details className="mt-2 text-sm"><summary className="cursor-pointer">Your past placements here</summary>
    <ul className="space-y-1 py-2">{rows.map(row => <li key={row.playerId}>
      <strong>{resolvePlayerDisplayName(state, row.playerId)}</strong> · {row.summary}
    </li>)}</ul>
  </details>;
}

export function AlumniAftercareHistory({ record }: { record: AlumniRecord }) {
  const care = record.aftercare;
  if (!care?.check && !care?.familyIntroduction) return null;
  const check = care.check;
  return <section aria-label="Placement relationship history" className="mb-4 space-y-1 text-sm">
    <h4 className="font-semibold">After signing</h4>
    {check && <p>Season {check.opened.season}, week {check.opened.week} · {check.detail}</p>}
    {check?.closed && <p>{check.outcome === "checked" ? (check.author === "You" ? "Your check" : `Checked by ${check.author}`) : "Kept on file"} · S{check.closed.season} W{check.closed.week}. {check.findings}</p>}
    {care.familyIntroduction && <p>The family introduced you to {care.familyIntroduction.name} in season {care.familyIntroduction.date.season}, week {care.familyIntroduction.date.week}.</p>}
  </section>;
}
