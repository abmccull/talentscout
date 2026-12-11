"use client";

import { useMemo, useState } from "react";
import { Trophy, Users, Flame, Award, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { GameState, TournamentEvent } from "@/engine/core/types";
import type { TournamentRoundName } from "@/engine/youth/tournamentBrackets";

interface TournamentBracketPanelProps {
  gameState: GameState;
  onSelectPlayer: (playerId: string) => void;
  compact?: boolean;
}

const ROUND_ORDER: TournamentRoundName[] = ["group", "quarterfinal", "semifinal", "final", "completed"];

const ROUND_LABELS: Record<TournamentRoundName, string> = {
  group: "Group Stage",
  quarterfinal: "Quarterfinals",
  semifinal: "Semifinals",
  final: "Final",
  completed: "Completed",
};

export function TournamentBracketPanel({
  gameState,
  onSelectPlayer,
  compact = false,
}: TournamentBracketPanelProps) {
  const tournamentsWithBrackets = useMemo(() => {
    return Object.values(gameState.youthTournaments ?? {})
      .filter((t): t is TournamentEvent & { bracket: NonNullable<TournamentEvent["bracket"]> } =>
        Boolean(t.discovered && t.bracket && t.season === gameState.currentSeason),
      )
      .sort((a, b) => {
        const aActive = a.bracket.currentRound !== "completed" ? 0 : 1;
        const bActive = b.bracket.currentRound !== "completed" ? 0 : 1;
        return aActive - bActive || b.startWeek - a.startWeek;
      });
  }, [gameState.youthTournaments, gameState.currentSeason]);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (tournamentsWithBrackets.length === 0) return null;

  const active =
    tournamentsWithBrackets.find((t) => t.id === selectedId)
    ?? tournamentsWithBrackets[0];
  const bracket = active.bracket;

  const attendingRivals = bracket.attendingRivalIds
    .map((id) => gameState.rivalScouts[id]?.name)
    .filter((name): name is string => Boolean(name));

  const latestRounds = (["final", "semifinal", "quarterfinal", "group"] as const).filter(
    (round) => bracket.matches.some((m) => m.round === round),
  );
  const visibleRounds = compact ? latestRounds.slice(0, 2) : latestRounds;

  return (
    <Card
      data-testid="tournament-bracket-panel"
      className="border-[var(--border)] bg-[var(--surface)]"
    >
      <CardHeader className="border-b border-[var(--border)] pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="dossier-eyebrow flex items-center gap-1.5 text-amber-300">
              <Trophy size={13} aria-hidden="true" />
              Showcase Tournament Bracket
            </p>
            <CardTitle className="mt-1 font-editorial text-xl text-white">
              {active.name}
            </CardTitle>
            <p className="mt-0.5 text-xs text-zinc-400">
              Weeks {active.startWeek}–{active.endWeek} · <span className="capitalize">{active.country}</span> ·{" "}
              <span className="capitalize">{active.prestige}</span> prestige
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={
                bracket.currentRound === "completed"
                  ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
                  : "border-amber-400/40 bg-amber-500/10 text-amber-200"
              }
            >
              {ROUND_LABELS[bracket.currentRound]}
            </Badge>
            {attendingRivals.length > 0 && (
              <Badge
                variant="outline"
                className="border-rose-400/30 bg-rose-500/10 text-rose-200"
                title={`Rival scouts attending: ${attendingRivals.join(", ")}`}
              >
                <Users size={11} className="mr-1" aria-hidden="true" />
                {attendingRivals.length} rival{attendingRivals.length === 1 ? "" : "s"} pitch-side
              </Badge>
            )}
          </div>
        </div>

        {tournamentsWithBrackets.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Active showcase tournaments">
            {tournamentsWithBrackets.slice(0, 5).map((t) => (
              <Button
                key={t.id}
                type="button"
                size="sm"
                variant={t.id === active.id ? "default" : "outline"}
                onClick={() => setSelectedId(t.id)}
                className="h-8 text-xs"
              >
                {t.name}
              </Button>
            ))}
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {/* Round progress pills */}
        <ol className="flex flex-wrap items-center gap-1.5 text-[11px]" aria-label="Tournament stages">
          {ROUND_ORDER.slice(0, 4).map((stage) => {
            const stageIdx = ROUND_ORDER.indexOf(stage);
            const curIdx = ROUND_ORDER.indexOf(bracket.currentRound);
            const done = curIdx > stageIdx || bracket.currentRound === "completed";
            const current = curIdx === stageIdx;
            return (
              <li
                key={stage}
                className={`rounded border px-2 py-0.5 font-medium ${
                  done
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : current
                      ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                      : "border-zinc-700 bg-zinc-950/50 text-zinc-300"
                }`}
              >
                {ROUND_LABELS[stage]}
              </li>
            );
          })}
        </ol>

        {bracket.championTeamName && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2.5">
            <div className="flex items-center gap-2 text-xs text-emerald-100">
              <Award size={15} className="shrink-0 text-emerald-300" aria-hidden="true" />
              <span>
                Champions: <strong className="font-semibold text-white">{bracket.championTeamName}</strong>
                {bracket.mvpPlayerName && (
                  <>
                    {" · "}MVP: <strong className="font-semibold text-amber-200">{bracket.mvpPlayerName}</strong>
                  </>
                )}
              </span>
            </div>
            {bracket.mvpPlayerId && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onSelectPlayer(bracket.mvpPlayerId!)}
                className="h-8 border-emerald-400/40 text-xs text-emerald-200 hover:bg-emerald-500/20"
              >
                Open MVP dossier
                <ChevronRight size={13} className="ml-1" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)]">
          {/* Match results by round */}
          <div className="space-y-3">
            {visibleRounds.map((round) => {
              const roundMatches = bracket.matches.filter((m) => m.round === round);
              return (
                <div key={round} className="space-y-1.5">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {ROUND_LABELS[round]}
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {roundMatches.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-md border border-white/10 bg-zinc-950/60 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={m.winnerTeamId === m.homeTeamId ? "font-semibold text-white" : "text-zinc-400"}>
                            {m.homeTeamName}
                          </span>
                          <span className="font-mono font-bold text-white">{m.homeScore}</span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span className={m.winnerTeamId === m.awayTeamId ? "font-semibold text-white" : "text-zinc-400"}>
                            {m.awayTeamName}
                          </span>
                          <span className="font-mono font-bold text-white">{m.awayScore}</span>
                        </div>
                        {m.standoutPlayerId && m.standoutPlayerName && (
                          <button
                            type="button"
                            onClick={() => onSelectPlayer(m.standoutPlayerId!)}
                            className="mt-1.5 flex w-full items-center justify-between border-t border-white/10 pt-1.5 text-left text-[11px] text-amber-200 hover:text-amber-100"
                          >
                            <span className="truncate">
                              <Flame size={11} className="mr-1 inline" aria-hidden="true" />
                              {m.standoutPlayerName}
                            </span>
                            <span className="shrink-0 font-mono text-zinc-300">{m.standoutRating.toFixed(1)}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Golden Boot & Breakout Standouts */}
          <div className="space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Golden Boot &amp; Standouts
            </h4>
            {bracket.goldenBoot.length === 0 ? (
              <p className="text-xs text-zinc-400">First round fixtures are underway.</p>
            ) : (
              <div className="space-y-1.5">
                {bracket.goldenBoot.slice(0, compact ? 4 : 6).map((row, idx) => (
                  <button
                    key={row.playerId}
                    type="button"
                    onClick={() => onSelectPlayer(row.playerId)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-white/10 bg-zinc-950/60 px-3 py-2 text-left transition hover:border-amber-400/40 hover:bg-amber-400/5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">
                        {idx + 1}. {row.playerName}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {row.position} · Age {row.age} · {row.teamName}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-xs font-bold text-amber-300">
                        {row.goals}G
                      </p>
                      <p className="font-mono text-[10px] text-zinc-400">
                        {row.avgRating.toFixed(1)} avg
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
            {attendingRivals.length > 0 && (
              <p className="pt-1 text-[11px] leading-relaxed text-zinc-400">
                Rivals watching: <span className="text-zinc-200">{attendingRivals.join(", ")}</span>. Standout performances push market exposure up rapidly.
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
