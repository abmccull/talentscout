"use client";
/* eslint-disable @next/next/no-img-element -- Local immutable image packs are shared by static web and offline desktop. */
import { useState, type CSSProperties } from "react";
import { portraitNotebookMark } from "@/engine/players/portraits/identity";
import { cn } from "@/lib/utils";
import type { PortraitResolution } from "@/engine/players/portraits/types";

export interface PlayerPortraitFrameProps {
  portrait?: PortraitResolution;
  size?: number;
  name: string;
  className?: string;
  eager?: boolean;
  /** Optional club identifier used to render a deterministic kit-collar accent bar. */
  clubId?: string;
  /** Optional explicit primary kit hex/CSS color override. */
  clubColor?: string;
}

const CLUB_KIT_PALETTES: readonly [string, string][] = [
  ["#dc2626", "#f8fafc"], // Crimson / White
  ["#2563eb", "#f8fafc"], // Royal Blue / White
  ["#059669", "#fef08a"], // Emerald / Gold
  ["#d97706", "#18181b"], // Amber / Black
  ["#7c3aed", "#e0e7ff"], // Violet / Ice
  ["#0284c7", "#bae6fd"], // Sky / Pale Blue
  ["#b91c1c", "#fbbf24"], // Claret / Gold
  ["#0f766e", "#f8fafc"], // Teal / White
  ["#4f46e5", "#f8fafc"], // Indigo / White
  ["#be123c", "#18181b"], // Rose / Charcoal
];

function deriveKitColors(clubId: string | undefined, explicitColor?: string): [string, string] | null {
  if (explicitColor) return [explicitColor, "#f8fafc"];
  if (!clubId) return null;
  let hash = 2166136261;
  for (let i = 0; i < clubId.length; i++) {
    hash ^= clubId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return CLUB_KIT_PALETTES[(hash >>> 0) % CLUB_KIT_PALETTES.length]!;
}

function PortraitPhoto({ path, name, size, eager, fallback }: { path: string; name: string; size: number; eager: boolean; fallback: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return <img src={path} width={size} height={size} alt={name}
    className="h-full w-full object-cover object-top" decoding="async" loading={eager ? "eager" : "lazy"}
    onError={() => setFailed(true)} />;
}

/** Pure photographic presentation. Image failure never allocates or changes a face. */
export function PlayerPortraitFrame({
  portrait,
  size = 48,
  name,
  className = "",
  eager = false,
  clubId,
  clubColor,
}: PlayerPortraitFrameProps) {
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "—";
  const mark = portraitNotebookMark(portrait?.identityId ?? name);
  const kitColors = deriveKitColors(clubId, clubColor);
  const fallback = <span role="img" aria-label={name + " — photograph unavailable"}
    className="flex h-full w-full flex-col items-center justify-center gap-[5%] bg-[#222827] font-medium tracking-widest"
    style={{ color: mark.ink, fontSize: Math.max(11, Math.round(size * 0.24)) }}>
    {initials}
    <span aria-hidden="true" className="flex h-[14%] w-2/3 items-end gap-px">
      {mark.cells.map((height, i) => <span key={i} className="flex-1 bg-current" style={{ height: (height * 25) + "%" }} />)}
    </span>
  </span>;
  return <span
    className={cn(
      "relative inline-block h-[var(--portrait-size)] w-[var(--portrait-size)] shrink-0 overflow-hidden rounded-full bg-[#131d16] align-middle ring-2 ring-[var(--primary)]/50 shadow-[0_0_16px_rgba(184,220,159,0.18)]",
      className,
    )}
    style={{
      "--portrait-size": `${size}px`,
      ...(kitColors ? { boxShadow: `0 0 0 2px ${kitColors[0]}80, 0 0 16px rgba(184,220,159,0.16)` } : {}),
    } as CSSProperties}
    data-portrait-identity={portrait?.identityId}
    data-portrait-age={portrait?.checkpoint}
    data-portrait-status={portrait?.status ?? "unavailable"}
    data-portrait-club={clubId}
  >
    {portrait?.status === "available"
      ? <PortraitPhoto key={portrait.asset.path} path={portrait.asset.path} name={name} size={size} eager={eager} fallback={fallback} />
      : fallback}
    {kitColors && (
      <span
        aria-hidden="true"
        data-testid="kit-collar-accent"
        className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[3px] opacity-90"
      >
        <span className="h-full w-2/3" style={{ backgroundColor: kitColors[0] }} />
        <span className="h-full w-1/3" style={{ backgroundColor: kitColors[1] }} />
      </span>
    )}
  </span>;
}
