"use client";

import type { GameDate, GameState } from "@/engine/core/types";
import type { AgencyPlacementAgreement } from "@/engine/core/types/agencyPlacement";
import { PlacementValuationBasis } from "../agency/PlacementValuationBasis";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { useState } from "react";

type Clause = AgencyPlacementAgreement["clauses"][number];

const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
export const portfolioMoney = (amount: number) => currency.format(amount);
const stamp = (date: GameDate) => `S${date.season} W${date.week}`;
const secondary = "text-[var(--muted-foreground)]";

const statNouns: Partial<Record<Clause["kind"], string>> = {
  appearances: "appearances", starts: "starts", goals: "goals", minutes: "minutes",
};

function canEarnResale(clause: Clause) {
  return clause.kind === "firstResale" && clause.status !== "expired" && !clause.saleClosed
    && (clause.earnedAmount ?? 0) < (clause.cap ?? clause.amount);
}

function isNear(clause: Clause) {
  if (clause.status !== "contingent" || !statNouns[clause.kind] || !clause.threshold || clause.progress <= 0) return false;
  const remaining = clause.threshold - clause.progress;
  return remaining > 0 && remaining <= (clause.kind === "minutes" ? 90 : 1);
}

export function summarizeAgreements(agreements: AgencyPlacementAgreement[]) {
  let outstanding = 0;
  let near: Clause | undefined;
  let paidMilestone = false;
  let activeResale = false;
  for (const agreement of agreements) {
    for (const clause of agreement.clauses) {
      outstanding += Math.max(0, (clause.earnedAmount ?? 0) - (clause.paidAmount ?? 0));
      if (!near && isNear(clause)) near = clause;
      if (clause.kind !== "registration" && (clause.paidAmount ?? 0) > 0) paidMilestone = true;
      if (canEarnResale(clause)) activeResale = true;
    }
  }
  return { outstanding, near, paidMilestone, activeResale };
}

export function progressLine(clause: Clause) {
  const noun = statNouns[clause.kind];
  return noun && clause.threshold ? `${clause.progress} of ${clause.threshold} ${noun}` : undefined;
}

function clauseTitle(clause: Clause) {
  switch (clause.kind) {
    case "registration": return "Registration fee";
    case "debut": return "First senior appearance";
    case "appearances": return "Senior appearances";
    case "starts": return "Senior starts";
    case "goals": return "Senior goals";
    case "minutes": return "Senior minutes";
    case "promotion": return "Club promotion";
    case "survival": return "Club stays up";
    case "continentalSquad": return "Named in the continental squad";
    case "firstResale": return "First permanent resale";
  }
}

function clauseTerms(clause: Clause) {
  if (clause.kind === "firstResale") return `${Number(((clause.rate ?? 0) * 100).toFixed(3))}% of qualifying sale proceeds · up to ${portfolioMoney(clause.cap ?? 0)}`;
  if (clause.kind === "promotion" || clause.kind === "survival") {
    const requirement = clause.contributionMinutes ? `at least ${clause.contributionMinutes} host league minutes` : "the qualifying host league minutes";
    return `${portfolioMoney(clause.amount)} with ${requirement} that season`;
  }
  return portfolioMoney(clause.amount);
}

function statusLine(clause: Clause, agreement: AgencyPlacementAgreement) {
  const outstanding = Math.max(0, (clause.earnedAmount ?? 0) - (clause.paidAmount ?? 0));
  if (outstanding > 0) return `${portfolioMoney(outstanding)} owed by club${clause.earnedDate ? ` · earned ${stamp(clause.earnedDate)}` : ""}`;
  if (clause.status === "expired") return clause.expiryReason ? `Expired · ${clause.expiryReason}` : "Expired";
  if (clause.status === "paid") {
    const earnedEarlier = clause.earnedDate && clause.paidDate
      && (clause.earnedDate.week !== clause.paidDate.week || clause.earnedDate.season !== clause.paidDate.season);
    return `${portfolioMoney(clause.paidAmount ?? 0)} received${clause.paidDate ? ` · ${stamp(clause.paidDate)}` : ""}`
      + (earnedEarlier ? ` · earned ${stamp(clause.earnedDate!)}` : "");
  }
  const expirySeason = agreement.signed.season + clause.windowSeasons - 1;
  return `Conditional through end of season ${expirySeason}`;
}

function FirstSaleEstimate({ clause }: { clause: Clause }) {
  const [amount, setAmount] = useState("");
  const extra = Number(amount);
  const total = (clause.saleProceeds ?? 0) + extra;
  const valid = Number.isSafeInteger(extra) && extra >= 0 && Number.isSafeInteger(total);
  const fee = Math.max(0, Math.min(clause.cap ?? clause.amount, Math.round(total * (clause.rate ?? 0))) - (clause.earnedAmount ?? 0));
  return <details className="mt-1">
    <summary className="cursor-pointer py-2 text-sm">Estimate this first-sale fee</summary>
    <label className="grid max-w-xs gap-1 text-xs">{clause.saleMovementId ? "Additional net proceeds collected by the seller (£)" : "Hypothetical net proceeds collected by the seller (£)"}
      <input type="number" inputMode="numeric" min={0} step={1} value={amount} onChange={event => setAmount(event.target.value)}
        aria-invalid={amount !== "" && !valid} className="min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-3 text-sm" />
    </label>
    <p aria-live="polite" className="mt-2 text-sm">
      {amount === "" ? "Enter an amount to estimate the agency’s share." : valid
        ? `${portfolioMoney(fee)} additional agency fee if collected.` : "Enter a whole number of pounds, zero or higher."}
    </p>
  </details>;
}

