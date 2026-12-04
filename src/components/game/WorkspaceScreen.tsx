"use client";

import { useEffect, type ComponentType, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useMenuGameStore as useGameStore, type GameScreen } from "@/stores/gameStoreCore";
import { GameScreenLoading } from "./GameScreenLoading";

// Fetch the message formatter alongside the first screen that translates game copy.
// The menu and career creation have no translation consumers.
async function loadLocalizedScreen(screen: Promise<ComponentType>) {
  const [Screen, { GameMessages }] = await Promise.all([screen, import("@/i18n/gameMessages")]);
  return function LocalizedScreen() {
    return <GameMessages><Screen /></GameMessages>;
  };
}

const Dashboard = dynamic(
  () => loadLocalizedScreen(import("@/components/game/Dashboard").then((module) => module.Dashboard)),
  { ssr: false, loading: GameScreenLoading },
);

// Full-release and later-career screens stay available, but no longer inflate
// the Youth Early Access launch bundle before a player actually opens them.
const CalendarScreen = dynamic(
  () => loadLocalizedScreen(import("@/components/game/CalendarScreen").then((module) => module.CalendarScreen)),
  { ssr: false, loading: GameScreenLoading },
);
const ObservationScreen = dynamic(
  () => import("@/components/game/ObservationScreen").then((module) => module.ObservationScreen),
  { ssr: false, loading: GameScreenLoading },
);
const OpeningDiscoveryScreen = dynamic(
  () => import("@/components/game/OpeningDiscoveryScreen").then((module) => module.OpeningDiscoveryScreen),
  { ssr: false, loading: GameScreenLoading },
);
const PlayerProfile = dynamic(
  () => import("@/components/game/PlayerProfile").then((module) => module.PlayerProfile),
  { ssr: false, loading: GameScreenLoading },
);
const ReportWriter = dynamic(
  () => loadLocalizedScreen(import("@/components/game/ReportWriter").then((module) => module.ReportWriter)),
  { ssr: false, loading: GameScreenLoading },
);
const ReportHistory = dynamic(
  () => import("@/components/game/ReportHistory").then((module) => module.ReportHistory),
  { ssr: false, loading: GameScreenLoading },
);
const CareerScreen = dynamic(
  () => import("@/components/game/CareerScreen").then((module) => module.CareerScreen),
  { ssr: false, loading: GameScreenLoading },
);
const InboxScreen = dynamic(
  () => import("@/components/game/InboxScreen").then((module) => module.InboxScreen),
  { ssr: false, loading: GameScreenLoading },
);
const SettingsScreen = dynamic(
  () => import("@/components/game/SettingsScreen").then((module) => module.SettingsScreen),
  { ssr: false, loading: GameScreenLoading },
);
const InternationalScreen = dynamic(
  () => import("@/components/game/InternationalScreen").then((module) => module.InternationalScreen),
  { ssr: false, loading: GameScreenLoading },
);
const YouthScoutingScreen = dynamic(
  () => import("@/components/game/YouthScoutingScreen").then((module) => module.YouthScoutingScreen),
  { ssr: false, loading: GameScreenLoading },
);
const WikiScreen = dynamic(
  () => import("@/components/game/wiki/WikiScreen").then((module) => module.WikiScreen),
  { ssr: false, loading: GameScreenLoading },
);
const FutureRoadmapScreen = dynamic(
  () => import("@/components/game/FutureRoadmapScreen").then((module) => module.FutureRoadmapScreen),
  { ssr: false, loading: GameScreenLoading },
);
const WeekSimulationScreen = dynamic(
  () => import("@/components/game/WeekSimulationScreen").then((module) => module.WeekSimulationScreen),
  { ssr: false, loading: GameScreenLoading },
);
const MatchScreen = dynamic(
  () => loadLocalizedScreen(import("@/components/game/MatchScreen").then((module) => module.MatchScreen)),
  { ssr: false, loading: GameScreenLoading },
);
const PlayerDatabase = dynamic(
  () => import("@/components/game/PlayerDatabase").then((module) => module.PlayerDatabase),
  { ssr: false, loading: GameScreenLoading },
);
const WatchlistScreen = dynamic(
  () => loadLocalizedScreen(import("@/components/game/WatchlistScreen").then((module) => module.WatchlistScreen)),
  { ssr: false, loading: GameScreenLoading },
);
const ScoutedArchiveScreen = dynamic(
  () => loadLocalizedScreen(import("@/components/game/ScoutedArchiveScreen").then((module) => module.ScoutedArchiveScreen)),
  { ssr: false, loading: GameScreenLoading },
);
const PlayerComparisonScreen = dynamic(
  () => loadLocalizedScreen(import("@/components/game/PlayerComparisonScreen").then((module) => module.PlayerComparisonScreen)),
  { ssr: false, loading: GameScreenLoading },
);
const NetworkScreen = dynamic(
  () => import("@/components/game/NetworkScreen").then((module) => module.NetworkScreen),
  { ssr: false, loading: GameScreenLoading },
);
const NPCManagementScreen = dynamic(
  () => import("@/components/game/NPCManagementScreen").then((module) => module.NPCManagementScreen),
  { ssr: false, loading: GameScreenLoading },
);
const DiscoveriesScreen = dynamic(
  () => import("@/components/game/DiscoveriesScreen").then((module) => module.DiscoveriesScreen),
  { ssr: false, loading: GameScreenLoading },
);
const LeaderboardScreen = dynamic(
  () => import("@/components/game/LeaderboardScreen").then((module) => module.LeaderboardScreen),
  { ssr: false, loading: GameScreenLoading },
);
const AnalyticsScreen = dynamic(
  () => import("@/components/game/AnalyticsScreen").then((module) => module.AnalyticsScreen),
  { ssr: false, loading: GameScreenLoading },
);
const MatchSummaryScreen = dynamic(
  () => import("@/components/game/MatchSummaryScreen").then((module) => module.MatchSummaryScreen),
  { ssr: false, loading: GameScreenLoading },
);
const FixtureBrowser = dynamic(
  () => import("@/components/game/FixtureBrowser").then((module) => module.FixtureBrowser),
  { ssr: false, loading: GameScreenLoading },
);
const AlumniDashboard = dynamic(
  () => import("@/components/game/AlumniDashboard").then((module) => module.AlumniDashboard),
  { ssr: false, loading: GameScreenLoading },
);
const FinancialDashboard = dynamic(
  () => import("@/components/game/FinancialDashboard").then((module) => module.FinancialDashboard),
  { ssr: false, loading: GameScreenLoading },
);
const AchievementScreen = dynamic(
  () => import("@/components/game/AchievementScreen").then((module) => module.AchievementScreen),
  { ssr: false, loading: GameScreenLoading },
);
const ScenarioSelect = dynamic(
  () => import("@/components/game/ScenarioSelect").then((module) => module.ScenarioSelect),
  { ssr: false, loading: GameScreenLoading },
);
const HallOfFame = dynamic(
  () => import("@/components/game/HallOfFame").then((module) => module.HallOfFame),
  { ssr: false, loading: GameScreenLoading },
);
const DemoEndScreen = dynamic(
  () => import("@/components/game/DemoEndScreen").then((module) => module.DemoEndScreen),
  { ssr: false, loading: GameScreenLoading },
);
const EquipmentScreen = dynamic(
  () => import("@/components/game/EquipmentScreen").then((module) => module.EquipmentScreen),
  { ssr: false, loading: GameScreenLoading },
);
const AgencyScreen = dynamic(
  () => import("@/components/game/AgencyScreen").then((module) => module.AgencyScreen),
  { ssr: false, loading: GameScreenLoading },
);
const TrainingScreen = dynamic(
  () => import("@/components/game/TrainingScreen").then((module) => module.TrainingScreen),
  { ssr: false, loading: GameScreenLoading },
);
const RivalsScreen = dynamic(
  () => import("@/components/game/RivalsScreen").then((module) => module.RivalsScreen),
  { ssr: false, loading: GameScreenLoading },
);
const ReportComparison = dynamic(
  () => import("@/components/game/ReportComparison").then((module) => module.ReportComparison),
  { ssr: false, loading: GameScreenLoading },
);
const NegotiationScreen = dynamic(
  () => import("@/components/game/NegotiationScreen").then((module) => module.NegotiationScreen),
  { ssr: false, loading: GameScreenLoading },
);
const FreeAgentScreen = dynamic(
  () => import("@/components/game/FreeAgentScreen").then((module) => module.FreeAgentScreen),
  { ssr: false, loading: GameScreenLoading },
);
const SeasonAwardsScreen = dynamic(
  () => import("@/components/game/SeasonAwardsScreen").then((module) => module.SeasonAwardsScreen),
  { ssr: false, loading: GameScreenLoading },
);
const ScoutPerformanceDashboard = dynamic(
  () => import("@/components/game/ScoutPerformanceDashboard").then((module) => module.ScoutPerformanceDashboard),
  { ssr: false, loading: GameScreenLoading },
);

