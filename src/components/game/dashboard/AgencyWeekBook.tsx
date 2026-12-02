"use client";

import { useMemo } from "react";
import type { GameState } from "@/engine/core/types";
import { clientFieldworkOffers } from "@/engine/finance/clientFieldwork";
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
  const retainer = state.finances?.retainerContracts.filter(r => r.status === "active")
    .sort((a, b) => (a.nextSettlementSeason ?? Infinity) - (b.nextSettlementSeason ?? Infinity)
      || (a.nextSettlementWeek ?? Infinity) - (b.nextSettlementWeek ?? Infinity))[0];
  const commission = state.finances?.clientFieldwork?.find(job => job.status === "active");
  const available = useMemo(() => clientFieldworkOffers(state), [state]);
  const offer = available[0];
  const clubName = (id: string) => state.clubs[id]?.shortName || state.clubs[id]?.name || "Client club";
  const lastVisit = latestFieldVisit(state);
  const clubWork = commission ?? offer;
  const hasWork = Boolean(book.known || clubWork || retainer || awaitingClub.length || openOffers.length);

  return <section aria-label="Agency week" className="mb-6 border-y border-[var(--border)] py-3">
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
          <p className="mt-1 text-[var(--muted-foreground)]">{commission ? "Accepted" : "Available"} · due season {clubWork.due.season}, week {clubWork.due.week} · payable on eligible delivery</p>
          <button className={actionStyle} onClick={() => openClientWork(clubWork.id, commission?.playerId)}>{commission ? "Review commissioned work" : "See commission terms"}</button>
        </div>}
        {retainer && <p className="py-1">{clubName(retainer.clubId)} retainer · {retainer.reportsDeliveredThisMonth}/{retainer.requiredReportsPerMonth} qualifying reports · {pounds.format(retainer.monthlyFee)} on monthly settlement</p>}
        {(openOffers.length > 0 || awaitingClub.length > 0) && <button className={actionStyle} onClick={() => navigate("youthScouting")}>
          {openOffers.length > 0 ? `Review ${openOffers.length} open placement ${openOffers.length === 1 ? "offer" : "offers"}` : `Check ${awaitingClub.length} pending club ${awaitingClub.length === 1 ? "reply" : "replies"}`}
        </button>}
        {!clubWork && !retainer && !openOffers.length && !awaitingClub.length && <p className="text-[var(--muted-foreground)]">No client deliveries or placement replies pending.</p>}
      </div>
    </div>}
  </section>;
}
