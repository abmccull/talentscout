"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import type { GameState } from "@/engine/core/types";
import type { AgencyPlacementAgreement } from "@/engine/core/types/agencyPlacement";
import { selectPlayerPortfolio, type PlayerPortfolioRow } from "@/engine/youth/playerPortfolio";
import { openPlacementAftercare } from "@/engine/youth/placementAftercare";
import { selectPlayerPortfolioEarnings } from "@/engine/finance/playerPortfolioEarnings";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { PlayerPortfolioDetails } from "./PlayerPortfolioDetails";
import { ProspectBackingEntry } from "../agency/ProspectBackingEntry";
import { portfolioMoney, progressLine, summarizeAgreements } from "./PlayerPortfolioAgreements";

const STATUS_LABELS: Record<PlayerPortfolioRow["status"], string> = {
  firstTeam: "First-team squad", academy: "Academy", loaned: "On loan",
  unattached: "Unattached", retired: "Retired", unknown: "Squad status unknown",
};

function recentUse(recent: PlayerPortfolioRow["recent"]) {
  const known = recent.filter(match => match.outcome !== "unknown");
  const played = known.filter(match => match.outcome === "started" || match.outcome === "substitute" || match.outcome === "played").length;
  const representative = recent.length >= 3 && known.length === recent.length;
  const label = !known.length ? "Recent use unknown"
    : known.length < recent.length ? `Played in ${played} of ${known.length} verified · gaps`
    : known.length === 1 ? (played ? "Played last match" : "No minutes last match")
    : played === 0 ? `No minutes in last ${known.length} matches`
    : `Played in ${played} of last ${known.length}`;
  return { label, regular: representative && played > known.length / 2, unused: representative && played === 0 };
}

