"use client";

import { Globe2, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getActiveWorldShockModifiers, type WorldShockRecord } from "@/engine/world/worldShocks";

interface WorldShockBannerProps {
  worldShocks?: WorldShockRecord[];
  currentSeason: number;
  compact?: boolean;
}

function formatMultiplier(label: string, value: number): string | null {
  if (Math.abs(value - 1) < 0.02) return null;
  const pct = Math.round((value - 1) * 100);
  return `${label} ${pct > 0 ? "+" : ""}${pct}%`;
}

export function WorldShockBanner({
  worldShocks,
  currentSeason,
  compact = false,
}: WorldShockBannerProps) {
  const mods = getActiveWorldShockModifiers({ worldShocks, currentSeason });
  if (mods.activeShocks.length === 0) return null;

  const primary = mods.activeShocks[mods.activeShocks.length - 1]!;
  const chips = [
    formatMultiplier("Youth intake", mods.youthIntakeMultiplier),
    formatMultiplier("Transfer market", mods.transferPriceMultiplier),
    formatMultiplier("Scouting costs", mods.scoutingCostMultiplier),
    formatMultiplier("Rival tempo", mods.rivalAggressionMultiplier),
    mods.exposureDriftBonus !== 0
      ? `Exposure drift ${mods.exposureDriftBonus > 0 ? "+" : ""}${mods.exposureDriftBonus}/wk`
      : null,
  ].filter((c): c is string => Boolean(c));

  return (
    <section
      aria-label="Active World History Shock"
      data-testid="world-shock-banner"
      className="rounded-lg border border-sky-400/30 bg-sky-950/20 px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe2 size={15} className="shrink-0 text-sky-300" aria-hidden="true" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-200">
            {primary.phase === "midCareer" ? "Mid-Career World Shift" : "World History Shock"} · Seasons {primary.seasonStarted}–{primary.seasonEnds}
          </span>
        </div>
        <Badge variant="outline" className="border-sky-400/35 bg-sky-500/10 text-[11px] text-sky-200">
          {primary.title}
        </Badge>
      </div>
      <p className="mt-1.5 text-sm font-medium text-white">{primary.headline}</p>
      {!compact && (
        <p className="mt-1 text-xs leading-relaxed text-zinc-300">{primary.description}</p>
      )}
      <p className="mt-1 text-xs leading-relaxed text-sky-200/90">
        <TrendingUp size={12} className="mr-1 inline" aria-hidden="true" />
        {primary.strategicImplication}
      </p>
      {chips.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <span
              key={chip}
              className="rounded border border-white/10 bg-zinc-950/60 px-2 py-0.5 text-[11px] font-medium text-zinc-200"
            >
              {chip}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