/**
 * Null-safe wrapper for HallOfFame.
 * Redirects to mainMenu when there is no active game state.
 */
function HallOfFameWrapper() {
  const gameState = useGameStore((s) => s.gameState);
  const setScreen = useGameStore((s) => s.setScreen);

  useEffect(() => {
    if (!gameState) {
      setScreen("mainMenu");
    }
  }, [gameState, setScreen]);

  if (!gameState) return null;

  return (
    <HallOfFame
      legacyScore={gameState.legacyScore}
      scout={gameState.scout}
      gameState={gameState}
    />
  );
}

export function WorkspaceScreen({ currentScreen, fallback }: { currentScreen: GameScreen; fallback: ReactNode }) {
  switch (currentScreen) {
    case "dashboard":
      return <Dashboard />;
    case "calendar":
      return <CalendarScreen />;
    case "match":
      return <MatchScreen />;
    case "observation":
      return <ObservationScreen />;
    case "openingDiscovery":
      return <OpeningDiscoveryScreen />;
    case "matchSummary":
      return <MatchSummaryScreen />;
    case "playerProfile":
      return <PlayerProfile />;
    case "playerDatabase":
      return <PlayerDatabase />;
    case "watchlist":
      return <WatchlistScreen />;
    case "scoutedArchive":
      return <ScoutedArchiveScreen />;
    case "playerComparison":
      return <PlayerComparisonScreen />;
    case "reportWriter":
      return <ReportWriter />;
    case "reportHistory":
      return <ReportHistory />;
    case "career":
      return <CareerScreen />;
    case "network":
      return <NetworkScreen />;
    case "inbox":
      return <InboxScreen />;
    case "settings":
      return <SettingsScreen />;
    case "npcManagement":
      return <NPCManagementScreen />;
    case "internationalView":
      return <InternationalScreen />;
    case "discoveries":
      return <DiscoveriesScreen />;
    case "leaderboard":
      return <LeaderboardScreen />;
    case "analytics":
      return <AnalyticsScreen />;
    case "fixtureBrowser":
      return <FixtureBrowser />;
    case "youthScouting":
      return <YouthScoutingScreen />;
    case "alumniDashboard":
      return <AlumniDashboard />;
    case "finances":
      return <FinancialDashboard />;
    case "handbook":
      return <WikiScreen />;
    case "futureRoadmap":
      return <FutureRoadmapScreen />;
    case "achievements":
      return <AchievementScreen />;
    case "scenarioSelect":
      return <ScenarioSelect />;
    case "hallOfFame":
      return <HallOfFameWrapper />;
    case "demoEnd":
      return <DemoEndScreen />;
    case "weekSimulation":
      return <WeekSimulationScreen />;
    case "equipment":
      return <EquipmentScreen />;
    case "agency":
      return <AgencyScreen />;
    case "training":
      return <TrainingScreen />;
    case "rivals":
      return <RivalsScreen />;
    case "reportComparison":
      return <ReportComparison />;
    case "negotiation":
      return <NegotiationScreen />;
    case "seasonAwards":
      return <SeasonAwardsScreen />;
    case "freeAgents":
      return <FreeAgentScreen />;
    case "performance":
      return <ScoutPerformanceDashboard />;
    default:
      return fallback;
  }
}
