"use client";

import { useState } from "react";
import type { DataAnalyst } from "@/engine/core/types";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const FOCUS: Record<DataAnalyst["focus"], string> = {
  general: "General scouting",
  youth: "Youth development",
  undervalued: "Undervalued players",
  formPlayers: "Players in form",
};

export function DataAnalystStaffCard() {
  const specialization = useGameStore(store => store.gameState?.scout.primarySpecialization);
  const candidates = useGameStore(store => store.gameState?.pendingAnalystCandidates);
  const staff = useGameStore(store => store.gameState?.dataAnalysts);
  const leagues = useGameStore(store => store.gameState?.leagues);
  const balance = useGameStore(store => store.gameState?.finances?.balance ?? 0);
  const hire = useGameStore(store => store.hireDataAnalystAction);
  const dismiss = useGameStore(store => store.dismissDataAnalystAction);
  const [selectedLeague, setSelectedLeague] = useState("");

  if (specialization !== "data" || !leagues || !staff) return null;
  if (!candidates?.length && !staff.length) return null;
  const options = Object.values(leagues).sort((a, b) => a.name.localeCompare(b.name));
  const leagueId = leagues[selectedLeague] ? selectedLeague : options[0]?.id;

  return (
    <Card>
      <CardHeader><CardTitle className="text-sm">Analytics team</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        {staff.map(analyst => (
          <div key={analyst.id} className="space-y-1">
            <p className="font-semibold">{analyst.name}</p>
            <p>{analyst.assignedLeagueId && leagues[analyst.assignedLeagueId]?.name} · £{analyst.salary}/week</p>
            <Button size="sm" variant="outline" aria-label={`Dismiss ${analyst.name}`} onClick={() => dismiss(analyst.id)}>Dismiss</Button>
          </div>
        ))}
        {candidates?.map(candidate => (
          <div key={candidate.id} className="space-y-2">
            <p className="font-semibold">{candidate.name} · Available to hire</p>
            <p>{FOCUS[candidate.focus]} · Skill {candidate.skill}/20 · £{candidate.salary}/week</p>
            <label className="block">
              League to monitor
              <select
                className="mt-1 block w-full rounded border border-[var(--border)] bg-[var(--background)] p-2"
                value={leagueId ?? ""}
                onChange={event => setSelectedLeague(event.target.value)}
              >
                {options.map(league => <option key={league.id} value={league.id}>{league.name}</option>)}
              </select>
            </label>
            {balance < candidate.salary && <p>You need £{candidate.salary} available for their first week.</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!leagueId || balance < candidate.salary} onClick={() => leagueId && hire(candidate.id, leagueId)}>Hire analyst</Button>
              <Button size="sm" variant="outline" aria-label={`Decline ${candidate.name}`} onClick={() => dismiss(candidate.id)}>Decline</Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
