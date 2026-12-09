"use client";

import { useState } from "react";
import type { ReflectionJournalEntry } from "@/engine/core/types";
import { fieldIdentitySources } from "@/engine/fieldwork/identification";
import { archivedAccount, markedTimeLabel } from "@/engine/observation/archivedAccount";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { FieldDiagram } from "../observation/FieldDiagram";

export function FieldJournalNotes({ entry }: { entry: ReflectionJournalEntry }) {
  const state = useGameStore(s => s.gameState);
  const [choices, setChoices] = useState<Record<string,string>>({});
  if (!state || !entry.fieldAccounts?.length) return null;
  const marks = (entry.eyeTestMarks ?? []).filter(m => m.factId);
  return <section aria-label="Field notes" className="space-y-3">
    <h3 className="font-semibold">Field notes</h3>
    {marks.length === 0 && <p className="text-sm">You left this visit without filing an individual note.</p>}
    {marks.map(mark => {
      const fact = entry.fieldAccounts?.find(f => f.factId === mark.factId);
      const replies = entry.fieldIdentifications?.filter(r => r.sourceId === fact?.sourceId && r.alias === fact?.subject?.alias) ?? [];
      const confirmation = replies.find(r => r.confirmed);
      const sources = fieldIdentitySources(state, entry, mark.id);
      const choice = sources.find(s => s.id === choices[mark.id]) ?? sources[0];
      const { area, ground } = archivedAccount(undefined, mark);
      const accountContext = [markedTimeLabel(mark), ground].filter(Boolean).join(" · ");
      return <div key={mark.id} className="space-y-2 border-l-2 border-[var(--border)] pl-3 text-sm">
        {accountContext && <p className="font-medium">{accountContext}</p>}
        <p>{mark.description}</p>
        {area && <details>
          <summary className="min-h-11 cursor-pointer py-3 font-medium">Show recorded pitch area</summary>
          <FieldDiagram area={area} />
        </details>}
        {replies.map(r => <p key={r.source} role="status">{r.confirmed
          ? r.sourceName + " identified " + r.confirmed.name
          : r.sourceName + " could not confirm the shirt"} · W{r.date.week}, S{r.date.season}</p>)}
        {confirmation?.confirmed && <Button variant="outline" onClick={() => {
          const store = useGameStore.getState();
          store.selectPlayer(confirmation.confirmed!.playerId);
          store.setScreen("playerProfile");
        }}>Open {confirmation.confirmed.name}’s file</Button>}
        {choice && <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1">Identification source
            <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
              value={choice.id} onChange={e => setChoices({ ...choices, [mark.id]:e.target.value })}>
              {sources.map(s => <option value={s.id} key={s.id}>{s.label}</option>)}
            </select></label>
          <Button variant="outline" onClick={() => void useGameStore.getState().identifyFieldShirt(entry.id, mark.id, choice.id)}>
            Check this shirt
          </Button>
        </div>}
        {mark.contextual && !choice && !confirmation && <p className="text-[var(--muted-foreground)]">The shirt is still unidentified.</p>}
      </div>;
    })}
  </section>;
}
