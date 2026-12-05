import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import type { GameState, ScoutReport } from "@/engine/core/types";
import { namedCaseFacts } from "@/engine/reports/namedCaseFacts";
import { useGameStore } from "@/stores/gameStore";

export function NamedPlayerCase({ state, playerId, name, report }: { state: GameState; playerId: string; name: string; report?: ScoutReport }) {
  const facts = useMemo(() => namedCaseFacts(state, playerId, report), [state, playerId, report]);
  if (!facts) return null;
  return <section aria-label={name + "’s scouting case"} className="mt-4 min-w-0 border-t border-[var(--border)] py-3">
    <h2 className="font-medium">{name}’s scouting case</h2>
    <dl className="mt-2 grid gap-x-4 gap-y-2 text-sm leading-5 sm:grid-cols-3">
      {([["Source", facts.source], ["Next fixture or visit", facts.fixture], ["Deadline", facts.deadline]] as const).map(([label, value]) =>
        <div key={label} className="min-w-0"><dt className="font-semibold">{label}</dt><dd className="break-words text-quiet">{value}</dd></div>)}
    </dl>
    {facts.question && <p className="mt-2 text-sm">Open question · {facts.question}</p>}
    {report?.scoutId === state.scout.id && <Button variant="link" className="mt-1 max-w-full whitespace-normal px-0 text-left" onClick={() => useGameStore.getState().openFiledReport(report.id)}>Read {name}’s filed report</Button>}
  </section>;
}
