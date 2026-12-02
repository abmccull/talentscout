"use client";

import { useGameStore, type GameScreen } from "@/stores/gameStore";

export function ProspectWorkspaceTabs({ active }: { active: GameScreen }) {
  const setScreen = useGameStore((state) => state.setScreen);
  const youth = useGameStore((state) => state.gameState?.scout.primarySpecialization === "youth");
  const count = useGameStore((state) => state.comparisonPlayerIds.length);
  const views: { screen: GameScreen; label: string }[] = [
    { screen: youth ? "youthScouting" : "playerDatabase", label: youth ? "Working cases" : "Player directory" },
    { screen: "watchlist", label: "Watchlist" },
    { screen: "scoutedArchive", label: "Scouted archive" },
    { screen: "playerComparison", label: count ? `Compare (${count})` : "Compare" },
    { screen: "alumniDashboard", label: "Player portfolio" },
  ];
  return (
    <nav aria-label="Prospect workspaces" className="flex flex-wrap gap-x-5 border-b border-[var(--border)]">
      {views.map(({ screen, label }) => (
        <button key={screen} type="button" onClick={() => setScreen(screen)}
          aria-current={screen === active ? "page" : undefined}
          className="min-h-11 border-b-2 border-transparent text-sm font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)] aria-[current=page]:border-[var(--primary)] aria-[current=page]:text-[var(--foreground)]">
          {label}
        </button>
      ))}
    </nav>
  );
}
