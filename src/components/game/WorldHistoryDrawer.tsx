"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  History,
  Trophy,
  X,
} from "lucide-react";
import type { Club, League, Player } from "@/engine/core/types";
import type {
  ClubSeasonHistory,
  PlayerSeasonHistory,
  WorldHistoryState,
  WorldSeasonHistory,
} from "@/engine/world/worldHistory";
import { WorldHistoryComparison } from "@/components/game/WorldHistoryComparison";
import { WorldShockBanner } from "@/components/game/world/WorldShockBanner";
import type { WorldShockRecord } from "@/engine/world/worldShocks";
import { useGameStore } from "@/stores/gameStore";
import { readArchivedClubSeason, readArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import { readArchivedClubProfile } from "@/engine/world/worldHistoryClubProfiles";
import { dossierMarketValue } from "@/components/game/player-profile/playerProfileFormatting";
import { cycleDialogTab } from "@/lib/a11y/dialogFocus";

interface WorldHistoryDrawerProps {
  history?: WorldHistoryState;
  currentSeason: number;
  clubs: Record<string, Club>;
  leagues: Record<string, League>;
  players: Record<string, Player>;
  retiredPlayers: Record<string, Player>;
  worldShocks?: WorldShockRecord[];
  onOpenPlayer?: (playerId: string) => void;
}

function clubName(clubs: Record<string, Club>, clubId: string): string {
  return clubs[clubId]?.name ?? "Historic club";
}

function playerName(
  players: Record<string, Player>,
  retiredPlayers: Record<string, Player>,
  history: PlayerSeasonHistory,
): string {
  const player = players[history.playerId] ?? retiredPlayers[history.playerId];
  if (player) return `${player.firstName} ${player.lastName}`;
  if (history.firstName || history.lastName) {
    return `${history.firstName ?? ""} ${history.lastName ?? ""}`.trim();
  }
  return "Historic player";
}

interface SeasonStory {
  champions: Array<{ leagueName: string; club: ClubSeasonHistory }>;
  promoted: ClubSeasonHistory[];
  relegated: ClubSeasonHistory[];
  performers: PlayerSeasonHistory[];
}

function buildSeasonStory(
  season: WorldSeasonHistory,
  leagues: Record<string, League>,
  history: WorldHistoryState | undefined,
): SeasonStory {
  const clubs = season.clubs.map(readArchivedClubSeason);
  const players = season.players.map(readArchivedPlayerSeason);
  const champions = season.leagues.flatMap((league) => {
    const winner = clubs.find((club) =>
      club.leagueId === league.leagueId && club.standing?.position === 1,
    );
    if (!winner) return [];
    return [{
      leagueName: leagues[league.leagueId]?.name ?? "Historic competition",
      club: { ...winner, ...readArchivedClubProfile(history, winner) },
    }];
  });
  const performers = players
    .filter((player) => (player.performance?.appearances ?? 0) >= 3)
    .sort((left, right) =>
      (right.performance?.averageRating ?? 0) - (left.performance?.averageRating ?? 0)
      || (right.performance?.appearances ?? 0) - (left.performance?.appearances ?? 0)
      || left.playerId.localeCompare(right.playerId),
    )
    .slice(0, 5);
  return {
    champions,
    promoted: clubs.filter((club) => club.leagueMovement === "promoted"),
    relegated: clubs.filter((club) => club.leagueMovement === "relegated"),
    performers,
  };
}

function ClubMovementList({
  title,
  clubs: entries,
  clubsById,
  leaguesById,
  direction,
}: {
  title: string;
  clubs: ClubSeasonHistory[];
  clubsById: Record<string, Club>;
  leaguesById: Record<string, League>;
  direction: "up" | "down";
}) {
  const Icon = direction === "up" ? ArrowUpRight : ArrowDownRight;
  const tone = direction === "up" ? "text-emerald-300" : "text-rose-300";
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3">
      <h3 className={`flex items-center gap-2 text-sm font-semibold ${tone}`}>
        <Icon size={15} aria-hidden="true" />
        {title}
      </h3>
      {entries.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {entries.map((club) => (
            <li key={club.clubId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
              <span className="min-w-0 font-medium text-zinc-100 [overflow-wrap:anywhere]">{clubName(clubsById, club.clubId)}</span>
              <span className="min-w-0 text-meta text-quiet [overflow-wrap:anywhere]">
                {club.nextLeagueId
                  ? leaguesById[club.nextLeagueId]?.name ?? "Historic division"
                  : "Recorded move"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-meta text-quiet">No supported movement was recorded.</p>
      )}
    </section>
  );
}

export function WorldHistoryDrawer({
  history,
  currentSeason,
  clubs,
  leagues,
  players,
  retiredPlayers,
  worldShocks,
  onOpenPlayer,
}: WorldHistoryDrawerProps) {
  const storeWorldShocks = useGameStore((s) => s.gameState?.worldShocks);
  const resolvedWorldShocks = worldShocks ?? storeWorldShocks;
  const [open, setOpen] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [archiveView, setArchiveView] = useState<"season" | "comparison">("season");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const seasonViewRef = useRef<HTMLButtonElement>(null);
  const seasons = history?.seasons ?? [];
  const season = seasons.find((candidate) => candidate.season === selectedSeason)
    ?? seasons[seasons.length - 1];
  const story = useMemo(
    () => open && archiveView === "season" && season ? buildSeasonStory(season, leagues, history) : undefined,
    [open, archiveView, season, leagues, history],
  );

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    let lastFocused = panel;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
        return;
      }
      cycleDialogTab(event, panel);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!panel.isConnected || !(event.target instanceof HTMLElement)) return;
      if (panel.contains(event.target)) {
        lastFocused = event.target;
      } else {
        if (panel.contains(lastFocused)) lastFocused.focus({ preventScroll: true });
        if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("focusin", onFocusIn, true);
    const frame = requestAnimationFrame(() => panel.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("focusin", onFocusIn, true);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls="world-history-drawer"
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-[44px]! min-w-[7.5rem] flex-1 items-center justify-center gap-2 text-center rounded-lg border border-amber-500/30 bg-zinc-950/90 px-[8px] py-[8px] text-xs font-semibold text-amber-200 shadow-lg backdrop-blur-md transition hover:border-amber-400/60 hover:bg-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 md:flex-none"
      >
        <History size={16} className="hidden shrink-0 md:block" aria-hidden="true" />
        <span className="[overflow-wrap:anywhere]">World Archive</span>
        {seasons.length > 0 && (
          <span className="hidden shrink-0 rounded-full bg-amber-400/15 px-1.5 py-0.5 text-eyebrow text-amber-100 md:inline-flex">
            {seasons.length}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            className="fixed inset-0 z-[35] bg-black/25 backdrop-blur-[1px]"
            onMouseDown={close}
          />
        <section
          id="world-history-drawer"
          ref={panelRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="world-history-title"
          aria-describedby="world-history-description"
          className="fixed inset-0 z-40 flex flex-col overflow-hidden border border-[var(--border)] bg-[var(--surface-overlay)] shadow-2xl focus:outline-none md:bottom-3 md:left-auto md:right-3 md:top-3 md:rounded-xl md:w-[min(34rem,calc(100%-1.5rem))]"
        >
          <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
            <h2 id="world-history-title" className="min-w-0 font-editorial text-lg leading-tight text-[var(--foreground)]">
              World Archive
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close world archive"
              className="flex size-[44px] min-h-[44px]! min-w-[44px]! shrink-0 items-center justify-center rounded-lg border border-zinc-700 text-zinc-300 transition hover:border-zinc-500 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div
            data-testid="world-history-scroll"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3 [scroll-padding-block:0.75rem]">
            <p id="world-history-description" className="text-meta text-quiet">
              Played results, recorded appearances and resolved moves.
            </p>
            {archiveView === "season" && (
              <div className="mt-3">
                <WorldShockBanner
                  worldShocks={resolvedWorldShocks}
                  currentSeason={currentSeason}
                />
              </div>
            )}

            {seasons.length > 0 && (
              <div className="world-archive-subjects mt-3 grid gap-2" role="group" aria-label="Archive view">
                <button
                  ref={seasonViewRef}
                  type="button"
                  aria-pressed={archiveView === "season"}
                  onClick={() => setArchiveView("season")}
                  className={`min-h-11 min-w-0 rounded-lg border px-3 py-2 text-sm [overflow-wrap:anywhere] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 ${
                    archiveView === "season"
                      ? "border-amber-400/50 bg-amber-400/10 text-amber-100"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600"
                  }`}
                >
                  Season story
                </button>
                <button
                  type="button"
                  aria-pressed={archiveView === "comparison"}
                  onClick={() => setArchiveView("comparison")}
                  className={`min-h-11 min-w-0 rounded-lg border px-3 py-2 text-sm [overflow-wrap:anywhere] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 ${
                    archiveView === "comparison"
                      ? "border-amber-400/50 bg-amber-400/10 text-amber-100"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600"
                  }`}
                >
                  Compare careers
                </button>
              </div>
            )}

            {archiveView === "comparison" && history && seasons.length > 0 ? (
              <WorldHistoryComparison
                history={history}
                clubs={clubs}
                leagues={leagues}
                players={players}
                retiredPlayers={retiredPlayers}
                onInspectSeason={(targetSeason) => {
                  setSelectedSeason(targetSeason);
                  setArchiveView("season");
                  requestAnimationFrame(() => seasonViewRef.current?.focus());
                }}
                onOpenPlayer={onOpenPlayer ? (playerId) => {
                  close();
                  onOpenPlayer(playerId);
                } : undefined}
              />
            ) : season && story ? (
              <>
                <label className="mt-3 block">
                  <span className="text-meta font-semibold text-quiet">
                    Jump to archived season
                  </span>
                  <select
                    value={season.season}
                    onChange={(event) => setSelectedSeason(Number(event.target.value))}
                    className="mt-2 min-h-11 min-w-0 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm font-semibold text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300"
                  >
                    {seasons.map((entry) => (
                      <option key={entry.season} value={entry.season}>Season {entry.season}</option>
                    ))}
                  </select>
                </label>
                <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-y border-[var(--border)] py-3">
                  <div className="flex items-baseline gap-2">
                    <dt className="text-meta text-quiet">Leagues</dt>
                    <dd className="text-sm font-semibold tabular-nums">{season.leagues.length}</dd>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <dt className="text-meta text-quiet">Clubs</dt>
                    <dd className="text-sm font-semibold tabular-nums">{season.clubs.length}</dd>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <dt className="text-meta text-quiet">Players</dt>
                    <dd className="text-sm font-semibold tabular-nums">{season.players.length}</dd>
                  </div>
                </dl>

                <section className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
                    <Trophy size={16} aria-hidden="true" />
                    Champions
                  </h3>
                  {story.champions.length > 0 ? (
                    <ul className="mt-3 space-y-3">
                      {story.champions.map(({ leagueName, club }) => (
                        <li key={`${club.leagueId}:${club.clubId}`}>
                          <p className="text-sm font-semibold text-white">{clubName(clubs, club.clubId)}</p>
                          <p className="mt-0.5 text-meta text-quiet">
                            {leagueName}
                            {club.standing ? ` · ${club.standing.points} points · ${club.standing.goalDifference >= 0 ? "+" : ""}${club.standing.goalDifference} GD` : ""}
                          </p>
                          {club.manager && (
                            <p className="mt-1 text-meta text-quiet">
                              {club.manager.managerName} · {club.manager.preferredFormation} · {club.manager.scoutingPreference}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-meta text-quiet">No league had enough played results to name a champion.</p>
                  )}
                </section>

                <div className="world-archive-columns mt-3 grid gap-3">
                  <ClubMovementList title="Promoted" clubs={story.promoted} clubsById={clubs} leaguesById={leagues} direction="up" />
                  <ClubMovementList title="Relegated" clubs={story.relegated} clubsById={clubs} leaguesById={leagues} direction="down" />
                </div>

                <section className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-blue-300">
                    <Activity size={16} aria-hidden="true" />
                    Observable season performers
                  </h3>
                  {story.performers.length > 0 ? (
                    <ol className="mt-3 space-y-3">
                      {story.performers.map((player, index) => (
                        <li key={player.playerId} className="flex items-start gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-xs font-semibold text-blue-300">
                            {index + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                              <div className="min-w-0 [overflow-wrap:anywhere]">
                                {onOpenPlayer && players[player.playerId] ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      close();
                                      onOpenPlayer(player.playerId);
                                    }}
                                    className="text-left text-sm font-medium text-zinc-100 underline-offset-4 transition hover:text-blue-200 hover:underline focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-300"
                                  >
                                    {playerName(players, retiredPlayers, player)}
                                  </button>
                                ) : (
                                  <p className="text-sm font-medium text-zinc-100">
                                    {playerName(players, retiredPlayers, player)}
                                  </p>
                                )}
                                <p className="text-meta text-quiet">
                                  {player.position} · {player.status} · {dossierMarketValue(player.age, false, player.marketValue)}
                                </p>
                              </div>
                              <span className="shrink-0 text-sm font-semibold text-blue-200">
                                {player.performance?.averageRating.toFixed(1)}
                              </span>
                            </div>
                            <p className="mt-1 text-meta text-quiet">
                              {player.performance?.appearances} apps · {player.performance?.starts} starts · {player.performance?.goals} goals · {player.performance?.assists} assists
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-3 text-meta text-quiet">
                      No player has three explicit appearances in this archived season.
                    </p>
                  )}
                </section>
              </>
            ) : (
              <div className="mt-8 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/50 p-6 text-center">
                <History className="mx-auto text-zinc-600" size={28} aria-hidden="true" />
                <h3 className="mt-3 text-sm font-semibold text-zinc-200">The archive starts after season one</h3>
                <p className="mt-2 text-meta text-quiet">
                  You are in season {currentSeason}. Final tables, movements, managers, and explicit performances will be sealed here at rollover.
                </p>
              </div>
            )}
          </div>
        </section>
        </>
      )}
    </>
  );
}
