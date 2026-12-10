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
    return { eraLabel: "Scout portrait", filterClass: "", borderClass: "border-[var(--border)]" };
  }
  if (age >= 52) {
    return {
      eraLabel: `Veteran scout portrait (age ${age})`,
      filterClass: "saturate-[0.78] contrast-[1.08] sepia-[0.14]",
      borderClass: "border-amber-400/55",
      badge: `${age}`,
    };
  }
  if (age >= 42) {
    return {
      eraLabel: `Seasoned scout portrait (age ${age})`,
      filterClass: "saturate-[0.88] contrast-[1.04] sepia-[0.07]",
      borderClass: "border-sky-400/45",
      badge: `${age}`,
    };
  }
  if (age >= 32) {
    return {
      eraLabel: `Established scout portrait (age ${age})`,
      filterClass: "contrast-[1.02]",
      borderClass: "border-emerald-400/40",
      badge: `${age}`,
    };
  }
  return {
    eraLabel: `Early-career scout portrait (age ${age})`,
    filterClass: "",
    borderClass: "border-[var(--border)]",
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
        className={`h-full w-full rounded-sm border bg-[var(--surface-overlay)] object-cover ${era.borderClass} ${era.filterClass}`}
        draggable={false}
      />
      {era.badge && size >= 48 && (
        <span
          aria-hidden="true"
          className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 py-px font-mono text-[9px] font-semibold leading-none text-zinc-200"
        >
          {era.badge}
        </span>
      )}
    </span>
  );
}
