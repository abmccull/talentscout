"use client";

import { useState } from "react";
import type { GameState } from "@/engine/core/types";
import { availablePlacementStaff } from "@/engine/finance/placementCheckAssignment";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

export function DelegatePlacementCheck({ state, eventId }: { state: GameState; eventId: string }) {
  const delegate = useGameStore(s => s.delegatePlacementCheck);
  const [chosen, setChosen] = useState("");
  const assigned = state.finances?.employees.find(e => e.currentAssignment?.placementCheckId === eventId);
  if (assigned) return <p role="status" className="text-sm">{assigned.name} is checking the pathway this week. Your calendar stays free.</p>;
  const staff = availablePlacementStaff(state);
  if (!staff.length || state.schedule.activities.some(slot => slot?.instanceId === "aftercare:" + eventId)) return null;
  const employee = staff.find(e => e.id === chosen) ?? staff.find(e => !e.currentAssignment || e.currentAssignment.type === "idle") ?? staff[0];
  const pauses = employee.currentAssignment && employee.currentAssignment.type !== "idle";
  return <details className="text-sm">
    <summary className="w-fit cursor-pointer py-2">Send a member of staff</summary>
    <label className="block my-2">Staff member
      <select className="ml-2 min-h-11 bg-[var(--background)]" value={employee.id} onChange={e => setChosen(e.target.value)}>
        {staff.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>
    </label>
    <p className="mb-2">{pauses ? "Their regular coverage pauses for one week and then resumes." : "This uses their working week."} Your calendar stays free. Their usual salary applies.</p>
    <Button variant="outline" onClick={() => delegate(eventId, employee.id)}>Send {employee.name}</Button>
  </details>;
}
