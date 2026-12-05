"use client";

import { useState } from "react";
import type { ClientAdviceInput, ClientFieldwork, GameState } from "@/engine/core/types";
import { clientAdviceEvidence, clientAdviceRestriction, qualifyingAdviceRetainers } from "@/engine/finance/clientFieldwork";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

const decisions = [
  ["invite", "Invite to trial"],
  ["watchAgain", "Watch again"],
  ["pass", "Pass on this prospect"],
  ["insufficient", "Insufficient evidence"],
] as const;
type Decision = typeof decisions[number][0];

export function ClientAdviceForm({ state, job }: { state: GameState; job: ClientFieldwork }) {
  const deliver = useGameStore(s => s.deliverClientAdvice);
  const [decision, setDecision] = useState<Decision | "">("");
  const [subjectId, setSubjectId] = useState(job.playerId);
  const [sourceIds, setSourceIds] = useState<string[]>([]);
  const [contractId, setContractId] = useState("");
  const [response, setResponse] = useState("");
  const evidence = clientAdviceEvidence(state, job);
  const question = job.question;
  const attendedInPerson = job.visit?.status === "attended" && !job.visit.employeeId;
  if (!question) return null;
  const club = state.clubs[job.clubId]?.name ?? "the client";
  const compared = job.comparisonPlayerId;
  const names = [job.playerId, ...(compared ? [compared] : [])].map(id => {
    const player = resolvePlayerEntity(state, id)?.player;
    return { id, name: player ? `${player.firstName} ${player.lastName}` : "Assigned prospect" };
  });
  const passBoth = decision === "pass" && Boolean(compared);
  const unpaid = decision === "insufficient";
  const input: ClientAdviceInput = { decision: decision || "insufficient", playerId: passBoth ? job.playerId : subjectId,
    observationIds: unpaid ? [] : sourceIds };
  const retainers = decision && !unpaid ? qualifyingAdviceRetainers(state, job.id, input) : [];
  const selectedContract = retainers.find(contract => contract.id === contractId);
  const submission = { ...input, retainerContractId: selectedContract?.id };
  const reason = decision ? clientAdviceRestriction(state, job.id, submission) : undefined;
  return <form className="space-y-3 border-l-2 border-[var(--primary)] pl-4" aria-label="Advice for the client"
    onSubmit={event => {
      event.preventDefault();
      if (!decision || reason) return;
      deliver(job.id, submission);
      const current = useGameStore.getState().gameState?.finances?.clientFieldwork?.find(item => item.id === job.id);
      if (!current?.advice) setResponse("The brief or its evidence changed. Review the sources and try again.");
    }}>
    <h3 className="font-editorial text-xl">Your answer to {club}</h3>
    {compared && !passBoth && !unpaid && <label className="grid gap-1 text-sm">Prospect for this recommendation
      <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
        value={subjectId} onChange={event => setSubjectId(event.target.value)}>
        {names.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
    </label>}
    <fieldset>
      <legend className="text-sm font-semibold">Recommendation</legend>
      <div className="flex flex-wrap gap-x-5">{decisions.map(([value, label]) =>
        <label key={value} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input type="radio" name={`advice-${job.id}`} checked={decision === value}
            onChange={() => {setDecision(value); setResponse("");}} />
          {value === "pass" && compared ? "Pass on both prospects" : label}
        </label>)}</div>
    </fieldset>
    {!unpaid && <fieldset>
      <legend className="text-sm font-semibold">Evidence for the client</legend>
      {evidence.length ? evidence.map(item => <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-[var(--border)] py-2 text-sm">
        <input type="checkbox" checked={sourceIds.includes(item.id)} onChange={event => {
          setSourceIds(event.target.checked ? [...sourceIds, item.id] : sourceIds.filter(id => id !== item.id));
          setResponse("");
        }} />
        <span>{compared && <strong>{names.find(person => person.id === item.playerId)?.name} · </strong>}{item.label}</span>
      </label>) : <p className="py-2 text-sm text-[var(--muted-foreground)]">{attendedInPerson && job.question?.evidenceRule === "commissionVisit"
          ? "You attended the visit, but your notebook has no supported reading for this question. You can return an insufficient finding."
          : "There is no eligible evidence to send yet."}</p>}
    </fieldset>}
    {retainers.length > 0 && <label className="grid gap-1 text-sm">Apply this advice to a retainer
      <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2" value={selectedContract?.id ?? ""}
        onChange={event => setContractId(event.target.value)}>
        <option value="">Commission only</option>
        {retainers.map(contract => <option key={contract.id} value={contract.id}>{club} · £{contract.monthlyFee.toLocaleString("en-GB")} per month · {contract.reportsDeliveredThisMonth}/{contract.requiredReportsPerMonth} delivered</option>)}
      </select>
    </label>}
    <p className="text-sm text-[var(--muted-foreground)]" aria-live="polite">
      {unpaid ? "This closes the commission without a fee and tells the club you need more evidence." : reason || (decision ? `The club pays £${job.fee.toLocaleString("en-GB")} on delivery.` : "")}
    </p>
    <Button type="submit" disabled={!decision || Boolean(reason)} className="max-w-full whitespace-normal">
      {unpaid ? "Return without a finding" : `Send advice to ${club}`}
    </Button>
    {response && <p role="status" className="text-sm">{response}</p>}
  </form>;
}
