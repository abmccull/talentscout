"use client";

import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { GameState } from "@/engine/core/types";
import { selectPlayerPortfolioEarnings, type PortfolioPayment } from "@/engine/finance/playerPortfolioEarnings";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { agencyCash } from "@/engine/finance/agencySolvency";

const names: Record<PortfolioPayment["kind"], string> = {
  registration: "Registration fee", debut: "First senior appearance", appearances: "Appearance bonus",
  starts: "Starts bonus", minutes: "Minutes bonus", goals: "Goals bonus", promotion: "Promotion bonus",
  survival: "Survival bonus", continentalSquad: "Continental squad bonus", firstResale: "First permanent resale", legacyPlacement: "Placement fee", legacySellOn: "Sell-on fee",
};

export function selectPlacementRevenueHistory(state: GameState) {
  const earnings = selectPlayerPortfolioEarnings(state, true);
  const signed = new Map((state.finances?.agencyPlacementAgreements ?? []).map(a => [a.id, a]));
  const legacy = new Map((state.finances?.placementFeeRecords ?? []).map(record => [record.id, record]));
  const rows = earnings.players.flatMap(player => player.placements.map(record => {
    const agreement = signed.get(record.recordId);
    const outstanding = (agreement?.clauses ?? []).reduce((total, clause) =>
      total + Math.max(0, (clause.earnedAmount ?? 0) - (clause.paidAmount ?? 0)), 0);
    const receipts = [...(record.payments ?? [])].sort((a, b) =>
      b.date.season - a.date.season || b.date.week - a.date.week || a.referenceId.localeCompare(b.referenceId));
    return { record, playerId: player.playerId, agreement, legacy: legacy.get(record.recordId), receipts, outstanding };
  })).sort((a, b) => b.record.season - a.record.season || b.record.week - a.record.week || a.record.recordId.localeCompare(b.record.recordId));
  const placed = earnings.players.reduce((total, row) => total + row.placementFees, 0);
  const unassignedPlacement = Math.max(0, (state.finances?.placementFeeRevenue ?? 0) - placed);
  const sales = earnings.players.reduce((total, row) => total + row.sellOnReceipts, earnings.unallocatedSellOnReceipts);
  const activeSellOns = rows.reduce((sum, row) => sum + (row.agreement
    ? row.agreement.clauses.filter(c => c.kind === "firstResale" && !c.saleClosed && c.status !== "expired"
      && (c.earnedAmount ?? 0) < (c.cap ?? c.amount)).length
    : Number(row.record.sellOnStatus === "conditional")), 0);
  return { rows, placed: placed + unassignedPlacement, sales, activeSellOns, owed: rows.reduce((sum, row) => sum + row.outstanding, 0),
    unassignedPlacement, unassignedSales: earnings.unallocatedSellOnReceipts };
}

export function PlacementRevenueHistory({ state }: { state: GameState }) {
  const history = useMemo(() => selectPlacementRevenueHistory(state), [state]);
  const [limit, setLimit] = useState(25);
  return <section aria-label="Placement Fee Records"><Card>
    <CardHeader className="pb-3"><CardTitle as="h2" className="text-sm">Placement Fee Records</CardTitle></CardHeader>
    <CardContent>
      <dl className="grid gap-3 border-b border-[var(--border)] pb-4 sm:grid-cols-3">
        {([["Placement fees received", history.placed], ["Sell-on fees received", history.sales], ["Earned, awaiting payment", history.owed]] as const)
          .map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--muted-foreground)]">{label}</dt><dd className="font-semibold tabular-nums">{agencyCash(value)}</dd></div>)}
      </dl>
      {history.rows.length > 0 && <p className="mt-2 text-xs text-[var(--muted-foreground)]">Active sell-on clauses · {history.activeSellOns}</p>}
      {(history.unassignedPlacement > 0 || history.unassignedSales > 0) && <p className="mt-3 text-sm">
        Earlier receipts without a player reference · {agencyCash(history.unassignedPlacement)} placement fees and {agencyCash(history.unassignedSales)} sell-on fees.
      </p>}
      {!history.rows.length && <p className="mt-3 text-sm text-[var(--muted-foreground)]">No individual placement records are on file.</p>}
      {history.rows.slice(0, limit).map(({ record, playerId, agreement, legacy, receipts, outstanding }) => {
        const player = resolvePlayerDisplayName(state, playerId);
        const club = state.clubs[record.clubId]?.name ?? "Unidentified club";
        const collected = record.placementFee + record.sellOnReceipts;
        return <article key={record.recordId} aria-label={`${player} at ${club}`} className="border-b border-[var(--border)] py-4 text-sm last:border-0">
          <h3 className="break-words font-medium">{player} <span className="text-[var(--muted-foreground)]">at</span> {club}</h3>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">S{record.season} W{record.week} · {agreement
            ? `${agreement.pathway === "academy" ? "Academy" : "First-team"} registration · ${agreement.label}`
            : "Placement fee record"}</p>
          {legacy && <p className="mt-1 text-xs">Transfer fee {agencyCash(legacy.transferFee)} · {legacy.hasSellOnClause
            ? `${Number((legacy.sellOnPercentage * 100).toFixed(3))}% sell-on at signing` : "No sell-on clause"}</p>}
          <dl className="my-2 flex flex-wrap gap-x-6 gap-y-2">
            <div><dt className="text-xs text-[var(--muted-foreground)]">Cash received</dt><dd className="tabular-nums">{agencyCash(collected)}</dd></div>
            <div><dt className="text-xs text-[var(--muted-foreground)]">Earned, awaiting payment</dt><dd className="tabular-nums">{agencyCash(outstanding)}</dd></div>
          </dl>
          {outstanding > 0 && <ul className="mb-2 text-xs text-[var(--muted-foreground)]">{agreement?.clauses.filter(clause =>
            (clause.earnedAmount ?? 0) > (clause.paidAmount ?? 0)).map(clause =>
              <li key={clause.id}>{names[clause.kind]} · {agencyCash((clause.earnedAmount ?? 0) - (clause.paidAmount ?? 0))} unpaid
                {clause.earnedDate && ` · earned S${clause.earnedDate.season} W${clause.earnedDate.week}`}</li>)}</ul>}
          {receipts.length > 0 && <details>
            <summary className="w-fit cursor-pointer py-2 text-sm font-medium">Payment receipts ({receipts.length})</summary>
            <ul className="divide-y divide-[var(--border)]">{receipts.map(receipt => <li key={receipt.referenceId} className="py-2">
              <div className="flex flex-wrap justify-between gap-x-3"><span>S{receipt.date.season} W{receipt.date.week} · {names[receipt.kind]}</span>
                <strong className="tabular-nums">{agencyCash(receipt.amount)}</strong></div>
              <p className="mt-1 break-all text-xs text-[var(--muted-foreground)]">{receipt.source === "feeRecord" ? "Fee record" : "Receipt"} {receipt.referenceId}</p>
            </li>)}</ul>
          </details>}
          {collected > receipts.reduce((sum, item) => sum + item.amount, 0) && <p className="text-xs text-[var(--muted-foreground)]">Some earlier receipts have no retained payment detail.</p>}
        </article>;
      })}
      {history.rows.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 25)}>More placement records</Button>}
    </CardContent>
  </Card></section>;
}