export function PlayerPortfolio({ state }: { state: GameState }) {
  const archived = state.finances?.agencySolvency?.status === "bankrupt";
  const restore = useGameStore(store => store.portfolioReturnView);
  const [search, setSearch] = useState(restore?.search ?? "");
  const [filter, setFilter] = useState(restore?.filter ?? "all");
  const [expanded, setExpanded] = useState<string | null>(restore?.expanded ?? null);
  const [limit, setLimit] = useState(restore?.limit ?? 25);
  const selectPlayer = useGameStore(store => store.selectPlayer);
  const setScreen = useGameStore((store) => store.setScreen);
  const players = useMemo(() => selectPlayerPortfolio(state), [state]);
  const checkIn = useMemo(() => archived ? undefined : openPlacementAftercare(state), [archived, state]);
  const finance = useMemo(() => selectPlayerPortfolioEarnings(state), [state]);
  const earningsByPlayer = useMemo(() => new Map(finance.players.map(row => [row.playerId, row])), [finance]);
  const byPlayer = useMemo(() => {
    const agreements = new Map<string, AgencyPlacementAgreement[]>();
    for (const agreement of state.finances?.agencyPlacementAgreements ?? []) {
      const playerId = state.unsignedYouth?.[agreement.playerId]?.player.id ?? agreement.playerId;
      const rows = agreements.get(playerId);
      if (rows) rows.push(agreement);
      else agreements.set(playerId, [agreement]);
    }
    return new Map([...agreements].map(([id, rows]) => [id, { agreements: rows, ...summarizeAgreements(rows) }]));
  }, [state.finances?.agencyPlacementAgreements, state.unsignedYouth]);
  const query = search.trim().toLocaleLowerCase();
  const hasResale = (playerId: string) => byPlayer.get(playerId)?.activeResale
    || Boolean(earningsByPlayer.get(playerId)?.placements.some(contract => contract.sellOnStatus === "conditional"));
  const activeRightCount = players.filter(player => hasResale(player.playerId)).length;
  const outstanding = [...byPlayer.values()].reduce((sum, row) => sum + row.outstanding, 0);
  const visible = players.filter(player => {
    const terms = byPlayer.get(player.playerId);
    if (filter === "regular" || filter === "unused") {
      if (!recentUse(player.recent)[filter]) return false;
    } else if (filter === "rights") {
      if (!hasResale(player.playerId)) return false;
    } else if (filter === "near") {
      if (!terms?.near) return false;
    } else if (filter === "owed") {
      if (!terms?.outstanding) return false;
    } else if (filter === "paid") {
      if (!terms?.paidMilestone) return false;
    } else if (filter !== "all" && player.status !== filter) return false;
    if (!query) return true;
    const names = [player.name, player.currentClubName, ...player.placementClubIds.map(id => state.clubs[id]?.name)];
    return names.some(name => name?.toLocaleLowerCase().includes(query));
  });
  const placementFees = finance.players.reduce((sum, row) => sum + row.placementFees, 0);
  const sellOns = finance.players.reduce((sum, row) => sum + row.sellOnReceipts, 0);
  const otherReceipts = finance.unallocatedWelcomeBonus + finance.unallocatedSellOnReceipts;

  if (!players.length) return <>
    <ProspectBackingEntry state={state} />
    <section className="dossier-section max-w-3xl p-5 sm:p-8" aria-label="Placements" data-tutorial-id="alumni-list">
      <h2 className="font-editorial text-2xl">No recorded placements yet</h2>
      <p className="my-3 max-w-xl text-sm leading-6 text-[var(--muted-foreground)]">
        {archived ? "No club signed a player through the agency before it closed." : "When a club signs a player through your work, their playing time, career moves and fees appear here."}
      </p>
      {!archived && <Button variant="outline" onClick={() => setScreen(state.scout.primarySpecialization === "youth" ? "youthScouting" : "playerDatabase")}>Review prospects</Button>}
    </section>
  </>;

  return (
    <section aria-label="Placement overview" className="min-w-0" data-tutorial-id="alumni-list">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-[var(--border)] pb-4 sm:grid-cols-4">
        {[
          ["Players placed", players.length], ["Placement fees", portfolioMoney(placementFees)],
          ["Sell-ons received", portfolioMoney(sellOns)], ["Players with a sell-on", activeRightCount],
        ].map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--muted-foreground)]">{label}</dt><dd className="mt-1 font-editorial text-xl tabular-nums text-[var(--foreground)]">{value}</dd></div>)}
      </dl>
      <ProspectBackingEntry state={state} />
      {otherReceipts > 0 && <p className="mt-2 text-xs text-[var(--muted-foreground)]">Other recorded receipts without a player reference: {portfolioMoney(otherReceipts)}.</p>}
      {outstanding > 0 && <p className="mt-2 text-sm"><button type="button" className="min-h-9 text-left font-medium underline underline-offset-4"
        onClick={() => { setSearch(""); setFilter("owed"); setLimit(25); }}>{portfolioMoney(outstanding)} earned and awaiting payment</button></p>}
      <div className="my-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(11rem,16rem)]">
        <label className="grid gap-1 text-sm">Find a player or club
          <span className="relative">
            <Search className="pointer-events-none absolute left-3 top-3.5 text-[var(--muted-foreground)]" size={16} aria-hidden="true" />
            <input type="search" value={search} onChange={event => { setSearch(event.target.value); setLimit(25); }} className="min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] py-2 pl-9 pr-3" />
          </span>
        </label>
        <label className="grid gap-1 text-sm">Show players
          <select value={filter} onChange={event => { setFilter(event.target.value); setLimit(25); }} className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-3">
            <option value="all">All placements</option>
            <option value="regular">Playing regularly</option>
            <option value="unused">No recent minutes</option>
            <option value="rights">With an active sell-on</option>
            {byPlayer.size > 0 && <>
              <option value="near">Near a milestone</option>
              <option value="owed">Awaiting payment</option>
              <option value="paid">With a paid milestone</option>
            </>}
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {(filter === "regular" || filter === "unused") && <p className="mb-2 text-xs text-[var(--muted-foreground)]">
        {filter === "regular" ? "Played in more than half of the club’s last three to five verified fixtures." : "Did not play in any of the club’s last three to five verified fixtures."}
      </p>}
      <p aria-live="polite" className="mb-2 text-xs text-[var(--muted-foreground)]">{visible.length} {visible.length === 1 ? "player" : "players"} · Season {state.currentSeason}</p>
      {!visible.length && <Button variant="outline" onClick={() => { setSearch(""); setFilter("all"); setLimit(25); }}>Clear filters</Button>}
      <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {visible.slice(0, limit).map(player => {
          const earnings = earningsByPlayer.get(player.playerId);
          const terms = byPlayer.get(player.playerId);
          const open = expanded === player.playerId;
          const id = `portfolio-details-${player.playerId}`;
          const club = player.currentClubName ?? (player.status === "unattached" || player.status === "retired" ? undefined : "Club unconfirmed");
          return (
            <li key={player.playerId} className="min-w-0">
              <button type="button" aria-label={`Player details for ${player.name}`} aria-expanded={open} aria-controls={open ? id : undefined}
                aria-describedby={`${id}-club ${id}-use ${id}-fees`}
                onClick={() => setExpanded(open ? null : player.playerId)}
                className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-1 py-3.5 text-left hover:bg-[var(--secondary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)] lg:grid-cols-[minmax(12rem,1.4fr)_minmax(10rem,1fr)_7rem_auto]">
                <span className="min-w-0"><strong className="block break-words text-base">{player.name}</strong>
                  <span id={`${id}-club`} className="block break-words text-sm text-[var(--muted-foreground)]">{[player.position, player.age && `Age ${player.age}`, club, STATUS_LABELS[player.status]].filter(Boolean).join(" · ")}</span>
                </span>
                <span id={`${id}-use`} className="col-start-1 row-start-2 text-sm text-[var(--muted-foreground)] lg:col-auto lg:row-auto">
                  <span className="block font-medium text-[var(--foreground)]">{recentUse(player.recent).label}</span>
                  {player.current.coverage === "unavailable" ? "No appearance data" : `${player.current.appearances ?? "—"} ${player.current.appearances === 1 ? "app" : "apps"} · ${player.current.minutes ?? "—"} min`}
                  {player.current.coverage === "partial" && " · partial"}
                  {checkIn?.playerId === player.playerId && <span className="block text-xs">Family check-in available</span>}
                </span>
                <span id={`${id}-fees`} className="col-start-2 row-start-2 text-right text-sm tabular-nums lg:col-auto lg:row-auto">{portfolioMoney(earnings?.totalEarned ?? 0)} {terms ? "received" : "earned"}
                  {terms && terms.outstanding > 0 && <span className="block text-xs">{portfolioMoney(terms.outstanding)} owed</span>}
                  {terms?.near && <span className="block text-xs">{progressLine(terms.near)} · {portfolioMoney(terms.near.amount)} if reached</span>}
                  {hasResale(player.playerId) && <span className="block text-xs text-[var(--muted-foreground)]">Active sell-on</span>}
                </span>
                {open ? <ChevronDown aria-hidden="true" size={17} className="col-start-2 row-start-1 ml-auto lg:col-auto lg:row-auto" /> : <ChevronRight aria-hidden="true" size={17} className="col-start-2 row-start-1 ml-auto lg:col-auto lg:row-auto" />}
              </button>
              {open && <div id={id} className="border-t border-[var(--border)] bg-[var(--card)] p-3 sm:p-5">
                <PlayerPortfolioDetails state={state} player={player} earnings={earnings} agreements={terms?.agreements ?? []}
                  showFamilyCheck={checkIn?.playerId === player.playerId} onOpenDossier={() => {
                  useGameStore.setState({ portfolioReturnView: { search, filter, limit, expanded: player.playerId } });
                  selectPlayer(player.playerId);
                  setScreen("playerProfile");
                }} />
              </div>}
            </li>
          );
        })}
      </ul>
      {visible.length > limit && <Button variant="outline" className="mt-4" onClick={() => setLimit(limit + 25)}>Show more players</Button>}
    </section>
  );
}
