import { useState } from "react";
import type { TerritoryStatement } from "@/engine/finance/territoryStatements";
import { getCountryDisplayName } from "@/lib/country";

const pounds = (n: number) => "£" + n.toLocaleString("en-GB");

export function TerritoryStatements({ statements }: { statements: TerritoryStatement[] }) {
  const [limit, setLimit] = useState(6);
  if (!statements.length) return null;
  const newest = [...statements].sort((a, b) => b.season - a.season || b.week - a.week || a.country.localeCompare(b.country));
  return <section className="space-y-2 border-t border-zinc-800 pt-4" aria-label="Territory accounts">
    <h2 className="text-base font-semibold text-zinc-100">Territory accounts</h2>
    <p className="text-zinc-300">Each payroll period shows the cost of local visits, office bills and staff posted there on payday. Placement payments follow the territory where your agency found the player.</p>
    {newest.slice(0, limit).map(row => <details key={[row.season, row.week, row.country].join("-")} className="border-b border-zinc-800">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">{getCountryDisplayName(row.country)} · S{row.season} W{row.fromWeek}–{row.week} · {pounds(row.directCosts)} spent · {pounds(row.placementReceipts + row.clientReceipts)} received</summary>
      <div className="space-y-1 pb-3 text-zinc-300">
        <p>Discoveries · {row.discoveries.map(person => person.name).join(", ") || "None recorded"}</p>
        <p>Clubs calling back · {row.callbacks.map(club => club.name).join(", ") || "None recorded"}</p>
        <p>Placement payments {pounds(row.placementReceipts)} · Client work and expenses repaid {pounds(row.clientReceipts)}</p>
      </div>
    </details>)}
    {limit < newest.length && <button type="button" className="min-h-11 font-semibold underline" onClick={() => setLimit(limit + 12)}>Earlier accounts</button>}
  </section>;
}
