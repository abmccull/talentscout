"use client";
/* eslint-disable @next/next/no-img-element -- Static local cast portrait assets shared by web and desktop builds. */

import { useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

const CAST_PORTRAIT_COUNT = 14;
const MALE_CAST_INDICES = [2, 4, 5, 7, 9, 11, 13] as const;
const FEMALE_CAST_INDICES = [1, 3, 6, 8, 10, 12, 14] as const;

const FEMALE_FIRST_NAMES = new Set([
  "aisha", "alice", "amara", "amina", "amira", "ana", "ananya", "anna", "beatriz", "camila",
  "carmen", "catherine", "charlotte", "chloe", "claire", "clara", "deepa", "elena", "elisa",
  "emily", "emma", "esther", "eva", "fatima", "fiona", "freya", "gabriela", "grace", "hannah",
  "helen", "ines", "ingrid", "irene", "isabel", "isabella", "jessica", "julia", "karen",
  "kate", "katrin", "kavita", "keiko", "laila", "laura", "layla", "leah", "lena", "lily",
  "lisa", "louise", "lucia", "lucy", "lydia", "maria", "marie", "marta", "maya", "mei",
  "melanie", "mia", "mina", "miriam", "nadia", "naomi", "natalie", "nina", "nora", "olivia",
  "paula", "priya", "rachel", "rania", "rebecca", "rosa", "ruth", "samira", "sara", "sarah",
  "sofia", "sophia", "sophie", "stella", "sunita", "susan", "tara", "tessa", "valeria",
  "vanessa", "victoria", "yasmin", "yuki", "zara", "zoe",
]);

const NEUTRAL_FIRST_NAMES = new Set([
  "alex", "avery", "blake", "cameron", "casey", "charlie", "drew", "harper", "jamie",
  "jordan", "jules", "kelly", "kim", "morgan", "quinn", "reese", "riley", "robin", "rowan",
  "sage", "sam", "sasha", "taylor",
]);

export type CastPortraitRole = "contact" | "rival" | "director";

export interface CastPortraitProps {
  entityId: string;
  name: string;
  role?: CastPortraitRole;
  size?: number;
  className?: string;
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getCastPortraitPath(
  entityId: string,
  role: CastPortraitRole = "contact",
  name?: string,
): string {
  const hash = stableHash(`${role}:${entityId}`);
  const first = name?.trim().split(/\s+/)[0]?.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  let index: number;
  if (!first || NEUTRAL_FIRST_NAMES.has(first)) {
    index = (hash % CAST_PORTRAIT_COUNT) + 1;
  } else if (FEMALE_FIRST_NAMES.has(first)) {
    index = FEMALE_CAST_INDICES[hash % FEMALE_CAST_INDICES.length];
  } else {
    index = MALE_CAST_INDICES[hash % MALE_CAST_INDICES.length];
  }
  return `/images/portraits/cast/cast-${String(index).padStart(2, "0")}.webp`;
}

const ROLE_RING: Record<CastPortraitRole, string> = {
  contact: "border-emerald-400/35",
  rival: "border-rose-400/45",
  director: "border-amber-400/40",
};

export function CastPortrait({
  entityId,
  name,
  role = "contact",
  size = 44,
  className = "",
}: CastPortraitProps) {
  const [failed, setFailed] = useState(false);
  const src = getCastPortraitPath(entityId, role, name);
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase() || "—";

  return (
    <span
      className={cn(
        "inline-flex h-[var(--cast-size)] w-[var(--cast-size)] shrink-0 items-center justify-center overflow-hidden rounded-sm border bg-[#1a201e] align-middle",
        ROLE_RING[role],
        className,
      )}
      style={{ "--cast-size": `${size}px` } as CSSProperties}
      data-cast-role={role}
    >
      {failed ? (
        <span
          role="img"
          aria-label={name}
          className="text-xs font-semibold tracking-wider text-zinc-200"
        >
          {initials}
        </span>
      ) : (
        <img
          src={src}
          width={size}
          height={size}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover object-top"
        />
      )}
    </span>
  );
}
