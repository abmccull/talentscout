"use client";

import { ClubCrest } from "@/components/game/ClubCrest";
import { Button } from "@/components/ui/button";
import { weeklyCasePlayer } from "@/engine/reports/namedCaseFacts";
import { PersonalStandingHistory } from "../career/PersonalStandingHistory";
import { GameLayout } from "@/components/game/GameLayout";
import { SeasonTimeline } from "@/components/game/SeasonTimeline";
import { ScoutAvatar } from "@/components/game/ScoutAvatar";
import CareerEraThread from "@/components/game/workspace/CareerEraThread";
import { YouthActiveCaseBoard } from "@/components/game/workspace/desk/YouthActiveCaseBoard";
import { PlacementAftercare } from "@/components/game/youth/PlacementAftercare";
import { TournamentBracketPanel } from "@/components/game/youth/TournamentBracketPanel";
import { WorldShockBanner } from "@/components/game/world/WorldShockBanner";
import type { GameState } from "@/engine/core/types";
import { isYouthFirstHour } from "@/lib/youthFirstHour";
import { useGameStore } from "@/stores/gameStore";
import { DashboardCommandCenter } from "./DashboardCommandCenter";
import { LastFiledCaseLink } from "./LastFiledCaseLink";
import { AgencyWeekBook } from "./AgencyWeekBook";
import { MandateDeskNotice } from "../calendar/GoalkeeperMandatePanel";
import { ReserveDeadlineEntry } from "../agency/ProspectBackingEntry";
import type { DashboardActionTarget } from "./dashboardPriorityModel";
import type { DashboardPriorityItem } from "./dashboardPriorityModel";
import { getYouthDeskRepresentedObjectiveKey, type DashboardWorkspaceModel } from "./dashboardWorkspaceModel";
import type {
  DashboardCareerEra,
  DashboardSetScreen,
  DashboardYouthActionModel,
  DashboardYouthDeskAction,
  DashboardYouthDeskStakes,
} from "./types";

interface YouthDeskDashboardProps {
  gameState: GameState;
  scout: GameState["scout"];
  currentWeek: number;
  currentSeason: number;
  seasonLength: number;
  phaseBadgeClassName: string;
  phaseLabel: string;
  scheduledSlots: number;
  youthDeskAction: DashboardYouthDeskAction;
  activeCaseModel: DashboardYouthActionModel;
  currentCareerEra?: DashboardCareerEra;
  dashboardWorkspace: DashboardWorkspaceModel | null;
  onDashboardAction: (target: DashboardActionTarget) => void;
  onMarkReviewed: (item: DashboardPriorityItem) => void;
  onSnooze: (item: DashboardPriorityItem) => void;
  onTogglePin: (item: DashboardPriorityItem) => void;
  onDismiss: (item: DashboardPriorityItem) => void;
  onDismissInsight: (insightId: string, fingerprint?: string) => void;
  onPrimaryAction: () => void;
  setScreen: DashboardSetScreen;
  selectPlayer: (playerId: string) => void;
  stakes?: DashboardYouthDeskStakes;
}

