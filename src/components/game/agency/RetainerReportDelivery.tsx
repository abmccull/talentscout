"use client";

import { useId, useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { eligibleRetainerReports } from "@/engine/finance/authoredRetainerDelivery";
import { resolvePlayerEntity } from "@/lib/playerResolution";

export function RetainerReportDelivery({ contractId, clientName }: { contractId: string; clientName: string }) {
  const state = useGameStore(store => store.gameState);
  const send = useGameStore(store => store.deliverRetainerReport);
  const [selectedId, select] = useState("");
  const [feedback, setFeedback] = useState("");
  const selectId = useId();
  if (!state) return null;
  const contract = state.finances?.retainerContracts.find(item => item.id === contractId);
  if (!contract) return null;
  const eligible = eligibleRetainerReports(state, contractId);
  const selected = eligible.find(report => report.id === selectedId);
  const filled = contract.reportsDeliveredThisMonth >= contract.requiredReportsPerMonth;
  const name = (playerId: string) => {
    const player = resolvePlayerEntity(state, playerId)?.player;
    return player ? `${player.firstName} ${player.lastName}` : "Filed prospect";
  };
  function submit() {
    if (!selected) return;
    send(contractId, selected.id);
    const receipt = useGameStore.getState().gameState?.reports[selected.id]?.retainerDelivery;
    setFeedback(receipt?.contractId === contractId
      ? `${name(selected.playerId)} report sent to ${clientName}.`
      : "The contract or report changed. Review the available reports.");
    select("");
  }
  return (
    <div className="mb-3 space-y-2">
      {eligible.length > 0 ? (
        <>
          <label htmlFor={selectId} className="block text-xs font-medium text-zinc-200">Filed report for {clientName}</label>
          <select id={selectId} className="w-full rounded-md border border-zinc-700 bg-zinc-900 p-2 text-sm text-zinc-100"
            value={selected?.id ?? ""} onChange={event => { select(event.target.value); setFeedback(""); }}>
            <option value="">Choose a report</option>
            {eligible.map(report => <option key={report.id} value={report.id}>
              {name(report.playerId)} · S{report.submittedSeason} W{report.submittedWeek} · quality {report.qualityScore}
            </option>)}
          </select>
          <Button size="sm" disabled={!selected} onClick={submit}>Send report to {clientName}</Button>
        </>
      ) : <p className="text-xs text-zinc-400">{filled ? "This period’s report quota is complete." : "File a report with retained evidence that fits this brief to send it here."}</p>}
      <p role="status" className="text-xs text-emerald-300">{feedback}</p>
    </div>
  );
}