function SignedAgreement({ state, agreement }: { state: GameState; agreement: AgencyPlacementAgreement }) {
  const registration = agreement.clauses.find(clause => clause.kind === "registration");
  const totalPaid = agreement.clauses.reduce((cash, clause) => cash + (clause.paidAmount ?? 0), 0);
  const { outstanding } = summarizeAgreements([agreement]);
  return <article className="min-w-0 border-t border-[var(--border)] py-3">
    <header className="mb-2">
      <h5 className="font-semibold">{state.clubs[agreement.clubId]?.name ?? "Unidentified club"}</h5>
      <p className={secondary}>{agreement.label} · Signed {stamp(agreement.signed)} · {agreement.pathway === "academy" ? "Academy registration" : "First-team registration"}</p>
      <PlacementValuationBasis basis={agreement.valuationBasis} />
    </header>
    {(agreement.staffOrigin?.employeeName || agreement.scoutingRecord) && <div className="mb-3 space-y-1 text-sm">
      {agreement.staffOrigin?.employeeName && <p>{agreement.staffOrigin.employeeName} brought the player to the agency
        {agreement.staffOrigin.retainedOn && ` in ${stamp(agreement.staffOrigin.retainedOn)}`}.</p>}
      {agreement.scoutingRecord?.watch && <p>You watched this player in {stamp(agreement.scoutingRecord.watch)}
        {agreement.scoutingRecord.watch.groundName && ` at ${agreement.scoutingRecord.watch.groundName}`}.
        {agreement.scoutingRecord.watch.markedAction && <> You marked “{agreement.scoutingRecord.watch.markedAction}”</>}</p>}
      {agreement.scoutingRecord?.familyDecision && <p>{agreement.scoutingRecord.familyDecision}</p>}
    </div>}
    <dl className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
      {registration && <div><dt className={secondary}>Guaranteed on registration</dt><dd className="font-semibold tabular-nums">{portfolioMoney(registration.amount)}</dd></div>}
      <div><dt className={secondary}>Cash received</dt><dd className="font-semibold tabular-nums">{portfolioMoney(totalPaid)}</dd></div>
      <div><dt className={secondary}>Still owed</dt><dd className="font-semibold tabular-nums">{portfolioMoney(outstanding)}</dd></div>
    </dl>
    <ul className="space-y-3 border-l border-[var(--border)] pl-3">
      {agreement.clauses.map(clause => <li key={clause.id} className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <strong className="font-medium">{clauseTitle(clause)}</strong>
          <span className="text-xs tabular-nums">{clauseTerms(clause)}</span>
        </div>
        {progressLine(clause) && <p className="text-sm">{progressLine(clause)}</p>}
        {clause.kind === "firstResale" && clause.saleMovementId && <p className="text-sm">
          {portfolioMoney(clause.saleProceeds ?? 0)} in qualifying proceeds on the first sale.
          {canEarnResale(clause) && " Further receipts on this sale may qualify."}
        </p>}
        <p className={`text-xs ${secondary}`}>{statusLine(clause, agreement)}</p>
        {(clause.lastEvidence || clause.payments?.length || clause.saleReceipts?.length) ? <details className="mt-1 text-xs">
          <summary className="cursor-pointer py-1.5">Payment evidence</summary>
          {clause.lastEvidence && <p className={secondary}>{stamp(clause.lastEvidence.date)} · {clause.lastEvidence.label ?? "Official event recorded"}</p>}
          {clause.saleReceipts?.length ? <ul aria-label="Seller receipts" className="mt-1 space-y-1">
            {clause.saleReceipts.map(receipt => <li key={receipt.sourceId}>{stamp(receipt.date)} · Selling club received {portfolioMoney(receipt.amount)}</li>)}
          </ul> : null}
          {clause.payments?.length ? <ul aria-label="Agency payments" className="mt-1 space-y-1">
            {clause.payments.map(payment => <li key={payment.referenceId}>{stamp(payment.date)} · Agency received {portfolioMoney(payment.amount)}</li>)}
          </ul> : null}
        </details> : null}
        {canEarnResale(clause) && <FirstSaleEstimate clause={clause} />}
      </li>)}
    </ul>
  </article>;
}

export function PlayerPortfolioAgreements({ state, agreements }: { state: GameState; agreements: AgencyPlacementAgreement[] }) {
  const setScreen = useGameStore(store => store.setScreen);
  if (!agreements.length) return null;
  return <section aria-label="Signed agency agreements" className="mt-4 min-w-0">
    <h4 className="mb-2 font-semibold">Signed agency {agreements.length === 1 ? "agreement" : "agreements"}</h4>
    {agreements.map(agreement => <SignedAgreement key={agreement.id} state={state} agreement={agreement} />)}
    {state.finances?.agencySolvency?.status !== "bankrupt" && <Button variant="outline" size="sm" onClick={() => setScreen("finances")}>Open finances</Button>}
  </section>;
}
