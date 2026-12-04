"use client";

import { Button } from "@/components/ui/button";
import { reportCirculation } from "@/engine/reports/reportCirculation";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { ReportCirculationSummary } from "../reports/ReportCirculationSummary";

export function FiledCaseReceipt() {
  const id = useGameStore(store => store.justFiledReportId);
  const state = useGameStore(store => store.gameState);
  const report = id && state?.reports[id];
  if (!state || !report || report.scoutId !== state.scout.id || report.submittedSeason !== state.currentSeason || report.submittedWeek !== state.currentWeek) return null;
  return <section aria-label="Just filed" className="mb-4 border-y border-[var(--border)] py-3">
    <h2 className="mb-3 font-semibold">Report filed · {resolvePlayerDisplayName(state, report.playerId)}</h2>
    <ReportCirculationSummary receipt={reportCirculation(state, report)} />
    <Button variant="link" className="mt-1" onClick={() => useGameStore.getState().openFiledReport(report.id)}>Read filed report</Button>
  </section>;
}
