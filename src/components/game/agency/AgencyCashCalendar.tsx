"use client";

import { useMemo } from "react";
import type { GameDate, GameState } from "@/engine/core/types";
import { getAgencyCashCalendar, getPayrollCoverage, type CashCalendarWeek, type DatedCashEvent } from "@/engine/finance/agencyCashCalendar";
import type { AgencyRecruitmentCandidate } from "@/engine/finance/employeeRecruitment";

const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const money = (amount: number) => currency.format(amount);
const stamp = ({ week, season }: GameDate) => `S${season} W${week}`;

export function payrollSummary(rows: CashCalendarWeek[]): string {
  const { next, coveredThrough, firstShort } = getPayrollCoverage(rows);
  if (!next) return "No payment period closes in this window.";
  const bills = rows.some(row => row.payroll > 0) ? "Payroll and bills" : "Bills";
  if (!firstShort) return `${bills} covered through ${stamp(coveredThrough.date)}.`;
  return `${coveredThrough ? `${bills} covered through ${stamp(coveredThrough.date)}. ` : ""}${stamp(firstShort.date)} closes ${money(firstShort.overdueDebt - firstShort.balance)} short.`;
}

function DecisionCash({ rows }: { rows: CashCalendarWeek[] }) {
  const next = getPayrollCoverage(rows).next;
  if (!next) return null;
  const missed = rows.find(row => row.unfunded.length);
  return <div className="space-y-1 text-xs text-zinc-300">
    <p className="font-medium text-zinc-100">{payrollSummary(rows)}</p>
    <p>{stamp(next.date)} · {next.payroll > 0 ? `${money(next.payroll)} wages · ` : ""}{money(next.balance)} after bills if nobody signs.</p>
    {missed && <p className="text-amber-200">{stamp(missed.date)} · insufficient cash for {missed.unfunded[0].label}.</p>}
  </div>;
}

export function PayrollDecisionPreview({ state, events }: { state: GameState; events?: readonly DatedCashEvent[] }) {
  const rows = useMemo(() => getAgencyCashCalendar(state, { events }), [state, events]);
  return <DecisionCash rows={rows} />;
}

export function HiringPayrollPreview({ state, candidate }: { state: GameState; candidate: AgencyRecruitmentCandidate }) {
  const rows = useMemo(() => getAgencyCashCalendar(state, { candidate }), [state, candidate]);
  return <DecisionCash rows={rows} />;
}

export function AgencyCashCalendar({ rows, owed }: { rows: CashCalendarWeek[]; owed: number }) {
  return <section aria-label="Agency cash calendar" className="space-y-3 border-y border-[var(--border)] py-5">
    <h2 className="text-base font-semibold">Agency cash calendar</h2>
    <p className="text-sm text-zinc-300">The next 12 weeks on your current bookings and contracts. Balances assume no new signings or sales.</p>
    {owed > 0 && <p className="text-sm text-amber-200">{money(owed)} earned in placement fees awaits club payment. Collection has no confirmed date.</p>}
    <div className="divide-y divide-[var(--border)]">
      {rows.filter(row => row.entries.length || row.conditional.length || row.unfunded.length || row.periodClose).map(row =>
        <details key={stamp(row.date)} className="group py-1">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
            <span className="font-semibold">{stamp(row.date)} <span className="ml-1 font-normal text-zinc-300">
              {row.periodClose ? row.payroll ? "Payroll and bills" : "Bills due" : row.entries[0]?.label ?? (row.unfunded.length ? "Fixture cover at risk" : "Client settlement")}
            </span></span>
            <span className={row.balance < 0 ? "tabular-nums text-amber-200" : "tabular-nums text-zinc-200"}>{money(row.balance)} closing balance</span>
          </summary>
          <ul className="space-y-2 pb-3 pl-3 text-xs text-zinc-300">
            {row.entries.map((entry, i) => <li key={i} className="flex justify-between gap-3">
              <span>{entry.label}</span><span className="shrink-0 tabular-nums">{entry.amount > 0 ? "+" : ""}{money(entry.amount)}</span>
            </li>)}
            {row.overdueDebt > 0 && <li className="text-amber-200">{money(row.overdueDebt)} in unpaid loan instalments</li>}
            {row.unfunded.map((entry, i) => <li key={`unfunded-${i}`} className="text-amber-200">
              {entry.label} · {money(-entry.amount)} required. Insufficient cash to send a delegate.
            </li>)}
            {row.conditional.map((entry, i) => <li key={`conditional-${i}`} className="text-amber-200">
              {money(entry.amount)} conditional on delivery · {entry.label}
            </li>)}
          </ul>
        </details>)}
    </div>
  </section>;
}