export function YouthDeskDashboard({
  gameState,
  scout,
  currentWeek,
  currentSeason,
  seasonLength,
  phaseBadgeClassName,
  phaseLabel,
  scheduledSlots,
  youthDeskAction,
  activeCaseModel,
  currentCareerEra,
  dashboardWorkspace,
  onDashboardAction,
  onMarkReviewed,
  onSnooze,
  onTogglePin,
  onDismiss,
  onDismissInsight,
  onPrimaryAction,
  setScreen,
  selectPlayer,
  stakes,
}: YouthDeskDashboardProps) {
  const club = scout.currentClubId ? gameState.clubs[scout.currentClubId] : undefined;
  const firstHour = isYouthFirstHour(gameState);
  const casePlayerId = activeCaseModel.playerId ?? (firstHour ? gameState.openingCase?.playerId : undefined);
  const casePlayer = casePlayerId ? weeklyCasePlayer(gameState, { screen: "playerProfile", playerId: casePlayerId }, []) : undefined;
  const representedObjectiveKey = getYouthDeskRepresentedObjectiveKey(
    youthDeskAction.kind, currentSeason, currentWeek,
  );

  return (
    <GameLayout>
      <section
        className="game-workspace relative min-h-screen overflow-hidden"
        data-tutorial-id="dashboard-overview"
      >
        <div className="relative z-10 mx-auto max-w-[1440px]">
          {/* Compact Frosted Scout Header Card */}
          <header
            className="atelier-card mb-5 flex flex-col gap-3.5 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
            data-tutorial-id="dashboard-club-header"
          >
            <button
              type="button"
              onClick={() => setScreen("career")}
              className="flex min-w-0 items-center gap-3.5 text-left transition hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)] rounded-xl"
            >
              <div className="flex shrink-0 items-center gap-2.5">
                <ScoutAvatar avatarId={scout.avatarId ?? 1} age={scout.age} size={64} />
                {club && <ClubCrest clubId={club.id} clubName={club.name} size={48} />}
              </div>
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <p className="dossier-eyebrow">Scouting Desk</p>
                <h1 className="mt-0.5 truncate text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                  {scout.firstName} {scout.lastName}
                </h1>
                <p className="mt-0.5 text-xs font-semibold text-[#f0d39a]">
                  Tier {scout.careerTier} Scout · {club?.name ?? "Independent"}
                </p>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2" data-testid="desk-week-status">
              <span className={`inline-flex min-h-8 items-center rounded-full border border-[var(--border-strong)] bg-[rgba(18,29,22,0.85)] px-3 text-xs font-bold text-[#dce7de] ${phaseBadgeClassName}`}>
                {phaseLabel}
              </span>
              <span className="inline-flex min-h-8 items-center rounded-full border border-[var(--primary)]/35 bg-[var(--primary)]/12 px-3 text-xs font-bold text-[var(--primary)] tabular-nums">
                Wk {currentWeek}/{seasonLength}
              </span>
              {gameState.finances && (
                <button
                  type="button"
                  onClick={() => setScreen("career")}
                  aria-label={`Cash balance £${Math.round(gameState.finances.balance).toLocaleString()}`}
                  data-testid="desk-cash-pill"
                  className={`inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-bold tabular-nums transition hover:brightness-110 ${
                    gameState.finances.balance < 750
                      ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
                      : "border-[var(--primary)]/35 bg-[var(--primary)]/10 text-[#d8efc9]"
                  }`}
                >
                  £{Math.round(gameState.finances.balance).toLocaleString()}
                </button>
              )}
              <span
                aria-label={`${Math.round(scout.fatigue)} percent fatigue`}
                className={`inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-bold tabular-nums ${
                  scout.fatigue >= 70
                    ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
                    : scout.fatigue >= 40
                      ? "border-[var(--accent)]/45 bg-[var(--accent)]/15 text-[#f0d39a]"
                      : "border-[var(--accent)]/35 bg-[var(--accent)]/10 text-[#e7cf98]"
                }`}
              >
                {Math.round(scout.fatigue)}% Fatigue
              </span>
            </div>
          </header>

          {/* Hero Active Case Spotlight */}
          <section aria-labelledby="dashboard-active-case-title" className="mt-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 px-0.5">
              <h2 id="dashboard-active-case-title" className="dossier-eyebrow">
                Active Case
              </h2>
              {casePlayer && (
                <Button
                  variant="link"
                  size="sm"
                  className="min-h-9 px-0 text-xs font-bold text-[var(--primary)]"
                  onClick={() => onDashboardAction({ screen: "playerProfile", playerId: casePlayer.id })}
                >
                  Open {casePlayer.name}&rsquo;s dossier &rarr;
                </Button>
              )}
            </div>
            <YouthActiveCaseBoard
              model={activeCaseModel}
              eyebrow={youthDeskAction.eyebrow}
              ctaLabel={youthDeskAction.label}
              scheduledSlots={scheduledSlots}
              onPrimaryAction={onPrimaryAction}
              onSecondaryAction={
                youthDeskAction.kind === "planner"
                  ? undefined
                  : () => setScreen("calendar")
              }
              secondaryLabel={
                youthDeskAction.kind === "planner" ? undefined : "Review itinerary"
              }
              asideContent={
                !firstHour && currentCareerEra ? (
                  <CareerEraThread
                    variant="desk"
                    era={currentCareerEra}
                    onOpenProspect={(playerId) => {
                      selectPlayer(playerId);
                      setScreen("playerProfile");
                    }}
                    onOpenWorld={() => setScreen("internationalView")}
                  />
                ) : undefined
              }
            />
          </section>

          {/* Urgent Leads & Mandates */}
          <MandateDeskNotice state={gameState} open={() => setScreen("calendar")} />
          <ReserveDeadlineEntry state={gameState} />

          {!firstHour && (
            <div className="mt-4">
              <WorldShockBanner
                worldShocks={gameState.worldShocks}
                currentSeason={currentSeason}
                compact
              />
            </div>
          )}

          <SeasonTimeline
            decisionsOnly
            seasonEvents={gameState.seasonEvents}
            currentWeek={currentWeek}
            seasonLength={seasonLength}
            onResolveEvent={(id, index) => useGameStore.getState().resolveSeasonEvent(id, index)}
          />
          <LastFiledCaseLink state={gameState} exceptPlayerId={casePlayer?.id} onOpen={id => onDashboardAction({ screen: "playerProfile", playerId: id })} />
          <AgencyWeekBook state={gameState} navigate={setScreen} />
          <PersonalStandingHistory scout={scout} showScore />
          <PlacementAftercare state={gameState} />
          {!firstHour && (
            <div className="mt-5">
              <TournamentBracketPanel
                gameState={gameState}
                compact
                onSelectPlayer={(playerId) => {
                  selectPlayer(playerId);
                  setScreen("playerProfile");
                }}
              />
            </div>
          )}
          {!firstHour && dashboardWorkspace && (
            <DashboardCommandCenter
              model={dashboardWorkspace}
              representedObjectiveKey={representedObjectiveKey}
              onAction={onDashboardAction}
              onOpenPlanner={() => setScreen("calendar")}
              onMarkReviewed={onMarkReviewed}
              onSnooze={onSnooze}
              onTogglePin={onTogglePin}
              onDismiss={onDismiss}
              onDismissInsight={onDismissInsight}
            />
          )}

          {stakes?.visible && (
            <section aria-labelledby="dashboard-stakes-title" className="atelier-card mt-6 p-5" data-testid="youth-desk-stakes">
              <div className="mb-3">
                <p className="dossier-eyebrow">Your Reputation</p>
                <h2 id="dashboard-stakes-title" className="mt-1 text-lg font-extrabold text-white">
                  Your people, your files
                </h2>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[var(--muted-foreground)]">
                  {stakes.reputationLine}
                </p>
              </div>
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_16rem]">
                <div className="space-y-2">
                  {stakes.alumni.length === 0 ? (
                    <p className="rounded-xl border border-[var(--border)] bg-black/20 px-4 py-3 text-xs text-[var(--muted-foreground)]">
                      No alumni on the board yet. Your first accepted placement becomes a name you live with.
                    </p>
                  ) : stakes.alumni.map((item) => (
                    <button
                      key={item.playerId}
                      type="button"
                      onClick={() => {
                        selectPlayer(item.playerId);
                        setScreen("playerProfile");
                      }}
                      className="flex min-h-11 w-full items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-black/20 px-4 py-3 text-left transition hover:border-[var(--primary)]/50 hover:bg-white/[0.04]"
                    >
                      <span>
                        <span className="block text-sm font-bold text-white">{item.name}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-[var(--muted-foreground)]">{item.lastLine}</span>
                      </span>
                      <span className="shrink-0 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-2.5 py-0.5 text-xs font-bold uppercase tracking-[0.12em] text-[#f0d39a]">
                        {item.statusLabel}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-black/20 px-4 py-3">
                  <p className="dossier-eyebrow">This File</p>
                  <p className="mt-2 text-xs leading-6 text-[#dce7de]">{stakes.fileMoneyLabel}</p>
                </div>
              </div>
            </section>
          )}
        </div>
      </section>
    </GameLayout>
  );
}
