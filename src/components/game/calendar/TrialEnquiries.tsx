"use client";

import { useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { trialEnquiryContext, trialEnquiryOptions } from "@/engine/finance/trialEnquiries";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { resolvePlayerEntity } from "@/lib/playerResolution";

export function TrialEnquiries({playerId, vacancyId}: {playerId: string; vacancyId?: string}) {
  const [expanded, setExpanded] = useState(false);
  const state = useGameStore(s => s.gameState);
  const asking = useGameStore(s => !!s.weekSimulation);
  const ask = useGameStore(s => s.askTrialEnquiry);
  if (!state) return null;
  const player = resolvePlayerEntity(state, playerId)?.player;
  const subjectId = player?.id ?? playerId;
  const context = trialEnquiryContext(state, subjectId, vacancyId);
  const replies = Object.values(state.trialEnquiries ?? {}).filter(r => r.playerId === subjectId && (!vacancyId || r.vacancyId === vacancyId))
    .sort((a,b) => gameDateOrdinal(b) - gameDateOrdinal(a));
  if (!context && !replies.length) return null;
  const name = player ? player.firstName + " " + player.lastName : "this player";
  const options = context && expanded ? trialEnquiryOptions(state, context.vacancyId, subjectId) : [];
  const used = options.find(o => o.restriction?.startsWith("This week’s call"));
  return <details className="mt-2 border-y border-[var(--border)] py-1 text-sm" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 font-medium text-[var(--accent)]">{context ? "Make a discreet enquiry about " : "Earlier trial enquiries about "}{name}</summary>
    {context && <div role="group" aria-label={"Contacts for " + name + " at " + context.club.name} className="space-y-2 pb-3">
      <p>{context.club.name} trial</p>
      <p className="text-xs text-zinc-400">You have time for one discreet call each week. A local introduction costs the quoted amount even if the contact cannot answer.</p>
      {options.map(o => <div key={o.topic}>
        <button type="button" disabled={asking || !!o.restriction} className="min-h-11 rounded border border-[var(--border)] px-3 text-left disabled:opacity-50"
          onClick={() => void ask(context.vacancyId, subjectId, o.topic)}>{o.label} · {o.cost ? "£" + o.cost + " introduction" : "free"}</button>
        <p className="mt-1 text-xs text-zinc-400">{o.source}{o.restriction && !used ? " · " + o.restriction : ""}</p>
      </div>)}
      {used && <p className="text-xs text-zinc-400">{used.restriction}</p>}
    </div>}
    <div role="region" aria-label="Enquiry replies" aria-live="polite" className="space-y-2">
      {replies.map(r => <div key={r.id} className="border-t border-[var(--border)] py-2">
        <p className="font-medium">{r.source} · S{r.season} W{r.week}</p>
        <p>{r.detail}</p>
        <p className="text-xs text-zinc-400">{state.clubs[r.clubId]?.name ?? "Trial vacancy"} · {r.cost ? "£" + r.cost + " paid" : "No charge"}</p>
      </div>)}
    </div>
  </details>;
}
