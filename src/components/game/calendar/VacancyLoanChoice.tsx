"use client";

import { useState } from "react";
import { roleReplyText } from "@/engine/finance/vacancyRoleCondition";
import { RoleRecommendationCondition } from "./RoleRecommendationCondition";
import { useGameStore } from "@/stores/gameStore";
import { canSubmitVacancyLoan } from "@/engine/finance/vacancyLoanTrial";

export function VacancyLoanChoice({ callId, playerId, reportId }: { callId: string; playerId: string; reportId?: string }) {
  const state = useGameStore(s => s.gameState);
  const busy = useGameStore(s => Boolean(s.weekSimulation));
  const [condition,setCondition] = useState("");
  const submit = useGameStore(s => s.submitVacancyLoan);
  if (!state || !reportId || !canSubmitVacancyLoan(state, callId, playerId, reportId)) return null;
  return <section className="my-3 text-sm" aria-label="Temporary move">
    <p>The player would consider competing to start. Propose 16 weeks with the borrowing club covering half his wages.
      This uses the club’s trial place. The agency earns £0 for this loan.</p>
    <RoleRecommendationCondition state={state} playerId={playerId} demand={state.finances?.seniorScoutingCall?.roleDemand} report={state.reports[reportId]} value={condition} onChange={setCondition} />
    <button type="button" disabled={busy} className="mt-2 min-h-11 rounded border border-[var(--border)] px-3 font-semibold"
      onClick={() => submit(callId, playerId, reportId, condition || undefined)}>Recommend a loan trial</button>
  </section>;
}

export function VacancyLoanStatus({ recommendationId }: { recommendationId: string }) {
  const state = useGameStore(s => s.gameState);
  const rec = state?.loanRecommendations?.find(r => r.id === recommendationId);
  if (!state || !rec?.agencyTrial) return null;
  const trial = rec.agencyTrial, player = state.players[rec.playerId];
  const record = rec.loanDealId && state.playerMovementHistory?.find(m => m.type === "loanStart" &&
    m.loanDealId === rec.loanDealId && m.playerId === rec.playerId && m.toClubId === rec.targetClubId);
  const text = record ? "Loan registered in S" + record.season + " W" + record.week + ". Agency fee £0."
    : rec.responseReason ?? trial.reason ?? "Trial booked for S" + trial.date.season + " W" + trial.date.week + ".";
  return <p role="status" className="my-3 text-sm"><strong>Loan trial{player && " · " + player.firstName + " " + player.lastName}</strong>
    {trial.roleCondition && <span className="block">{roleReplyText(trial.roleCondition)}</span>}
    {trial.footballDetail && !text.includes(trial.footballDetail) && <span className="block">{trial.footballDetail}</span>}
    <span className="block">{text}</span></p>;
}
