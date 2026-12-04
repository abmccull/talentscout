"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { GameState } from "@/engine/core/types";
import { roleReplyText } from "@/engine/finance/vacancyRoleCondition";
import { estimateResaleProceeds, type PlayerPortfolioEarnings } from "@/engine/finance/playerPortfolioEarnings";
import { getPlayerPortfolioValuation, type PortfolioMovement } from "@/engine/reports/playerPortfolioValuation";
import type { PlayerPortfolioRow, PortfolioSeasonStats } from "@/engine/youth/playerPortfolio";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import type { AgencyPlacementAgreement } from "@/engine/core/types/agencyPlacement";
import { PlayerPortfolioAgreements, portfolioMoney } from "./PlayerPortfolioAgreements";
import { PlacementAftercare } from "../youth/PlacementAftercare";
import { PlacementFollowThrough } from "./PlacementFollowThrough";

const statFields = [["Appearances", "appearances"], ["Starts", "starts"], ["Minutes", "minutes"], ["Goals", "goals"], ["Assists", "assists"]] as const;
const movements = { youthSigning: "Youth registration", freeAgentSigning: "Free signing", permanentTransfer: "Permanent transfer", loanBuyOption: "Loan made permanent", loanStart: "Loan started", loanReturn: "Loan ended", loanRecall: "Loan recall", release: "Released" };
const recentOutcomes = { started: "Started", substitute: "Came on", played: "Played", unused: "Did not play",
  unregistered: "Outside the continental squad", unknown: "Participation unconfirmed" };
const sectionHeading = "mb-2 font-semibold text-[var(--foreground)]";
const secondary = "text-[var(--muted-foreground)]";
const rightsLabels = { conditional: "Conditional on a qualifying sale", away: "Original club does not hold the contract", ended: "Player’s career ended", unverified: "Eligibility unconfirmed" };

function movementPrice(move: PortfolioMovement) {
  if (move.type === "loanStart") return move.fee === undefined ? "Loan fee unrecorded" : `Loan fee ${portfolioMoney(move.fee)}`;
  if (move.type === "loanReturn" || move.type === "loanRecall" || move.type === "release") return undefined;
  if (move.fee === undefined) return "Transfer fee unrecorded";
  return move.fee === 0 ? "No transfer fee" : `Transfer fee ${portfolioMoney(move.fee)}`;
}

function SeasonLine({ stats }: { stats: PortfolioSeasonStats }) {
  if (stats.coverage === "unavailable") return <p className={secondary}>No verified match statistics for this season.</p>;
  return <>
    <dl className="grid grid-cols-3 gap-x-3 gap-y-2 sm:grid-cols-5">
      {statFields.map(([label, field]) => <div key={field}>
        <dt className={`text-xs ${secondary}`}>{label}</dt>
        <dd className="font-semibold tabular-nums">{stats[field] ?? <span aria-label="Unknown">—</span>}</dd>
      </div>)}
    </dl>
    {stats.coverage === "partial" && <p className={`mt-2 text-xs ${secondary}`}>Partial coverage. Counts reflect the matches on record.</p>}
  </>;
}

function ContractEarnings({ state, earnings, agreements }: {
  state: GameState; earnings?: PlayerPortfolioEarnings; agreements: AgencyPlacementAgreement[];
}) {
  const [sale, setSale] = useState("");
  const price = sale === "" ? null : Number(sale);
  const invalid = price !== null && (!Number.isSafeInteger(price) || price < 0);
  const signedIds = new Set(agreements.map(agreement => agreement.id));
  const contracts = (earnings?.placements ?? []).filter(contract => !signedIds.has(contract.recordId));
  const hasLiveRights = contracts.some(item => item.sellOnStatus === "conditional");
  return <section>
    <h3 className={sectionHeading}>Agency earnings</h3>
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      <div><dt className={secondary}>Placement fees</dt><dd className="font-semibold tabular-nums">{portfolioMoney(earnings?.placementFees ?? 0)}</dd></div>
      <div><dt className={secondary}>Sell-ons received</dt><dd className="font-semibold tabular-nums">{portfolioMoney(earnings?.sellOnReceipts ?? 0)}</dd></div>
    </dl>
    {!contracts.length && !agreements.length && <p className={`mt-2 ${secondary}`}>No recorded agency fee agreement.</p>}
    <PlayerPortfolioAgreements state={state} agreements={agreements} />
    {contracts.length > 0 && <ul className="mt-3 space-y-2">
      {contracts.map(item => <li key={item.recordId}>
        <p><strong>{state.clubs[item.clubId]?.name ?? "Unidentified club"}</strong> · S{item.season} W{item.week} · {portfolioMoney(item.placementFee)} at placement</p>
        {item.sellOnStatus !== "none" && <p className={secondary}>
          {Number((item.sellOnRate * 100).toFixed(3))}% sell-on · capped at {portfolioMoney(item.sellOnCap)} per qualifying sale · {rightsLabels[item.sellOnStatus]}
        </p>}
      </li>)}
    </ul>}
    {hasLiveRights && <details className="mt-3 border-t border-[var(--border)]">
      <summary className="cursor-pointer py-3 font-medium">Estimate a future sell-on</summary>
      <label className="grid max-w-xs gap-1">Hypothetical transfer fee (£)
        <input type="number" inputMode="numeric" min={0} step={1} value={sale} onChange={event => setSale(event.target.value)} aria-invalid={invalid}
          className="min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-3" />
      </label>
      <div aria-live="polite" className="mt-2">
        {invalid ? <p>Enter a whole number of pounds, zero or higher.</p> : price === null ? <p className={secondary}>Enter a sale price to see the agency’s possible fee.</p> :
          contracts.filter(item => item.sellOnStatus === "conditional").map(item => <p key={item.recordId}>
            {state.clubs[item.clubId]?.name ?? "Placement club"} · Possible sell-on {portfolioMoney(estimateResaleProceeds(item, price))}
          </p>)}
      </div>
    </details>}
  </section>;
}

