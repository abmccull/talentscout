"use client";
/* eslint-disable @next/next/no-img-element -- Static local cast portrait assets shared by web and desktop builds. */

import { useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

const CAST_PORTRAIT_COUNT = 14;
const MALE_CAST_INDICES = [2, 4, 5, 7, 9, 11, 13] as const;
const FEMALE_CAST_INDICES = [1, 3, 6, 8, 10, 12, 14] as const;

const FEMALE_FIRST_NAMES = new Set([
  "aisha", "alice", "amara", "amina", "amira", "ana", "ananya", "ann", "anna", "anne", "barbara",
  "beatriz", "camila", "carmen", "carol", "caroline", "catherine", "charlotte", "chloe", "claire",
  "clara", "deepa", "diana", "diane", "eleanor", "elena", "elisa", "elizabeth", "emily", "emma",
  "esther", "eva", "evelyn", "fatima", "fiona", "frances", "freya", "gabriela", "georgia", "grace",
  "hannah", "harriet", "helen", "helena", "imogen", "ines", "ingrid", "irene", "isabel", "isabella",
  "jane", "janet", "jennifer", "jessica", "joanne", "josephine", "judith", "julia", "karen", "kate",
  "katherine", "kathleen", "katrin", "kavita", "keiko", "laila", "laura", "lauren", "layla", "leah",
  "lena", "lily", "linda", "lisa", "louise", "lucia", "lucy", "lydia", "maggie", "margaret",
  "maria", "marie", "marta", "martha", "mary", "maya", "megan", "mei", "melanie", "mia", "mina",
  "miriam", "molly", "nadia", "naomi", "natalie", "nicola", "nina", "nora", "olivia", "patricia",
  "paula", "pauline", "penelope", "priya", "rachel", "rania", "rebecca", "rosa", "rose", "ruth",
  "sally", "samantha", "samira", "sara", "sarah", "sharon", "simone", "sofia", "sophia", "sophie",
  "stella", "stephanie", "sunita", "susan", "sylvia", "tara", "tessa", "theresa", "valeria",
  "valerie", "vanessa", "veronica", "victoria", "wendy", "yasmin", "yuki", "zara", "zoe",
]);

const NEUTRAL_FIRST_NAMES = new Set([
  "alex", "avery", "blake", "cameron", "casey", "charlie", "drew", "harper", "jamie",
  "jordan", "jules", "kelly", "kim", "morgan", "quinn", "reese", "riley", "robin", "rowan",
  "sage", "sam", "sasha", "taylor",
]);

/** Canonical portrait pins for recurring story mentors so they always match gender & identity. */
const PINNED_CAST_PORTRAIT_INDICES: Readonly<Record<string, number>> = {
  "mentor:tommy-reyes": 5,
  "mentor:margaret-chen": 6,
};

export function getMentorPortraitId(mentorName: string): string {
  const slug = mentorName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `mentor:${slug || "guide"}`;
}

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
  const pinned = PINNED_CAST_PORTRAIT_INDICES[entityId];
  if (pinned) {
    return `/images/portraits/cast/cast-${String(pinned).padStart(2, "0")}.webp`;
  }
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
