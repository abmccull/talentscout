"use client";

import { useEffect, useState, useRef, useMemo } from "react";
import { useGameStore } from "@/stores/gameStore";
import { GameLayout } from "./GameLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Eye, Plus, X, ChevronRight, Trophy, ChevronDown, BarChart3, Binoculars } from "lucide-react";
import { checkRivalPresence } from "@/engine/rivals";
import { Tooltip } from "@/components/ui/tooltip";
import { passageClock } from "@/engine/match/officialPassages";
import { PitchCanvas } from "./match/PitchCanvas";
import { Commentary } from "./match/Commentary";
import { BackingMatchBrief } from "./calendar/BackingWatchMatchBrief";
import { PlayerAvatar } from "@/components/game/PlayerAvatar";
import { useAudio } from "@/lib/audio/useAudio";
import { ScreenBackground } from "@/components/ui/screen-background";
import { useTranslations } from "next-intl";
import { LENS_KEYS, LENS_VISUAL } from "@/components/game/observation/lensVisual";

// ---------------------------------------------------------------------------
// Local types
// ---------------------------------------------------------------------------

type FocusLens = "technical" | "physical" | "mental" | "tactical" | "general";

const LENS_COLORS: Record<FocusLens, string> = {
  technical: LENS_VISUAL.technical.className,
  physical: LENS_VISUAL.physical.className,
  mental: LENS_VISUAL.mental.className,
  tactical: LENS_VISUAL.tactical.className,
  general: LENS_VISUAL.general.className,
};

// ---------------------------------------------------------------------------
// MatchScreen
// ---------------------------------------------------------------------------

