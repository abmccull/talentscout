"use client";

import { useMemo } from "react";
import type { GameState } from "@/engine/core/types";
import { clientFieldworkOffers, findAvailableFieldwork } from "@/engine/finance/clientFieldwork";
import { retainerHasDeliveryWindow } from "@/engine/finance/authoredRetainerDelivery";
import { getAgencyOperatingPolicyDefinition, normalizeAgencyStrategyState } from "@/engine/finance/agencyStrategyState";
import { calculateMonthlyExpenses } from "@/engine/finance/expenses";
import { isFinancialPeriodClose } from "@/engine/core/annualization";
import { getSeasonLength } from "@/engine/core/gameDate";
import { RetainerReportDelivery } from "../agency/RetainerReportDelivery";
import { knownScoutingIds } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { latestFieldVisit } from "../queries/playerDatabaseQuery";
import type { DashboardSetScreen } from "./types";

const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const actionStyle = "inline-flex min-h-11 items-center text-left font-semibold text-[var(--accent)] underline decoration-current/40 underline-offset-4 hover:decoration-current";

export function AgencyWeekBook({ state, navigate }: { state: GameState; navigate: DashboardSetScreen }) {
  const openClientWork = useGameStore(store => store.openCareerClientWork);
  const openBook = useGameStore(store => store.openProspectBook);
  const book = useMemo(() => {
    const known = new Set(Array.from(knownScoutingIds(state), id => state.unsignedYouth[id]?.player.id ?? id));
    const assessments = state.privateProspectRatings ?? {};
    const toReview = Object.values(state.unsignedYouth).filter(youth => known.has(youth.player.id)
      && !youth.placed && !youth.retired && !assessments[youth.player.id]?.length
      && state.watchlistTags?.[youth.player.id] !== "passedForNow" && state.watchlistTags?.[youth.id] !== "passedForNow");
    return {
      known: known.size,
      assessed: Object.keys(assessments).filter(id => known.has(id) && assessments[id].length).length,
      waiting: toReview.length,
    };
  }, [state]);
  const proposals = Object.values(state.placementReports ?? {}).filter(p => p.scoutId === state.scout.id);
  const awaitingClub = proposals.filter(p => p.clubResponse === "pending" && !p.offer);
  const openOffers = proposals.filter(p => p.offer?.status === "open");
  const date = { season: state.currentSeason, week: state.currentWeek };
  const retainer = state.finances?.retainerContracts.filter(r => retainerHasDeliveryWindow(r, date))
    .sort((a, b) => Number(a.reportsDeliveredThisMonth >= a.requiredReportsPerMonth)
      - Number(b.reportsDeliveredThisMonth >= b.requiredReportsPerMonth)
      || (a.nextSettlementSeason ?? Infinity) - (b.nextSettlementSeason ?? Infinity)
      || (a.nextSettlementWeek ?? Infinity) - (b.nextSettlementWeek ?? Infinity))[0];
  const commission = state.finances?.clientFieldwork?.find(job => job.status === "active");
  const available = useMemo(() => findAvailableFieldwork(state), [state]);
  const offer = available?.offer ?? clientFieldworkOffers(state)[0];
  const clubName = (id: string) => state.clubs[id]?.shortName || state.clubs[id]?.name || "Client club";
  const lastVisit = latestFieldVisit(state);
  const clubWork = commission ?? offer;
  const finance = state.finances;
  const costs = useMemo(() => {
    if (!finance || state.scout.careerPath === "club") return undefined;
    const length = getSeasonLength(state.fixtures, state.currentSeason);
    let week = state.currentWeek;
    while (week < length && !isFinancialPeriodClose(week, length)) week++;
    const policy = normalizeAgencyStrategyState(finance.agencyStrategyState)?.policy;
    const weeklyPolicy = policy && finance.careerPath === "independent" ? getAgencyOperatingPolicyDefinition(policy) : undefined;
    const expenses = calculateMonthlyExpenses(state.scout, finance);
    return { week, weeklyPolicy, payroll: expenses.employeeSalaries, amount: Object.values(expenses).reduce((sum, value) => sum + value, 0) };
  }, [state.scout, state.fixtures, state.currentWeek, state.currentSeason, finance]);
  const hasWork = Boolean(book.known || clubWork || retainer || awaitingClub.length || openOffers.length);

  return <section aria-label="Agency week" className="my-6 border-y border-[var(--border)] py-3">
    <div className="flex flex-wrap items-center justify-between gap-x-4">
      <h2 className="font-editorial text-xl font-semibold">Prospect book</h2>
      <button className={actionStyle} onClick={() => openBook("all")}>Open prospect book</button>
    </div>
    {hasWork && <div className="divide-y divide-[var(--border)] sm:grid sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
      <div className="py-2 text-sm">
        <p className="font-semibold">{book.known} known {book.known === 1 ? "player" : "players"} · {book.assessed} privately assessed</p>
        {lastVisit && <div><button className={actionStyle} onClick={() => openBook("lastVisit")}>
          {lastVisit.groundName} · {new Set(lastVisit.playerIds).size} on the team sheet
        </button></div>}
        {book.waiting > 0 && <div><button className={actionStyle} onClick={() => openBook("unassessed")}>
          Review {book.waiting} unsigned {book.waiting === 1 ? "player" : "players"} awaiting assessment
        </button></div>}
        <button className={actionStyle} onClick={() => navigate("calendar")}>Plan field coverage</button>
      </div>
      <div className="py-2 text-sm">
        {clubWork && <div>
          <p className="font-semibold">{clubName(clubWork.clubId)} · {pounds.format(clubWork.fee)} commission</p>
          {clubWork.question && <p className="mt-1">{clubWork.question.prompt}</p>}
          <p className="mt-1 text-[var(--muted-foreground)]">{commission ? "Accepted" : "Available"} · due season {clubWork.due.season}, week {clubWork.due.week} · payable on eligible delivery</p>
          <button className={actionStyle} onClick={() => openClientWork(clubWork.id, commission?.playerId ?? available?.playerId)}>{commission ? "Review commissioned work" : "See commission terms"}</button>
        </div>}
        {retainer && <details className="mt-1 border-t border-[var(--border)]">
          <summary className="cursor-pointer py-3 font-semibold">{clubName(retainer.clubId)} retainer · {retainer.reportsDeliveredThisMonth}/{retainer.requiredReportsPerMonth} reports delivered{retainer.status === "suspended" ? " · suspended" : ""}</summary>
          <p className="mb-2 text-[var(--muted-foreground)]">{pounds.format(retainer.monthlyFee)} payable when the period’s work is complete{retainer.nextSettlementWeek ? ` · settlement week ${retainer.nextSettlementWeek}` : ""}.</p>
          {retainer.status === "suspended" && <p className="mb-2 text-[var(--muted-foreground)]">Meet the quota to restore this contract at settlement.</p>}
          <RetainerReportDelivery contractId={retainer.id} clientName={clubName(retainer.clubId)} />
        </details>}
        {(openOffers.length > 0 || awaitingClub.length > 0) && <button className={actionStyle} onClick={() => navigate("youthScouting")}>
          {openOffers.length > 0 ? `Review ${openOffers.length} open placement ${openOffers.length === 1 ? "offer" : "offers"}` : `Check ${awaitingClub.length} pending club ${awaitingClub.length === 1 ? "reply" : "replies"}`}
        </button>}
        {!clubWork && !retainer && !openOffers.length && !awaitingClub.length && <p className="text-[var(--muted-foreground)]">No client deliveries or placement replies pending.</p>}
      </div>
    </div>}
    {finance && costs && (clubWork || retainer || (finance.employees?.length ?? 0) > 0) &&
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border)] pt-2 text-sm text-[var(--muted-foreground)]">
        <span>Cash available <strong className="text-[var(--foreground)]">{pounds.format(finance.balance)}</strong></span>
        <span>Estimated period costs at week {costs.week} close <strong className="text-[var(--foreground)]">{pounds.format(costs.amount)}</strong>
          {costs.payroll > 0 && ` including ${pounds.format(costs.payroll)} payroll`}</span>
        {costs.weeklyPolicy && costs.weeklyPolicy.weeklyOperatingCost > 0 && <span>{costs.weeklyPolicy.label} costs an additional {pounds.format(costs.weeklyPolicy.weeklyOperatingCost)} per week.</span>}
      </p>}
  </section>;
}
