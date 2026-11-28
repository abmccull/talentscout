"use client";

import { ALL_POSITIONS } from "@/engine/core/types/player";
import { useGameStore } from "@/stores/gameStore";
import type { KnownScoutedPlayer } from "../queries/playerDatabaseQuery";

const roles = [["firstChoice", "First choice"], ["cover", "Cover"]] as const;

export function ShadowSquadBoard({ players }: { players: KnownScoutedPlayer[] }) {
  const squad = useGameStore((store) => store.gameState?.shadowSquad);
  const setPlayer = useGameStore((store) => store.setShadowSquadPlayer);
  return (
    <details className="border-t border-[var(--border)]">
      <summary className="min-h-11 cursor-pointer py-3 font-medium text-[var(--foreground)]">Shadow squad</summary>
      <p className="pb-3 text-sm text-[var(--muted-foreground)]">Pick your first choice and cover from the active players on your watchlist.</p>
      <div className="grid gap-x-5 gap-y-3 pb-5 lg:grid-cols-2">
        {ALL_POSITIONS.map((position) => {
          const eligible = players.filter((p) => p.position === position && p.status !== "Retired");
          return (
            <fieldset key={position} className="grid min-w-0 grid-cols-2 gap-2 border-t border-[var(--border)] pt-2">
              <legend className="pr-2 text-sm font-semibold">{position}</legend>
              {eligible.length ? roles.map(([role, label]) => {
                const choice = squad?.[position]?.[role];
                return <label key={role} className="flex min-w-0 flex-col gap-1 text-xs text-[var(--muted-foreground)]">
                  {label}
                  <select aria-label={`${position} ${label.toLowerCase()}`}
                    className="min-h-11 min-w-0 rounded border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-[var(--foreground)]"
                    value={eligible.some((p) => p.id === choice) ? choice : ""}
                    onChange={(event) => setPlayer(position, role, event.currentTarget.value || null)}>
                    <option value="">Unassigned</option>
                    {eligible.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>;
              }) : <p className="col-span-2 text-sm text-[var(--muted-foreground)]">No shortlisted players</p>}
            </fieldset>
          );
        })}
      </div>
    </details>
  );
}
