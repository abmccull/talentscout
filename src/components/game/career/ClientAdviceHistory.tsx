"use client";

import { useState } from "react";
import type { GameState } from "@/engine/core/types";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

const labels = {
  invite: "Invite to trial",
  watchAgain: "Watch again",
  pass: "Pass",
  insufficient: "Insufficient evidence",
};

export function ClientAdviceHistory({ state }: { state: GameState }) {
  const [limit, setLimit] = useState(6);
  const records = (state.finances?.clientFieldwork ?? []).filter(job => job.advice && job.closed).reverse();
  if (!records.length) return null;
  return <details className="mt-2 border-t border-[var(--border)] text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold">Advice sent ({records.length})</summary>
    <ul className="divide-y divide-[var(--border)]">{records.slice(0, limit).map(job => {
      const advice = job.advice!;
      const entity = resolvePlayerEntity(state, advice.playerId);
      const name = entity ? entity.player.firstName + " " + entity.player.lastName : "Prospect";
      const club = state.clubs[job.clubId]?.name ?? "Former client";
      return <li key={job.id} className="py-3">
        <p className="font-semibold">{club} · {name} · {labels[advice.decision]}</p>
        <p className="text-[var(--muted-foreground)]">S{advice.date.season} W{advice.date.week} · £{advice.feePaid.toLocaleString("en-GB")} received</p>
        <details>
          <summary className="min-h-11 cursor-pointer py-3">Read the decision</summary>
          <p>{job.question?.prompt}</p>
          <p className="my-1">{job.clientResponse}</p>
          {advice.citations.length > 0 && <ul className="list-disc pl-5">{advice.citations.map(source => {
            const player = job.comparisonPlayerId ? resolvePlayerEntity(state, source.playerId)?.player : undefined;
            return <li key={source.id}>{player && player.firstName + " " + player.lastName + " · "}{source.label}</li>;
          })}</ul>}
          {advice.decision === "invite" && entity?.unsignedYouth && !entity.unsignedYouth.placed && <p className="mt-2">The club can consider a formal placement once you file a report and choose a recipient in your planner.</p>}
          {entity && <Button type="button" variant="outline" className="mt-2" onClick={() => {
            const store = useGameStore.getState();
            store.selectPlayer(entity.playerId);
            store.setScreen("playerProfile");
          }}>Open {name}’s dossier</Button>}
        </details>
      </li>;
    })}</ul>
    {limit < records.length && <Button type="button" variant="outline" onClick={() => setLimit(limit + 6)}>Show earlier advice</Button>}
  </details>;
}
