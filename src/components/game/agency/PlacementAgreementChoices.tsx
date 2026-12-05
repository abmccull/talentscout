"use client";

import type { AgencyPlacementQuote } from "@/engine/core/types/agencyPlacement";
import type { GameState } from "@/engine/core/types";
import { useState } from "react";
import { PayrollDecisionPreview } from "./AgencyCashCalendar";
import { PlacementValuationBasis } from "./PlacementValuationBasis";

const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const titles: Record<AgencyPlacementQuote["choice"], string> = { guaranteed: "Higher guarantee", upside: "Breakthrough upside" };

export function placementClauseText(clause: AgencyPlacementQuote["clauses"][number]) {
  const payment = money.format(clause.amount);
  switch (clause.kind) {
    case "registration": return `${payment} on registration`;
    case "debut": return `${payment} on the first senior competitive appearance for this club`;
    case "appearances": return `${payment} at ${clause.threshold} senior appearances for this club`;
    case "minutes": return `${payment} at ${clause.threshold} senior minutes for this club`;
    case "starts": return `${payment} at ${clause.threshold} senior starts for this club`;
    case "goals": return `${payment} at ${clause.threshold} senior goals for this club`;
    case "promotion": return `${payment} for promotion while with this club, after playing a quarter of available league minutes or 900 minutes, whichever is lower`;
    case "survival": return `${payment} for avoiding relegation while with this club, after playing a quarter of available league minutes or 900 minutes, whichever is lower`;
    case "continentalSquad": return `${payment} when this club files the player in its continental squad after signing`;
    case "firstResale": return `${Number(((clause.rate ?? 0) * 100).toFixed(3))}% of cash received on the first qualifying permanent resale, up to ${money.format(clause.cap ?? clause.amount)}`;
  }
}

export function placementClauseWindow(clause: AgencyPlacementQuote["clauses"][number]) {
  return clause.kind === "registration" ? "" : ` · ${clause.windowSeasons} season${clause.windowSeasons === 1 ? "" : "s"}, including the signing season`;
}

export function PlacementAgreementChoices({ state, sourceId, clubName, quotes, selected, onChoose }: {
  state: GameState;
  sourceId: string;
  clubName: string;
  quotes: AgencyPlacementQuote[];
  selected: AgencyPlacementQuote["choice"];
  onChoose: (choice: AgencyPlacementQuote["choice"]) => void;
}) {
  const [showPayroll, setShowPayroll] = useState(false);
  const registration = (quote?: AgencyPlacementQuote) => quote?.clauses.find(clause => clause.kind === "registration")?.amount;
  const upside = quotes.find(quote => quote.choice === "upside");
  const sureFee = registration(quotes.find(quote => quote.choice === "guaranteed"));
  const lowerFee = registration(upside);
  const difference = sureFee !== undefined && lowerFee !== undefined ? sureFee - lowerFee : 0;
  const resale = upside?.clauses.find(clause => clause.kind === "firstResale");
  const proceedsToMatch = resale?.rate && (resale.cap ?? resale.amount) >= difference
    ? Math.ceil(difference / resale.rate) : undefined;
  return <fieldset className="my-3 min-w-0 border-y border-[var(--border)] pb-2">
    <legend className="pr-2 text-sm font-semibold">Agency terms with {clubName}</legend>
    <PlacementValuationBasis basis={quotes[0]?.valuationBasis} />
    <div className="space-y-1">
      {quotes.map(quote => <label key={quote.id}
        className="grid min-h-11 cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-start gap-2 rounded px-1 py-2 focus-within:outline focus-within:outline-2 focus-within:outline-[var(--primary)]">
        <input type="radio" name={`agency-terms-${sourceId}`} aria-label={titles[quote.choice]}
          aria-describedby={`agency-clauses-${quote.id}`}
          className="mt-1 accent-[var(--primary)]" checked={selected === quote.choice}
          onChange={() => onChoose(quote.choice)} />
        <span className="min-w-0">
          <strong className="block text-sm">{titles[quote.choice]}</strong>
          <span id={`agency-clauses-${quote.id}`}>{quote.clauses.map(clause => <span key={clause.id} className="mt-1 block text-xs leading-5 text-[var(--muted-foreground)]">
            {placementClauseText(clause)}{placementClauseWindow(clause)}
          </span>)}</span>
        </span>
      </label>)}
    </div>
    {difference > 0 && <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">
      Choosing upside gives up {money.format(difference)} at registration.
      {proceedsToMatch && ` A first resale bringing the club ${money.format(proceedsToMatch)} would cover that difference by itself.`}
    </p>}
    <details className="mt-2" onToggle={event => setShowPayroll(event.currentTarget.open)}>
      <summary className="cursor-pointer py-2 text-sm">Can we cover payroll if the player stays unsigned?</summary>
      {showPayroll && <PayrollDecisionPreview state={state} />}
    </details>
  </fieldset>;
}
