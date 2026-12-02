"use client";

import { useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { agencyCash } from "@/engine/finance/agencySolvency";
import { selectPlayerPortfolioEarnings } from "@/engine/finance/playerPortfolioEarnings";
import type { GameState } from "@/engine/core/types";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { PlayerPortfolio } from "../portfolio/PlayerPortfolio";
import { ReportDetailModal } from "../ReportHistory";
import { summarizeAgreements } from "../portfolio/PlayerPortfolioAgreements";

function FinalAccounts({ state }: { state: GameState }) {
  const [limit, setLimit] = useState(25);
  const finances = state.finances!;
  const recorded = selectPlayerPortfolioEarnings(state);
  const collected = recorded.players.reduce((sum, row) => sum + row.totalEarned, recorded.unallocatedSellOnReceipts);
  const { outstanding } = summarizeAgreements(finances.agencyPlacementAgreements ?? []);
  const cashEntries = finances.transactions.filter(row => row.amount !== 0).reverse()
    .sort((a, b) => b.season - a.season || b.week - a.week);
  return <section aria-label="Final accounts">
    <h2 className="font-editorial text-2xl">Final accounts</h2>
    <dl className="my-4 grid gap-3 border-y border-[var(--border)] py-4 sm:grid-cols-3">
      {([["Final bank balance", finances.balance], ["Placement and sell-on fees received", collected], ["Earned fees still unpaid", outstanding]] as const)
        .map(([label, value]) => <div key={label}><dt className="text-sm text-[var(--muted-foreground)]">{label}</dt><dd className="font-semibold tabular-nums">{agencyCash(value)}</dd></div>)}
    </dl>
    <h3 className="mb-2 font-medium">Recorded cash transactions</h3>
    {cashEntries.length === 0 ? <p>No cash entries are retained in this save.</p> :
      <ul className="divide-y divide-[var(--border)]">{cashEntries.slice(0, limit).map((entry, index) =>
        <li key={entry.referenceId ?? index} className="flex justify-between gap-3 py-2 text-sm">
          <span><span className="block text-[var(--muted-foreground)]">Season {entry.season}, week {entry.week}</span>{entry.description}</span>
          <strong className="whitespace-nowrap tabular-nums">{entry.amount > 0 ? "+" : ""}{agencyCash(entry.amount)}</strong>
        </li>)}</ul>}
    {cashEntries.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 25)}>More transactions</Button>}
  </section>;
}

export function ClosedAgencyArchive({ onSave }: { onSave: () => void }) {
  const state = useGameStore(store => store.gameState);
  const setScreen = useGameStore(store => store.setScreen);
  const [section, setSection] = useState<"portfolio" | "reports" | "accounts">("accounts");
  const [selectedId, setSelectedId] = useState<string>();
  const [limit, setLimit] = useState(25);
  const review = state?.finances?.agencySolvency;
  if (!state || review?.status !== "bankrupt") return null;
  const reports = Object.values(state.reports).sort((a, b) =>
    b.submittedSeason - a.submittedSeason || b.submittedWeek - a.submittedWeek || a.id.localeCompare(b.id));
  const selected = selectedId ? state.reports[selectedId] : undefined;
  const balance = review.closes.at(-1)?.balance ?? state.finances!.balance;
  return <main className="mx-auto min-h-screen max-w-5xl space-y-7 px-4 py-8 text-[var(--foreground)] sm:px-8">
    <header className="border-b border-[var(--border)] pb-5">
      <p className="text-sm text-[var(--muted-foreground)]">{state.scout.firstName} {state.scout.lastName} · Season {review.lastReviewed.season}, week {review.lastReviewed.week}</p>
      <h1 className="my-2 font-editorial text-3xl sm:text-4xl">Agency declared bankrupt</h1>
      <p>The agency closed at <strong>{agencyCash(balance)}</strong> after four consecutive weeks below −£10,000. This career has ended.</p>
      <details className="mt-2 text-sm"><summary className="cursor-pointer py-2">Weekly closing balances</summary>
        <ul>{review.closes.map(close => <li key={`${close.season}-${close.week}`}>Season {close.season}, week {close.week} · {agencyCash(close.balance)}</li>)}</ul>
      </details>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" onClick={onSave}>Save career</Button>
        <Button variant="ghost" onClick={() => setScreen("mainMenu")}>Main menu</Button>
      </div>
    </header>
    <div className="flex flex-wrap gap-2" aria-label="Career archive" role="group">
      <Button variant={section === "accounts" ? "default" : "outline"} aria-pressed={section === "accounts"} onClick={() => setSection("accounts")}>Accounts</Button>
      <Button variant={section === "portfolio" ? "default" : "outline"} aria-pressed={section === "portfolio"} onClick={() => setSection("portfolio")}>Player portfolio</Button>
      <Button variant={section === "reports" ? "default" : "outline"} aria-pressed={section === "reports"} onClick={() => setSection("reports")}>Review reports ({reports.length})</Button>
    </div>
    {section === "accounts" ? <FinalAccounts state={state} /> : section === "portfolio" ? <PlayerPortfolio state={state} /> : <section aria-label="Final reports">
      <h2 className="mb-3 font-editorial text-2xl">Filed reports</h2>
      {reports.length === 0 ? <p>This agency closed before it filed a report.</p> :
        <ul className="divide-y divide-[var(--border)]">{reports.slice(0, limit).map(report =>
          <li key={report.id}><button type="button" onClick={() => setSelectedId(report.id)}
            className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 py-2 text-left hover:underline">
            <strong>{resolvePlayerDisplayName(state, report.playerId)}</strong>
            <span className="text-sm">Season {report.submittedSeason}, week {report.submittedWeek} · Revision {report.revision ?? 1}</span>
          </button></li>)}</ul>}
      {reports.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 25)}>More reports</Button>}
    </section>}
    {selected && <ReportDetailModal report={selected} journal={state.reflectionJournal ?? {}}
      playerName={resolvePlayerDisplayName(state, selected.playerId)} transferRecord={state.transferRecords.find(record => record.reportId === selected.id)}
      brief={selected.briefId ? state.youthRecruitmentBriefs[selected.briefId] : undefined}
      clubName={selected.intendedClubId ? state.clubs[selected.intendedClubId]?.name : undefined}
      reviews={Object.values(state.recommendationReviews).filter(item => item.reportId === selected.id)} onClose={() => setSelectedId(undefined)} />}
  </main>;
}
