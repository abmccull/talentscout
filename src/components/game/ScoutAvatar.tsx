"use client";

import Image from "next/image";

const AVATAR_COUNT = 6;

interface ScoutAvatarProps {
  avatarId: number;
  /** Optional scout age so the portrait subtly reflects career tenure & maturity. */
  age?: number;
  size?: 32 | 48 | 64 | 96;
  className?: string;
}

const sizeClasses: Record<number, string> = {
  32: "h-8 w-8",
  48: "h-12 w-12",
  64: "h-16 w-16",
  96: "h-24 w-24",
};

function getScoutAgeEra(age: number | undefined): {
  eraLabel: string;
  filterClass: string;
  borderClass: string;
  badge?: string;
} {
  if (age === undefined) {
    return { eraLabel: "Scout portrait", filterClass: "", borderClass: "ring-2 ring-[var(--primary)]/60 shadow-[0_0_16px_rgba(184,220,159,0.22)]" };
  }
  if (age >= 52) {
    return {
      eraLabel: `Veteran scout portrait (age ${age})`,
      filterClass: "saturate-[0.82] contrast-[1.06] sepia-[0.12]",
      borderClass: "ring-2 ring-[var(--accent)]/80 shadow-[0_0_18px_rgba(224,190,124,0.28)]",
      badge: `${age}`,
    };
  }
  if (age >= 42) {
    return {
      eraLabel: `Seasoned scout portrait (age ${age})`,
      filterClass: "saturate-[0.9] contrast-[1.03]",
      borderClass: "ring-2 ring-sky-300/65 shadow-[0_0_16px_rgba(125,211,252,0.22)]",
      badge: `${age}`,
    };
  }
  if (age >= 32) {
    return {
      eraLabel: `Established scout portrait (age ${age})`,
      filterClass: "contrast-[1.02]",
      borderClass: "ring-2 ring-[var(--primary)]/75 shadow-[0_0_18px_rgba(184,220,159,0.26)]",
      badge: `${age}`,
    };
  }
  return {
    eraLabel: `Early-career scout portrait (age ${age})`,
    filterClass: "",
    borderClass: "ring-2 ring-[var(--primary)]/65 shadow-[0_0_16px_rgba(184,220,159,0.24)]",
    badge: `${age}`,
  };
}

export function ScoutAvatar({ avatarId, age, size = 48, className = "" }: ScoutAvatarProps) {
  const safeId = ((((avatarId ?? 1) - 1) % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT + 1;
  const era = getScoutAgeEra(age);

  return (
    <span
      className={`relative inline-block shrink-0 ${sizeClasses[size] ?? sizeClasses[48]} ${className}`}
      data-scout-age={age}
    >
      <Image
        src={`/images/avatars/scout-${safeId}.png`}
        alt={era.eraLabel}
        width={size}
        height={size}
        unoptimized
        className={`h-full w-full rounded-full bg-[var(--surface-solid)] object-cover object-top ${era.borderClass} ${era.filterClass}`}
        draggable={false}
      />
      {era.badge && size >= 64 && (
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -right-0.5 rounded-full border border-[var(--border-strong)] bg-[#0f1812]/95 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-[#e7efe6] shadow"
        >
          {era.badge}
        </span>
      )}
    </span>
  );
}
