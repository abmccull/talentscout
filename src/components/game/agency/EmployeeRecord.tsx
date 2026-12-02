"use client";

import { useState } from "react";
import type { AgencyEmployeeRole, FinancialRecord } from "@/engine/core/types";
import { getEmployeeTrackRecord } from "@/engine/finance/employeeTrackRecord";
import { Button } from "@/components/ui/button";
import { staffMoney } from "./StaffRecruitment";

export function EmployeeRecord({ employeeId, role, finances }: {
  employeeId: string;
  role: AgencyEmployeeRole;
  finances: FinancialRecord;
}) {
  const [limit, setLimit] = useState(5);
  const book = getEmployeeTrackRecord(finances, employeeId);
  const costs = book.salaryPaid + book.trainingPaid + book.otherCosts;
  const signedReputation = `+${book.reputationGained} / −${book.reputationLost}`;
  const fieldScout = role === "scout" || role === "mentee";
  const results = [
    ["Attributed receipts", staffMoney(book.revenue)],
    ["Payroll paid", staffMoney(book.salaryPaid)],
    ["Training paid", staffMoney(book.trainingPaid)],
    ["Other direct costs", staffMoney(book.otherCosts)],
    ...(role === "administrator" || book.savings > 0 ? [["Recorded savings", staffMoney(book.savings)]] : []),
    ["Net contribution", staffMoney(book.net)],
    ["Reputation gained / lost", signedReputation],
    ...(fieldScout || book.leads > 0 ? [["Leads generated", book.leads], ["Signed off by owner", book.signedOff]] : []),
    ...(fieldScout || book.delivered > 0 ? [["Reports sent to clubs", book.delivered], ["Placements", book.placements]] : []),
    ...(role === "analyst" || book.analystReviewsUsed > 0 ? [["Analyst reviews used", book.analystReviewsUsed]] : []),
    ...(role === "relationshipManager" || book.retainersWon > 0 ? [["Retainers won", book.retainersWon]] : []),
  ];
  return (
    <details className="border-y border-zinc-800">
      <summary className="cursor-pointer py-3 text-sm font-medium text-zinc-100">
        Track record
        <span className="mt-1 block text-xs font-normal leading-relaxed text-zinc-300">
          {staffMoney(book.revenue)} receipts · {staffMoney(costs)} costs · Reputation {signedReputation}
        </span>
      </summary>
      <div className="space-y-3 pb-4">
        <p className="text-xs leading-relaxed text-zinc-400">
          Placement receipts follow the first regional lead the agency retained. Retainer receipts credit the employee who brought in the client.
          Other client fees are shared for completed work, including the owner’s contribution. Older careers may have gaps in their staff records.
        </p>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          {results.map(([label, value]) => (
            <div key={label}><dt className="text-xs text-zinc-400">{label}</dt><dd className="text-sm font-medium tabular-nums">{value}</dd></div>
          ))}
        </dl>
        {book.history.length > 0 && (
          <div>
            <h5 className="text-xs font-semibold text-zinc-200">Recorded activity</h5>
            <ol className="divide-y divide-zinc-800">
              {book.history.slice(0, limit).map(event => (
                <li key={event.id} className="grid grid-cols-[auto_1fr] gap-x-3 py-2 text-xs">
                  <span className="tabular-nums text-zinc-400">S{event.season} W{event.week}</span>
                  <div className="min-w-0 break-words text-zinc-200">
                    <p>{event.label}</p>
                    {event.cash !== undefined && event.cash !== 0 && <span className="mr-2 tabular-nums">{staffMoney(event.cash)}</span>}
                    {event.reputation !== undefined && event.reputation !== 0 && <span>Reputation {event.reputation > 0 ? "+" : ""}{event.reputation}</span>}
                  </div>
                </li>
              ))}
            </ol>
            {book.history.length > limit && <Button variant="ghost" size="sm" onClick={() => setLimit(limit + 10)}>Show earlier activity</Button>}
          </div>
        )}
      </div>
    </details>
  );
}
