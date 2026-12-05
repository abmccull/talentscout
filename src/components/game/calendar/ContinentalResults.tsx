import { useState } from "react";
import type { GameState } from "@/engine/core/types";
import { continentalChampions, continentalTable } from "@/engine/core/standings";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";

export function ContinentalResults({ state }: { state: GameState }) {
  const [open, setOpen] = useState(false);
  const editions = state.continentalCompetitions?.filter(c => c.season === state.currentSeason) ?? [];
  const honours = state.worldHistory?.seasons.flatMap(s => (s.continentalHonours ?? []).map(c => ({ ...c, season: s.season }))) ?? [];
  if (!editions.length && !honours.length) return null;
  return <details className="my-3 border-y border-zinc-700 py-2" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-2 font-semibold text-white">Continental club football</summary>
    {open && editions.map(cup => {
      const table = continentalTable(cup, state.fixtures), champions = continentalChampions(cup, state.fixtures, table);
      return <section key={cup.id} className="py-2">
      <h3 className="font-medium text-white">{cup.name}</h3>
      <p className="mb-2 text-sm text-zinc-300">Last season’s domestic champions play home and away on Wednesdays. Squads filed in week {cup.registrationWeek}.</p>
      {champions.length > 0 && <p className="mt-1 text-sm font-semibold">{champions.map(id => state.clubs[id]?.name).join(" and ")} {champions.length === 1 ? "won the shield." : "share the shield."}</p>}
      {table.map(row => <details key={row.clubId} className="ml-2 py-1">
        <summary className="cursor-pointer py-1 text-sm">{state.clubs[row.clubId]?.name} · {row.played} played · {row.points} pts · GD {row.goalDifference}</summary>
        <ul className="grid gap-x-3 px-4 text-sm text-zinc-300 sm:grid-cols-2">
          {cup.squads[row.clubId].map(id => <li key={id}>{resolvePlayerDisplayName(state, id)}</li>)}
        </ul>
      </details>)}
      <details className="ml-2 mt-1">
        <summary className="cursor-pointer py-2 text-sm">Fixtures and results</summary>
        <ul className="space-y-1 text-sm">{cup.fixtureIds.map(id => {
          const game = state.fixtures[id];
          return game && <li key={id}>W{game.week} · {state.clubs[game.homeClubId]?.name} {game.played ? `${game.homeGoals}–${game.awayGoals}` : "v"} {state.clubs[game.awayClubId]?.name}</li>;
        })}</ul>
      </details>
    </section>; })}
    {open && honours.length > 0 && <details className="py-2">
      <summary className="cursor-pointer py-2 text-sm">Past continental champions</summary>
      {honours.map(c => <p key={c.season + c.competition} className="text-sm">S{c.season} · {c.competition} · {c.champions.map(id => state.clubs[id]?.name ?? id).join(" and ")}</p>)}
    </details>}
  </details>;
}
