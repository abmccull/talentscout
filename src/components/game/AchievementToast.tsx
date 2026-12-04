"use client";

import { useEffect, useRef, useState } from "react";
import { Medal, X } from "lucide-react";
import { useAchievementStore } from "@/stores/achievementStore";
import { useGameStore } from "@/stores/gameStore";
import { isAchievementAvailableForBuild } from "@/stores/gameScreenScope";
import { ACHIEVEMENTS } from "@/lib/achievements";
import { achievementPresentation } from "@/lib/achievementPresentation";
import { useAudio } from "@/lib/audio/useAudio";
import { shouldHoldAchievementToasts } from "@/lib/youthFirstHour";

const AUTO_DISMISS_MS = 3600;

function ToastCard({ names, description, onDismiss }: {
  names: string[];
  description: string;
  onDismiss: () => void;
}) {
  const { playStinger } = useAudio();
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    playStinger("achievement");
  }, [playStinger]);

  useEffect(() => {
    if (focused || hovered) return;
    const timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [focused, hovered, onDismiss]);

  return (
    <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-1 text-sm sm:px-6"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <Medal className="shrink-0 text-emerald-300" size={18} aria-hidden="true" />
      <div role="status" className="min-w-0 flex-1" aria-atomic="true">
        <p><span className="font-semibold">Achievement unlocked · {names[0]}</span>
          {names.length > 1 && <span className="text-zinc-300"> · {names.length - 1} more recorded in Career</span>}</p>
        {names.length === 1 && <p className="hidden text-xs text-zinc-300 sm:block">{description}</p>}
        {names.length > 1 && <span className="sr-only">{names.slice(1).join(", ")}</span>}
      </div>
      <button type="button" aria-label="Dismiss achievement notification"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-zinc-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
        onFocus={event => {
          previousFocus.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        onClick={event => {
          if (document.activeElement === event.currentTarget) {
            const target = previousFocus.current?.isConnected && previousFocus.current !== document.body
              ? previousFocus.current : document.getElementById("game-main");
            target?.focus({ preventScroll: true });
          }
          onDismiss();
        }}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** In-flow career feedback leaves the current decision and its controls unobstructed. */
export function AchievementToast() {
  const pending = useAchievementStore(state => state.pendingToasts);
  const dismiss = useAchievementStore(state => state.dismissAllToasts);
  const held = useGameStore(state => shouldHoldAchievementToasts(state.currentScreen, state.gameState));
  if (held || !pending.length) return null;
  const achievements = pending.filter(isAchievementAvailableForBuild).flatMap(id => {
    const achievement = ACHIEVEMENTS.find(item => item.id === id);
    return achievement ? [achievementPresentation(achievement)] : [];
  });
  if (!achievements.length) return null;
  return <ToastCard key={pending.join("|")} names={achievements.map(item => item.name)}
    description={achievements[0].description} onDismiss={dismiss} />;
}