export function MatchScreen() {
  const {
    gameState,
    activeMatch,
    advancePhase,
    setFocus,
    endMatch,
    getPlayer,
    getClub,
  } = useGameStore();

  const { playSFX } = useAudio();
  const t = useTranslations("match");
  const [showPlayerPicker, setShowPlayerPicker] = useState(false);
  // Track which player was clicked on the canvas (used to open focus picker)
  const [canvasClickedPlayerId, setCanvasClickedPlayerId] = useState<string | null>(null);
  // Collapsed state for the phase description on small screens
  const [descExpanded, setDescExpanded] = useState(true);
  // Track previous goal count to detect new goals
  const prevGoalCountRef = useRef(0);
  // Track previous shot count to detect shots (for crowd-miss SFX)
  const prevShotCountRef = useRef(0);
  // Play whistle on match start (once)
  const whistlePlayed = useRef(false);
  // Match stats bar collapsed state
  const [showStats, setShowStats] = useState(true);

  // Compute isComplete before any early return (Rules of Hooks — optional chaining
  // makes this safe when activeMatch is null).
  const isComplete =
    activeMatch != null &&
    activeMatch.currentPhase >= activeMatch.phases.length;

  // Expand description whenever phase changes
  useEffect(() => {
    setDescExpanded(true);
  }, [activeMatch?.currentPhase]);

  // Play kick-off whistle once when the match screen mounts
  useEffect(() => {
    if (activeMatch && !whistlePlayed.current) {
      whistlePlayed.current = true;
      playSFX("whistle");
    }
  }, [activeMatch, playSFX]);

  // Navigate to MatchSummaryScreen when all phases are done.
  useEffect(() => {
    if (isComplete) {
      playSFX("season-end-whistle");
      endMatch();
    }
  }, [isComplete, endMatch, playSFX]);

  // Compute running match totals before the guard clause so the useEffect
  // hooks that depend on them can be called unconditionally (Rules of Hooks).
  const visibleEvents = useMemo(() =>
    activeMatch?.phases.slice(0, activeMatch.currentPhase + 1).flatMap((phase) => phase.events) ?? [],
  [activeMatch]);
  const totalGoals = visibleEvents.filter((event) => event.type === "goal").length;
  // Goals already trigger their own crowd reaction.
  const totalShots = visibleEvents.filter((event) => event.type === "shot").length;

  // Play crowd reaction SFX when goals/shots change.
  useEffect(() => {
    if (totalGoals > prevGoalCountRef.current) {
      playSFX("crowd-goal");
    }
    prevGoalCountRef.current = totalGoals;
  }, [totalGoals, playSFX]);

  useEffect(() => {
    if (totalShots > prevShotCountRef.current) {
      playSFX("crowd-miss");
    }
    prevShotCountRef.current = totalShots;
  }, [totalShots, playSFX]);

  // ── Guard clauses (all hooks called above) ──────────────────────────────

  if (!gameState || !activeMatch) return null;

  const fixture = gameState.fixtures[activeMatch.fixtureId];
  if (!fixture) return null;

  if (isComplete) return null;

  // ── Derived data ────────────────────────────────────────────────────────

  const homeClub = getClub(fixture.homeClubId);
  const awayClub = getClub(fixture.awayClubId);
  const currentPhase = activeMatch.phases[activeMatch.currentPhase];
  const officialPassage = currentPhase?.endMinute !== undefined;
  const isLastPhase = activeMatch.currentPhase >= activeMatch.phases.length - 1;

  // Running score from all phases up to and including current
  const homeGoals = visibleEvents.filter((event) => event.type === "goal" && (event.fixtureSide ? event.fixtureSide === "home" : getPlayer(event.playerId)?.clubId === fixture.homeClubId)).length;
  const awayGoals = totalGoals - homeGoals;

  const allInvolvedPlayerIds = currentPhase
    ? [...new Set(currentPhase.involvedPlayerIds)]
    : [];
  const focusedIds = new Set(activeMatch.focusSelections.map((f) => f.playerId));

  const availableToFocus = allInvolvedPlayerIds.filter(
    (id) => !focusedIds.has(id) && activeMatch.focusSelections.length < 3,
  );

  const handleAddFocus = (playerId: string) => {
    setFocus(playerId, "general");
    playSFX("camera-shutter");
    setShowPlayerPicker(false);
    setCanvasClickedPlayerId(null);
  };

  // When a player dot is clicked on the canvas, treat it like opening the
  // focus picker pre-selected to that player — if they are available to focus.
  const handleCanvasPlayerClick = (playerId: string) => {
    if (activeMatch.focusSelections.length >= 3) return;
    if (focusedIds.has(playerId)) return; // already focused
    if (!currentPhase?.involvedPlayerIds.includes(playerId)) return;
    setCanvasClickedPlayerId(playerId);
    setShowPlayerPicker(true);
  };

  // Show the lineup at the start of this passage; substitutions and cards
  // witnessed during the passage take effect on the next pitch view.
  const homeStart = activeMatch.homeStarterIds ?? homeClub?.playerIds ?? [];
  const awayStart = activeMatch.awayStarterIds ?? awayClub?.playerIds ?? [];
  const onPitch = new Set([...homeStart, ...awayStart]);
  for (const phase of activeMatch.phases.slice(0, activeMatch.currentPhase)) {
    for (const event of phase.events) {
      if (event.type === "substitution" || event.card?.type === "red") onPitch.delete(event.playerId);
      if (event.substituteId) onPitch.add(event.substituteId);
    }
  }
  const pitchPlayers = [...onPitch].flatMap((id) => {
    const p = getPlayer(id);
    return p ? [{ id, name: p.firstName + " " + p.lastName, position: activeMatch.matchPositions?.[id] ?? p.position, clubId: p.clubId }] : [];
  });
  const homePlayers = pitchPlayers.filter((p) => p.clubId === fixture.homeClubId);
  const awayPlayers = pitchPlayers.filter((p) => p.clubId === fixture.awayClubId);
  const playerMap: Record<string, { firstName: string; lastName: string; clubId: string }> = {};
  const clubMap: Record<string, { name: string }> = {};
  const seen = new Set([...onPitch, ...visibleEvents.map((e) => e.playerId)]);
  const homePlayerIdSet = new Set<string>();
  for (const id of seen) {
    const p = getPlayer(id);
    if (!p) continue;
    playerMap[id] = { firstName: p.firstName, lastName: p.lastName, clubId: p.clubId };
    if (p.clubId === fixture.homeClubId) homePlayerIdSet.add(id);
  }

  if (homeClub) clubMap[homeClub.id] = { name: homeClub.name };
  if (awayClub) clubMap[awayClub.id] = { name: awayClub.name };

  // The first focused player id — shown as the pulsing emerald ring on canvas
  const primaryFocusedId = activeMatch.focusSelections[0]?.playerId;

  // Weather string from fixture (may be undefined)
  const weather = activeMatch.officialResult?.weather ?? fixture.weather;

  // ── Match stats (derived from accumulated events) ─────────────────────
  const matchStats = (() => {
    let homePoss = 0, awayPoss = 0;
    let homeShots = 0, awayShots = 0;
    let homeCards = 0, awayCards = 0;
    let homeFouls = 0, awayFouls = 0;
    for (let pi = 0; pi <= activeMatch.currentPhase && pi < activeMatch.phases.length; pi++) {
      for (const ev of activeMatch.phases[pi].events) {
        const isHomePlayer = ev.fixtureSide ? ev.fixtureSide === "home" : homePlayerIdSet.has(ev.playerId);
        if (ev.type === "pass" || ev.type === "positioning") {
          if (isHomePlayer) homePoss++; else awayPoss++;
        }
        if (ev.type === "shot" || ev.type === "goal") {
          if (isHomePlayer) homeShots++; else awayShots++;
        }
        if (ev.card) {
          if (isHomePlayer) homeCards++; else awayCards++;
        }
        if (ev.type === "foul") {
          if (isHomePlayer) homeFouls++; else awayFouls++;
        }
      }
    }
    const totalPoss = homePoss + awayPoss || 1;
    return {
      homePossession: Math.round((homePoss / totalPoss) * 100),
      awayPossession: Math.round((awayPoss / totalPoss) * 100),
      homeShots,
      awayShots,
      homeFouls, awayFouls, homeCards, awayCards,
    };
  })();

  // ── Rival presence (F8) ──────────────────────────────────────────────────
  const rivalsPresent = checkRivalPresence(gameState, activeMatch.fixtureId);

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <GameLayout>
      <div className="relative flex h-full flex-col">
        <ScreenBackground src="/images/backgrounds/match-atmosphere.png" opacity={0.85} />

        {/* relative z-10 ensures content renders above the ScreenBackground overlay */}
        <div className="relative z-10 flex flex-1 flex-col min-h-0">

        {/* ── Rival presence banner (F8) ───────────────────────────────── */}
        {rivalsPresent.length > 0 && (
          <div className="border-b border-amber-500/30 bg-amber-500/5 px-4 py-2 shrink-0">
            <div className="flex items-center gap-2">
              <Binoculars size={14} className="text-amber-400" />
              <span className="text-xs text-amber-400 font-medium">
                Rival scout{rivalsPresent.length > 1 ? "s" : ""} in attendance:
              </span>
              <span className="text-xs text-zinc-300">
                {rivalsPresent.map((r) => r.name).join(", ")}
              </span>
            </div>
          </div>
        )}

        {/* ── Top scoreboard bar ──────────────────────────────────────────── */}
        <div className="border-b border-[#27272a] bg-[#0c0c0c] px-4 py-2.5 shrink-0" data-tutorial-id="match-scoreboard">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <span className="text-base font-bold">{homeClub?.shortName ?? "HOME"}</span>
              <span className="text-xl font-bold tabular-nums">
                {homeGoals} – {awayGoals}
              </span>
              <span className="text-base font-bold">{awayClub?.shortName ?? "AWAY"}</span>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="tabular-nums text-xs">
                {currentPhase ? passageClock(currentPhase) : "FT"}
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {activeMatch.currentPhase + 1} / {activeMatch.phases.length}
              </Badge>
            </div>
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {homeClub?.name} vs {awayClub?.name}
            {weather && weather !== "clear" && weather !== "cloudy" && (
              <span className="ml-2 text-zinc-600 capitalize">· {weather}</span>
            )}
          </div>

          {/* Momentum indicator */}
          {currentPhase?.momentum && (
            <MomentumBar
              home={currentPhase.momentum.home}
              away={currentPhase.momentum.away}
              homeLabel={homeClub?.shortName ?? "HOME"}
              awayLabel={awayClub?.shortName ?? "AWAY"}
            />
          )}
        </div>

        {/* ── Match stats bar (collapsible) ─────────────────────────────── */}
        <div className="shrink-0 border-b border-[#27272a] bg-[#0a0a0a]">
          <button
            onClick={() => setShowStats((v) => !v)}
            className="flex w-full items-center justify-center gap-1.5 px-4 py-1 text-[10px] text-zinc-600 hover:text-zinc-400 transition"
            aria-expanded={showStats}
            aria-label="Toggle match stats"
          >
            <BarChart3 size={10} aria-hidden="true" />
            {t("stats")}
            <ChevronDown
              size={10}
              className={`transition-transform ${showStats ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
          {showStats && (
            <div className="px-4 pb-2 flex items-center justify-center gap-6 text-[11px]">
              {!officialPassage && (
                <div className="flex items-center gap-2">
                  <span className="text-zinc-400 tabular-nums">{matchStats.homePossession}%</span>
                  <div className="w-20 h-1.5 bg-[#27272a] rounded-full overflow-hidden flex">
                    <div className="bg-white/60 h-full rounded-full" style={{ width: `${matchStats.homePossession}%` }} />
                  </div>
                  <span className="text-zinc-600 tabular-nums">{matchStats.awayPossession}%</span>
                  <span className="text-zinc-700 text-[9px]">{t("possession")}</span>
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-400 tabular-nums">{matchStats.homeShots}</span>
                <span className="text-zinc-400">-</span>
                <span className="text-zinc-300 tabular-nums">{matchStats.awayShots}</span>
                <span className="text-zinc-400 text-[11px]">{t("shots")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-400 tabular-nums">{officialPassage ? matchStats.homeCards : matchStats.homeFouls}</span>
                <span className="text-zinc-400">-</span>
                <span className="text-zinc-300 tabular-nums">{officialPassage ? matchStats.awayCards : matchStats.awayFouls}</span>
                <span className="text-zinc-400 text-[11px]">{officialPassage ? t("cards") : t("fouls")}</span>
              </div>
            </div>
          )}
        </div>

        {/* ── Main body ───────────────────────────────────────────────────── */}
        <div
          className="flex flex-1 overflow-hidden"
          data-tutorial-id="match-phases"
        >
          {/* ── Left: Pitch + Commentary (60%) ──────────────────────────── */}
          <div className="flex flex-col flex-1 min-w-0 overflow-hidden">

            {/* Phase description banner (collapsible) */}
            {currentPhase && (
              <div className="shrink-0 border-b border-[#27272a] bg-[#0f0f0f] px-4 py-2" data-tutorial-id="match-phase-desc">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant="secondary" className="shrink-0 text-[10px]">
                      {officialPassage ? t("recordedPassage") : t(`phaseTypes.${currentPhase.type}`)}
                    </Badge>
                    {descExpanded && (
                      <p className="text-xs text-zinc-400 leading-snug truncate">
                        {currentPhase.description}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => setDescExpanded((v) => !v)}
                    className="shrink-0 text-zinc-600 hover:text-zinc-400 transition"
                    aria-label={descExpanded ? "Collapse phase description" : "Expand phase description"}
                  >
                    <ChevronDown
                      size={14}
                      className={`transition-transform ${descExpanded ? "rotate-180" : "rotate-0"}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>
            )}

            {/* Split: pitch canvas (top) + commentary panel (bottom) */}
            <div className="flex-1 overflow-hidden flex flex-col">

              {/* Pitch canvas — takes ~55% of the remaining height */}
              <div
                className="shrink-0 bg-[#0a0a0a]"
                style={{ height: "55%" }}
                aria-label="Pitch view"
                data-tutorial-id="match-pitch"
              >
                {currentPhase ? (
                  <PitchCanvas
                    phase={currentPhase}
                    homeTeamName={homeClub?.name ?? "Home"}
                    awayTeamName={awayClub?.name ?? "Away"}
                    homePlayers={homePlayers}
                    awayPlayers={awayPlayers}
                    focusedPlayerId={primaryFocusedId}
                    weather={weather}
                    onPlayerClick={handleCanvasPlayerClick}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-zinc-700 text-sm">
                    {t("awaitingPhase")}
                  </div>
                )}
              </div>

              {/* Commentary panel — scrollable, takes remaining height */}
              <div
                className="flex-1 min-h-0 overflow-hidden border-t border-[#27272a] bg-[#0c0c0c] flex flex-col"
                data-tutorial-id="match-commentary"
              >
                <div className="shrink-0 px-4 pt-2.5 pb-1.5">
                  <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-600">
                    {t("commentary")}
                  </h3>
                </div>
                <div className="flex-1 min-h-0 px-4 pb-3 overflow-hidden">
                  {currentPhase ? (
                    <Commentary
                      events={currentPhase.events}
                      recorded={officialPassage}
                      players={playerMap}
                      clubs={clubMap}
                      focusedPlayerIds={focusedIds}
                      weather={weather}
                      homeGoals={homeGoals}
                      awayGoals={awayGoals}
                      homePlayerIds={homePlayerIdSet}
                      momentum={
                        currentPhase.momentum
                          ? Math.round((currentPhase.momentum.home + currentPhase.momentum.away) / 2)
                          : 50
                      }
                      prevMomentum={(() => {
                        const prev = activeMatch.currentPhase > 0
                          ? activeMatch.phases[activeMatch.currentPhase - 1]?.momentum
                          : undefined;
                        return prev
                          ? Math.round((prev.home + prev.away) / 2)
                          : 50;
                      })()}
                    />
                  ) : (
                    <p className="text-xs text-zinc-600 py-4 text-center">{t("noEvents")}</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ── Right sidebar: Focus panel (40%) ─────────────────────────── */}
          <div className="w-72 shrink-0 border-l border-[#27272a] bg-[#0c0c0c] flex flex-col overflow-hidden" data-tutorial-id="match-focus-panel">

            {/* Focus players section */}
            <div className="flex-1 overflow-y-auto p-4">
              <div className="mb-3 flex items-center justify-between">
                <Tooltip
                  content={t("lensTooltips.general")}
                  side="left"
                >
                  <h3 className="text-sm font-semibold">
                    <Eye size={14} className="mr-2 inline-block text-emerald-500" aria-hidden="true" />
                    {t("focusPlayers")}
                  </h3>
                </Tooltip>
                <span className="text-xs text-zinc-500">
                  {activeMatch.focusSelections.length}/3
                </span>
              </div>

              {/* Active focus selections */}
              <BackingMatchBrief state={gameState} fixtureId={fixture.id} onPitch={onPitch} focused={focusedIds}
                declaredLineups={!!activeMatch.homeStarterIds && !!activeMatch.awayStarterIds} focus={handleAddFocus} />
              <div className="space-y-2">
                {activeMatch.focusSelections.map((fs) => {
                  const player = getPlayer(fs.playerId);
                  return (
                    <div
                      key={fs.playerId}
                      className="rounded-md border border-emerald-500/20 bg-emerald-500/5 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <PlayerAvatar
                            playerId={fs.playerId}
                            nationality={player?.nationality}
                            size={48}
                          />
                          <div>
                            <p className="text-sm font-medium">
                              {player
                                ? `${player.firstName} ${player.lastName}`
                                : "Unknown"}
                            </p>
                            <p className="text-xs text-zinc-500">{activeMatch.matchPositions?.[fs.playerId] ?? player?.position}</p>
                          </div>
                        </div>
                        <span className="text-xs text-zinc-500">{fs.phases.length} ph</span>
                      </div>
                      <Tooltip
                        content={t(`lensTooltips.${fs.lens}`)}
                        side="left"
                      >
                        <select
                          value={fs.lens}
                          onChange={(e) =>
                            setFocus(fs.playerId, e.target.value as FocusLens)
                          }
                          className={`w-full rounded bg-[#0a0a0a] border border-[#27272a] px-2 py-1 text-xs ${
                            LENS_COLORS[fs.lens as FocusLens]
                          } focus:outline-none focus:ring-1 focus:ring-emerald-500`}
                          aria-label={`Focus lens for ${player?.firstName ?? "player"}`}
                          data-tutorial-id="match-focus-lens"
                        >
                          {LENS_KEYS.map((lens) => (
                            <option key={lens} value={lens}>
                              {t(`lenses.${lens}`)}
                            </option>
                          ))}
                        </select>
                      </Tooltip>
                    </div>
                  );
                })}
              </div>

              {/* Add focus player UI */}
              {activeMatch.focusSelections.length < 3 && currentPhase && (
                <div className="mt-3">
                  {showPlayerPicker ? (
                    <div className="rounded-md border border-[#27272a] bg-[#141414] p-2">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-medium text-zinc-400">
                          {canvasClickedPlayerId
                            ? t("addThisPlayer")
                            : t("selectPlayer")}
                        </span>
                        <button
                          onClick={() => {
                            setShowPlayerPicker(false);
                            setCanvasClickedPlayerId(null);
                          }}
                          className="text-zinc-500 hover:text-white transition"
                          aria-label="Close player picker"
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </div>
                      {availableToFocus.length === 0 ? (
                        <p className="text-xs text-zinc-500">
                          {t("allFocused")}
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {/* If canvas click pre-selected a player, show them first */}
                          {(canvasClickedPlayerId
                            ? [
                                canvasClickedPlayerId,
                                ...availableToFocus.filter(
                                  (id) => id !== canvasClickedPlayerId,
                                ),
                              ]
                            : availableToFocus
                          )
                            .filter((id) => availableToFocus.includes(id))
                            .map((id) => {
                              const p = getPlayer(id);
                              const isPreSelected = id === canvasClickedPlayerId;
                              return (
                                <button
                                  key={id}
                                  onClick={() => handleAddFocus(id)}
                                  className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition ${
                                    isPreSelected
                                      ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30"
                                      : "hover:bg-[#27272a] text-zinc-300"
                                  }`}
                                >
                                  <span>
                                    {p
                                      ? `${p.firstName} ${p.lastName}`
                                      : id}
                                  </span>
                                  <span className="text-zinc-500">{activeMatch.matchPositions?.[id] ?? p?.position}</span>
                                </button>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      onClick={() => {
                        setCanvasClickedPlayerId(null);
                        setShowPlayerPicker(true);
                      }}
                    >
                      <Plus size={14} className="mr-1" aria-hidden="true" />
                      {t("addFocusPlayer")}
                    </Button>
                  )}
                </div>
              )}

              {/* Involved players legend */}
              {currentPhase && allInvolvedPlayerIds.length > 0 && (
                <div className="mt-4 border-t border-[#27272a] pt-3" data-tutorial-id="match-involved-players">
                  <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-600">
                    {t("involvedThisPhase")}
                  </h4>
                  <div className="space-y-1">
                    {allInvolvedPlayerIds.map((id) => {
                      const p = getPlayer(id);
                      const isFocusedPlayer = focusedIds.has(id);
                      const isHome = homeClub?.playerIds?.includes(id) ?? false;
                      return (
                        <div
                          key={id}
                          className={`flex items-center justify-between text-xs px-1.5 py-0.5 rounded ${
                            isFocusedPlayer ? "text-emerald-400" : "text-zinc-400"
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            {/* Team colour dot */}
                            <span
                              className={`inline-block w-1.5 h-1.5 rounded-full ${
                                isHome ? "bg-white" : "bg-[#8b2252]"
                              }`}
                              aria-hidden="true"
                            />
                            {p ? `${p.firstName} ${p.lastName}` : id}
                          </span>
                          <span className="text-zinc-600">{activeMatch.matchPositions?.[id] ?? p?.position}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Advance / end match buttons — pinned to bottom */}
            <div className="shrink-0 border-t border-[#27272a] p-4 space-y-2" data-tutorial-id="match-advance-btn">
              {isLastPhase ? (
                <Button className="w-full" onClick={endMatch}>
                  <Trophy size={14} className="mr-2" aria-hidden="true" />
                  {t("endMatch")}
                </Button>
              ) : (
                <Button className="w-full" onClick={() => {
                  advancePhase();
                  // Play crowd chant occasionally during attacking phases
                  const next = activeMatch.phases[activeMatch.currentPhase + 1];
                  if (next && (next.type === "counterAttack" || next.type === "setpiece")) {
                    playSFX("crowd-chant");
                  }
                }}>
                  <ChevronRight size={14} className="mr-2" aria-hidden="true" />
                  {t("nextPhase")}
                </Button>
              )}
            </div>
          </div>
        </div>

        </div>{/* close relative z-10 wrapper */}
      </div>
    </GameLayout>
  );
}

// ---------------------------------------------------------------------------
// Momentum Bar — visual indicator of match flow
// ---------------------------------------------------------------------------

function momentumColor(value: number): string {
  if (value >= 70) return "bg-emerald-500";
  if (value >= 55) return "bg-emerald-700";
  if (value <= 30) return "bg-red-500";
  if (value <= 45) return "bg-red-700";
  return "bg-zinc-500";
}

function MomentumBar({
  home,
  away,
  homeLabel,
  awayLabel,
}: {
  home: number;
  away: number;
  homeLabel: string;
  awayLabel: string;
}) {
  const total = home + away || 1;
  const homePercent = Math.round((home / total) * 100);

  return (
    <div className="mt-2">
      <div className="mb-1 flex items-center justify-between text-[10px] text-zinc-500 uppercase tracking-wider">
        <span>
          {homeLabel}{" "}
          <span className={home > 70 ? "text-emerald-400" : home < 30 ? "text-red-400" : ""}>
            {home}
          </span>
        </span>
        <span className="text-zinc-600">Momentum</span>
        <span>
          <span className={away > 70 ? "text-emerald-400" : away < 30 ? "text-red-400" : ""}>
            {away}
          </span>{" "}
          {awayLabel}
        </span>
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#1a1a1a]">
        <div
          className={`transition-all duration-500 ${momentumColor(home)}`}
          style={{ width: `${homePercent}%` }}
        />
        <div
          className={`transition-all duration-500 ${momentumColor(away)}`}
          style={{ width: `${100 - homePercent}%` }}
        />
      </div>
    </div>
  );
}
