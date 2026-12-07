"use client";

import { Fragment, useMemo, useState } from "react";
import { ArrowRight, Pencil, Search, SlidersHorizontal, Star } from "lucide-react";
import { useGameStore } from "@/stores/gameStore";
import type { WatchlistTag } from "@/engine/core/types";
import { Button } from "@/components/ui/button";
import { GameLayout } from "../GameLayout";
import { collectKnownScoutedPlayers, compareRecentProspectSources, latestFieldVisit, type KnownScoutedPlayer } from "../queries/playerDatabaseQuery";
import { WEEKDAY_NAMES } from "@/engine/core/gameDate";
import { ProspectWorkspaceTabs } from "./ProspectWorkspaceTabs";
import { ShadowSquadBoard } from "./ShadowSquadBoard";
import { useTranslations } from "next-intl";
import { PrivateRatingEditor } from "./PrivateRatingEditor";

const TAGS: Record<WatchlistTag, string> = {
  track: "Track", readyToPitch: "Ready to pitch", tooRisky: "Too risky", longTerm: "Long term", passedForNow: "Passed for now",
};
const SORTS = {
  recentSource: "Most recent source",
  lastSeen: "Most recently seen", evidence: "Most evidence", name: "Name A–Z",
  age: "Youngest first", position: "Position", status: "Status",
};
type Sort = keyof typeof SORTS;
const field = "min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]";
const label = "flex min-w-0 flex-col gap-1.5 text-xs font-medium text-[var(--muted-foreground)]";
const cell = "px-3 py-3 align-top";

function compare(a: KnownScoutedPlayer, b: KnownScoutedPlayer, sort: Sort): number {
  switch (sort) {
    case "recentSource": return compareRecentProspectSources(a, b);
    case "lastSeen": return (b.lastSeen?.season ?? -1) - (a.lastSeen?.season ?? -1)
      || (b.lastSeen?.week ?? -1) - (a.lastSeen?.week ?? -1);
    case "evidence": return b.evidenceCount - a.evidenceCount
      || b.observationCount - a.observationCount
      || b.reportCount - a.reportCount;
    case "age": return a.age - b.age;
    case "name": return a.name.localeCompare(b.name);
    case "position": return a.position.localeCompare(b.position);
    case "status": return a.status.localeCompare(b.status);
  }
}

function TagOptions() {
  return Object.entries(TAGS).map(([value, text]) => <option key={value} value={value}>{text}</option>);
}

function WatchlistEditor({ player, close }: { player: KnownScoutedPlayer; close: () => void }) {
  const updateTag = useGameStore((state) => state.setWatchlistTag);
  const updateNote = useGameStore((state) => state.setWatchlistNote);
  const [tag, setTag] = useState<WatchlistTag | "">(player.tag ?? "");
  const [note, setNote] = useState(player.note);
  return (
    <form aria-label={`Edit watchlist entry for ${player.name}`}
      className="grid items-end gap-3 border-l-2 border-[var(--primary)] p-4 sm:grid-cols-[10rem_minmax(0,1fr)_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        updateTag(player.id, tag || null);
        updateNote(player.id, note);
        close();
      }}>
      <label className={label}>Watchlist tag
        <select className={field} value={tag} onChange={(event) => setTag(event.target.value as WatchlistTag | "")}>
          <option value="">No tag</option><TagOptions />
        </select>
      </label>
      <label className={label}>Scouting note
        <textarea className={field + " py-2"} value={note} rows={2} maxLength={2000} onChange={(event) => setNote(event.target.value)} />
      </label>
      <div className="flex gap-2"><Button type="button" variant="ghost" onClick={close}>Cancel</Button><Button type="submit">Save entry</Button></div>
    </form>
  );
}

