"use client";

import type { GameState, ScoutReport } from "@/engine/core/types";
import type { ClubRoleDemand } from "@/engine/finance/clubRoleDemand";
import { roleConditionSources, disclosedRoleSources } from "@/engine/finance/vacancyRoleCondition";
import { useMemo } from "react";

export function RoleDemandLine({ demand }: { demand?: ClubRoleDemand }) {
  if (!demand) return null;
  return <p className="my-2 text-sm">S{demand.issued.season} W{demand.issued.week} · {demand.position}
    {demand.formation && " · " + demand.formation} · {demand.label ? "Requested role · " + demand.label : "The director is open to different roles."}</p>;
}

export function RoleRecommendationCondition({ state, playerId, demand, report, allowedIds, value, onChange }: {
  state: GameState; playerId: string; demand?: ClubRoleDemand; report?: ScoutReport; allowedIds?: string[]; value: string; onChange: (id: string) => void;
}) {
  const sources = useMemo(() => !demand ? [] : roleConditionSources(state, playerId, report ? disclosedRoleSources(report) : allowedIds,
    report && { season: report.submittedSeason, week: report.submittedWeek }), [state, playerId, demand, report, allowedIds]);
  if (!sources.length) return null;
  return <label className="my-2 grid max-w-lg gap-1 text-sm">Role you are prepared to back
    <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2" value={sources.some(row => row.id === value) ? value : ""} onChange={event => onChange(event.target.value)}>
      <option value="">Recommend without a role condition</option>
      {sources.map(row => <option key={row.id} value={row.id}>Only as {row.label.toLowerCase()} · S{row.season} W{row.week} · {row.witnessName && row.witnessName + " · "}{row.detail}</option>)}
    </select>
  </label>;
}
