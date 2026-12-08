"use client";

import { useTutorialStore } from "@/stores/tutorialStore";
import { useGameStore } from "@/stores/gameStore";
import { getScreenGuide } from "./screenGuides";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * ScreenHelpButton — "Ask Margaret" / "Ask Tommy" button that opens the
 * per-screen guide with a character-driven label.
 *
 * Shows the relevant mentor based on the player's career path:
 * - Club path → Margaret Chen
 * - Independent path → Tommy Reyes
 *
 * Lives with the navigation utilities for screens with an available guide.
 */
interface ScreenHelpButtonProps {
  placement?: "sidebar" | "mobileHeader";
}

export function ScreenHelpButton({ placement = "sidebar" }: ScreenHelpButtonProps) {
  const openScreenGuide = useTutorialStore((s) => s.openScreenGuide);
  const tutorialActive = useTutorialStore((s) => s.tutorialActive);
  const currentSequence = useTutorialStore((s) => s.currentSequence);
  const guidedSessionActive = useTutorialStore((s) => s.guidedSessionActive);
  const activeScreenGuide = useTutorialStore((s) => s.activeScreenGuide);
  const activeHint = useTutorialStore((s) => s.activeHint);
  const currentScreen = useGameStore((s) => s.currentScreen);
  const careerPath = useGameStore((s) => s.gameState?.scout.careerPath ?? "club");

  // Only render when a guide exists for the current screen.
  const guide = getScreenGuide(currentScreen);
  if (!guide) return null;
  const guidanceSurfaceActive = (tutorialActive && currentSequence)
    || guidedSessionActive
    || activeScreenGuide != null
    || activeHint != null;
  if (guidanceSurfaceActive) return null;

  const mentorName = careerPath === "independent" ? "Tommy" : "Margaret";
  const isMobileHeader = placement === "mobileHeader";

  return (
    <button
      onClick={() => openScreenGuide(currentScreen)}
      aria-label={`Ask ${mentorName} for help`}
      title={`Ask ${mentorName}`}
      className={isMobileHeader
        ? "flex size-[44px] shrink-0 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 md:hidden"
        : "hidden min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-zinc-300 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--ring)] md:flex"}
    >
      <span className="text-base font-semibold" aria-hidden="true">?</span>
      {!isMobileHeader && <span>Ask {mentorName}</span>}
    </button>
  );
}