export function ProspectLedger({ view }: { view: "watchlist" | "scoutedArchive" }) {
  const t = useTranslations("privateRating");
  const gameState = useGameStore((state) => state.gameState);
  const setScreen = useGameStore((state) => state.setScreen);
  const selectPlayer = useGameStore((state) => state.selectPlayer);
  const toggleWatchlist = useGameStore((state) => state.toggleWatchlist);
  const selected = useGameStore((state) => state.comparisonPlayerIds);
  const requestedView = useGameStore(state => state.requestedProspectView);
  const toggleComparison = useGameStore((state) => state.toggleComparisonPlayer);
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<Sort>("recentSource");
  const [group, setGroup] = useState(view === "scoutedArchive" ? requestedView : "all");
  const [tie, setTie] = useState<Sort>("name");
  const [editing, setEditing] = useState<string | null>(null);
  const [rating, setRating] = useState<string | null>(null);
  const [limit, setLimit] = useState(40);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = Number(Boolean(tag)) + Number(Boolean(status)) + Number(sort !== "recentSource" || tie !== "name");
  const watchlist = view === "watchlist";
  const players = useMemo(() => gameState ? collectKnownScoutedPlayers(gameState) : [], [gameState]);
  const scoped = useMemo(() => watchlist ? players.filter((player) => player.watched) : players, [players, watchlist]);
  const latestSheet = useMemo(() => new Set(gameState && latestFieldVisit(gameState)?.playerIds), [gameState]);
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return scoped.filter((player) =>
      (!tag || player.tag === tag) && (!status || status === player.status)
      && (group !== "lastVisit" || latestSheet.has(player.id))
      && (group !== "unassessed" || (player.status === "Unsigned" && player.tag !== "passedForNow" && !gameState?.privateProspectRatings?.[player.id]?.length))
      && (!term || [player.name, player.clubName, player.nationality, player.position].some((value) => value.toLocaleLowerCase().includes(term))),
    ).sort((a, b) => compare(a, b, sort) || compare(a, b, tie) || a.name.localeCompare(b.name));
  }, [scoped, search, tag, status, sort, tie, group, gameState, latestSheet]);
  const closeEditor = (id: string) => {
    setEditing(null);
    requestAnimationFrame(() => document.getElementById(`edit-watch-${id}`)?.focus());
  };

  return (
    <GameLayout>
      <section data-tutorial-id="prospect-ledger" aria-label={watchlist ? "Watchlist workspace" : "Scouted archive workspace"} className="game-workspace mx-auto w-full px-4 pb-12 pt-5 sm:px-7 lg:px-10">
        <ProspectWorkspaceTabs active={view} />
        <header className="flex flex-wrap items-end justify-between gap-3 py-4 sm:py-6">
          <div><h1 className="dossier-title">{watchlist ? "Watchlist" : "Scouted archive"}</h1>
            <p className="mt-1 text-sm text-quiet">{scoped.length} {scoped.length === 1 ? "prospect" : "prospects"} {watchlist ? "on your list" : "in your records"}</p>
          </div>
          {selected.length > 0 && (
            <Button variant="outline" disabled={selected.length < 2} onClick={() => setScreen("playerComparison")}>
              Compare selected ({selected.length}/3)<ArrowRight size={16} aria-hidden="true" />
            </Button>
          )}
        </header>
        {!watchlist && <div role="group" aria-label="Prospect book view" className="mb-3 flex flex-wrap gap-x-2">
          {(["all", "unassessed", "lastVisit"] as const).map(value => <Button key={value} type="button"
            variant={group === value ? "default" : "ghost"} aria-pressed={group === value} onClick={() => { setGroup(value); setLimit(40); }}>
            {{ all: "All known players", unassessed: "Awaiting assessment", lastVisit: "Latest team sheet" }[value]}
          </Button>)}
        </div>}
        {watchlist && scoped.length > 0 && <ShadowSquadBoard players={scoped} />}
        {scoped.length === 0 ? <div className="border-y border-[var(--border)] py-8">
          <p className="text-[var(--muted-foreground)]">{watchlist ? "Star a prospect to follow their career and keep notes here." : "Players appear here when you discover, follow or record evidence about them."}</p>
          {watchlist && <Button variant="outline" className="mt-4" onClick={() => setScreen("scoutedArchive")}>Browse scouted archive</Button>}
        </div> : <>

          <div className="flex flex-wrap items-end gap-3 border-y border-[var(--border)] py-3">
            <label className={label + " min-w-0 flex-1 sm:min-w-44"}>
              Search prospects
              <span className="relative"><Search size={16} aria-hidden="true" className="absolute left-3 top-3.5"/>
                <input type="search" className={field + " w-full pl-9"} value={search} onChange={(event) => { setSearch(event.target.value); setLimit(40); }} placeholder="Name, club or position" />
              </span>
            </label>
            <Button
              type="button"
              variant="outline"
              className="shrink-0 px-3 md:hidden"
              aria-expanded={filtersOpen}
              aria-controls="prospect-ledger-filters"
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              Filters{filterCount > 0 ? ` (${filterCount})` : ""}
            </Button>
            <div
              id="prospect-ledger-filters"
              className={`${filtersOpen ? "grid" : "hidden"} w-full grid-cols-2 gap-3 md:flex md:w-auto md:flex-wrap`}
            >
              <label className={label}>Status<select className={field + " w-full"} value={status} onChange={(event) => { setStatus(event.target.value); setLimit(40); }}>
                <option value="">All statuses</option>{["Unsigned", "Placed", "Signed", "Retired"].map((item) => <option key={item}>{item}</option>)}
              </select></label>
              <label className={label}>Tag<select className={field + " w-full"} value={tag} onChange={(event) => { setTag(event.target.value); setLimit(40); }}>
                <option value="">All tags</option><TagOptions />
              </select></label>
              {(["Sort by", "Then by"] as const).map((title, index) => <label key={title} className={label}>{title}
                <select className={field + " w-full"} value={index === 0 ? sort : tie} onChange={(event) => (index === 0 ? setSort : setTie)(event.target.value as Sort)}>
                  {Object.entries(SORTS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>)}
            </div>
          </div>
          {!filtered.length ? <p role="status" className="py-6 text-sm text-[var(--muted-foreground)]">No prospects match these filters.</p> :
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">{watchlist ? "Watchlisted" : "Scouted"} prospects</caption>
                <thead className="border-b border-[var(--border)] text-xs text-[var(--muted-foreground)]"><tr>
                  <th scope="col" className={cell}>Prospect</th><th scope="col" className={cell + " hidden md:table-cell"}>Last seen</th>
                  <th scope="col" className={cell + " hidden sm:table-cell"}>Scouting record</th><th scope="col" className={cell}>Watchlist</th><th scope="col" className={cell}>Compare</th>
                </tr></thead>
                <tbody>{filtered.slice(0, limit).map((player) => {
                  const checked = selected.includes(player.id);
                  const latest = gameState?.privateProspectRatings?.[player.id]?.at(-1);
                  return <Fragment key={player.id}><tr className="border-b border-[var(--border)]">
                    <th scope="row" className={cell + " min-w-32 font-normal"}>
                      <button type="button" className="min-h-8 text-left font-semibold text-[var(--foreground)] underline-offset-4 hover:underline"
                        onClick={() => { selectPlayer(player.id); setScreen("playerProfile"); }}>{player.name}</button>
                      <p className="text-xs leading-5 text-[var(--muted-foreground)]">{player.position} · {player.age} · {player.status}{player.clubName ? ` · ${player.clubName}` : ""}</p>
                      {player.lastSource && <p className="text-xs leading-5 text-[var(--muted-foreground)]">{player.lastSource.label} · S{player.lastSource.season} W{player.lastSource.week}{player.lastSource.day !== undefined && " · " + WEEKDAY_NAMES[player.lastSource.day]}</p>}
                      <button type="button" id={`rate-prospect-${player.id}`} aria-label={t("open", { name: player.name })}
                        aria-expanded={rating === player.id} className="min-h-11 text-sm font-medium text-[var(--foreground)] underline underline-offset-4"
                        onClick={() => { setEditing(null); setRating(rating === player.id ? null : player.id); }}>
                        {latest ? latest.decision === "hold" ? t("hold") : `${t("latest")} · ${latest.current}★ / ${latest.potential}★` : t("short")}
                      </button>
                      {watchlist && player.note && <p className="mt-1 max-w-prose whitespace-pre-wrap break-words text-sm text-[var(--muted-foreground)]">{player.note}</p>}
                    </th>
                    <td className={cell + " hidden md:table-cell"}>{player.lastSeen ? `S${player.lastSeen.season} · W${player.lastSeen.week}` : "Unseen"}</td>
                    <td className={cell + " hidden sm:table-cell"}>
                      <div>{player.observationCount} {player.observationCount === 1 ? "observation" : "observations"}</div>
                      <div className="text-xs text-[var(--muted-foreground)]">
                        {player.evidenceCount} {player.evidenceCount === 1 ? "saved cue" : "saved cues"} · {player.reportCount} {player.reportCount === 1 ? "report" : "reports"}
                      </div>
                    </td>
                    <td className={cell}><div className="flex flex-wrap items-center gap-1">
                      <button type="button" aria-label={`${player.watched ? "Remove" : "Add"} ${player.name} ${player.watched ? "from" : "to"} watchlist`}
                        aria-pressed={player.watched} className="inline-grid h-11 w-11 place-items-center" onClick={() => toggleWatchlist(player.id)}>
                        <Star size={17} className={player.watched ? "fill-[var(--signal-moment)] text-[var(--signal-moment)]" : "text-[var(--muted-foreground)]"} aria-hidden="true" />
                      </button>
                      {watchlist && <button type="button" id={`edit-watch-${player.id}`} aria-expanded={editing === player.id}
                        aria-label={`Edit watchlist entry for ${player.name}`} className="inline-flex min-h-11 items-center gap-1 text-xs text-[var(--muted-foreground)]" onClick={() => setEditing(editing === player.id ? null : player.id)}>
                        <Pencil size={14} aria-hidden="true"/>{player.tag ? TAGS[player.tag] : "Edit"}
                      </button>}
                      {!watchlist && player.tag && <span className="text-xs">{TAGS[player.tag]}</span>}
                    </div></td>
                    <td className={cell}><label className="inline-grid h-11 w-11 cursor-pointer place-items-center">
                      <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 3} aria-label={`Compare ${player.name}`} onChange={() => toggleComparison(player.id)} className="h-5 w-5 accent-[var(--primary)]" />
                    </label></td>
                  </tr>
                    {rating === player.id && <tr><td colSpan={5}><PrivateRatingEditor player={player} close={() => {
                      setRating(null); requestAnimationFrame(() => document.getElementById(`rate-prospect-${player.id}`)?.focus());
                    }} /></td></tr>}
                    {watchlist && editing === player.id && <tr><td colSpan={5}><WatchlistEditor player={player} close={() => closeEditor(player.id)} /></td></tr>}
                  </Fragment>;
                })}</tbody>
              </table>
              {filtered.length > limit && <Button variant="outline" className="mt-4" onClick={() => setLimit((value) => value + 40)}>Show more prospects</Button>}
            </div>}
        </>}
      </section>
    </GameLayout>
  );
}
