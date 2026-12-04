import { useMemo, useState } from "react";
import type { Scout } from "@/engine/core/types";
import { formatStanding, signedStanding } from "@/engine/career/standingDisplay";
import { isPlayerVisibleToScout, resolvePlayerEntity } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { isGameScreenAllowedForBuild } from "@/stores/gameScreenScope";

interface PersonalStandingHistoryProps {
  scout: Scout;
  showScore?: boolean;
}

export function PersonalStandingHistory({ scout, showScore }: PersonalStandingHistoryProps) {
  const [expanded, setExpanded] = useState(false);
  const state = useGameStore(store => expanded ? store.gameState : null);
  const entries = scout.reputationJournal?.entries;
  const dossiers = useMemo(() => {
    const available = new Map<string, { id: string; name: string }>();
    if (!state || !entries || !isGameScreenAllowedForBuild("playerProfile")) return available;
    for (const id of new Set(entries.map(entry => entry.playerId))) {
      if (!id || !isPlayerVisibleToScout(state, id)) continue;
      const person = resolvePlayerEntity(state, id);
      if (person && !person.isRetired) {
        available.set(id, { id: person.playerId, name: person.player.firstName + " " + person.player.lastName });
      }
    }
    return available;
  }, [entries, state]);
  return (
    <details className="mt-2 min-w-0 text-sm" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="min-h-11 w-fit cursor-pointer content-center py-2 font-medium text-[var(--foreground)] focus-visible:outline focus-visible:outline-2">
        {showScore ? `Personal reputation · ${formatStanding(scout.reputation)}/100` : "Recent reputation changes"}
      </summary>
      {expanded && (entries?.length ? (
        <ol aria-label="Personal reputation changes, newest first" className="max-h-72 space-y-2 overflow-y-auto py-2 pr-2">
          {entries.slice().reverse().map(entry => {
            const dossier = entry.playerId && dossiers.get(entry.playerId);
            return <li key={entry.id} className="border-l border-[var(--border)] pl-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
                <span className="text-[var(--muted-foreground)]">Season {entry.season} · Week {entry.week}</span>
                <span className="tabular-nums">{formatStanding(entry.before)} → {formatStanding(entry.after)} ({signedStanding(entry.delta)})</span>
              </div>
              <p className="mt-0.5 break-words">{entry.label}</p>
              {dossier && entry.label.includes(dossier.name) && <button type="button" aria-label={`Open ${dossier.name}’s dossier`}
                className="min-h-11 text-left text-xs font-medium text-[var(--primary)] underline underline-offset-4"
                onClick={() => {
                  const store = useGameStore.getState();
                  store.selectPlayer(dossier.id);
                  store.setScreen("playerProfile");
                }}>Open player dossier</button>}
            </li>;
          })}
        </ol>
      ) : (
        <p className="pb-2 text-xs text-[var(--muted-foreground)]">The next change to your personal reputation will appear here.</p>
      ))}
    </details>
  );
}