export function PlayerPortfolioDetails({ state, player, earnings, agreements, showFamilyCheck, onOpenDossier }: {
  state: GameState;
  player: PlayerPortfolioRow;
  earnings?: PlayerPortfolioEarnings;
  agreements: AgencyPlacementAgreement[];
  showFamilyCheck: boolean;
  onOpenDossier: () => void;
}) {
  const valuation = useMemo(() => getPlayerPortfolioValuation(state, player.playerId), [state, player.playerId]);
  const placementClubs = player.placementClubIds.map(id => state.clubs[id]?.name).filter(Boolean);
  const estimate = valuation.latestEstimate;
  const advice = state.finances?.vacancyRoleDecisions?.filter(r=>r.playerId===player.playerId) ?? [];
  return <div className="space-y-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className={secondary}>{placementClubs.length > 0 && `Placed with ${placementClubs.join(", ")}.`} {player.loanParentName && `On loan from ${player.loanParentName}.`}</p>
      {state.finances?.agencySolvency?.status !== "bankrupt" && resolvePlayerEntity(state, player.playerId) && <Button variant="outline" size="sm" onClick={onOpenDossier}>Open dossier</Button>}
    </div>
    {advice.length > 0 && <details><summary className="cursor-pointer py-2 font-semibold">Roles you recommended</summary>
      {advice.map(r=><p key={r.vacancyId + "/" + r.evidenceId} className="my-2">S{r.submitted.season} W{r.submitted.week} · {state.clubs[r.demand.clubId]?.name} · {roleReplyText(r)} {r.evidenceDetail && <span className={secondary}>{r.evidenceDetail}</span>}</p>)}</details>}
    <div className="grid min-w-0 gap-5 border-y border-[var(--border)] py-4 lg:grid-cols-2 lg:gap-8">
      <section className="min-w-0">
        <h3 className={sectionHeading}>Season {player.current.season} · Senior football</h3>
        <SeasonLine stats={player.current} />
        <h4 className="mb-1 mt-4 font-medium">Recent club fixtures</h4>
        {!player.recent.length ? <p className={secondary}>No recent fixture evidence for the current club.</p> :
          <ul className="space-y-1">{player.recent.map(match => <li key={match.fixtureId} className="flex flex-wrap justify-between gap-x-3">
            <span className={secondary}>S{match.season} W{match.week} · {match.opponentName}</span>
            <span>{recentOutcomes[match.outcome]}{match.minutes !== null && ` · ${match.minutes} min`}</span>
          </li>)}</ul>}
      </section>
      <ContractEarnings state={state} earnings={earnings} agreements={agreements} />
    </div>
    <PlacementFollowThrough state={state} player={player} agreements={agreements} />
    {showFamilyCheck && <PlacementAftercare state={state} />}
    <section>
      <h3 className={sectionHeading}>Value and moves</h3>
      {estimate ? <p>Last reported estimate <strong>{estimate.range ? `${portfolioMoney(estimate.range[0])}–${portfolioMoney(estimate.range[1])}` : portfolioMoney(estimate.midpoint)}</strong> · S{estimate.season} W{estimate.week}</p> : <p className={secondary}>No report estimate on file.</p>}
      {valuation.estimates.length > 1 && <details className="mt-1">
        <summary className="cursor-pointer py-2">Earlier report estimates</summary>
        <ul className="space-y-1">{valuation.estimates.slice(1).map(item => <li key={item.reportId}>S{item.season} W{item.week} · {item.range ? `${portfolioMoney(item.range[0])}–${portfolioMoney(item.range[1])}` : portfolioMoney(item.midpoint)}</li>)}</ul>
      </details>}
      {valuation.movements.length > 0 && <details className="mt-1">
        <summary className="cursor-pointer py-2">Registration and transfer history</summary>
        <ul className="space-y-1">{valuation.movements.map(move => <li key={move.id}>
          {[`S${move.season} W${move.week}`, movements[move.type], move.fromClubId && `From ${move.fromClubName ?? "unidentified club"}`, move.toClubId && `To ${move.toClubName ?? "unidentified club"}`, movementPrice(move)].filter(Boolean).join(" · ")}
        </li>)}</ul>
      </details>}
    </section>
    {player.history.length > 0 && <details className="border-t border-[var(--border)]">
      <summary className="cursor-pointer py-3 font-medium">Previous seasons</summary>
      <ul className="space-y-3">{player.history.map(stats => <li key={stats.season}><h4 className="mb-1 font-medium">Season {stats.season}</h4><SeasonLine stats={stats} /></li>)}</ul>
    </details>}
  </div>;
}
