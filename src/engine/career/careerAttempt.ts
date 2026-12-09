import type { GameState } from "@/engine/core/types";
import { stableFingerprint } from "@/engine/run";

const ATTEMPT_ID = /^(?:career_[a-f0-9]{32}|legacy_[a-f0-9]{16})$/;

export function isCareerAttemptId(value: unknown): value is string {
  return typeof value === "string" && ATTEMPT_ID.test(value);
}

/** Attempt identity is independent of the seed and simulation randomness. */
export function createCareerAttemptId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return `career_${Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function careerAttemptIdOf(state: Pick<GameState, "careerAttemptId" | "createdAt" | "runManifest" | "scout">): string {
  return state.careerAttemptId ?? `legacy_${stableFingerprint({
    createdAt: state.createdAt,
    fingerprint: state.runManifest.fingerprint,
    scoutId: state.scout.id,
  })}`;
}

export interface CareerDismissal {
  attemptId: string;
  reason: "ironman-fired";
  scoutName: string;
  clubName: string;
  season: number;
  week: number;
}

export function createIronmanDismissal(state: GameState): CareerDismissal {
  const club = state.scout.currentClubId ? state.clubs[state.scout.currentClubId] : undefined;
  return {
    attemptId: careerAttemptIdOf(state),
    reason: "ironman-fired",
    scoutName: `${state.scout.firstName} ${state.scout.lastName}`.trim().slice(0, 128),
    clubName: club?.name.trim().slice(0, 128) || "Your club",
    season: state.currentSeason,
    week: state.currentWeek,
  };
}

export function isCareerDismissal(value: unknown): value is CareerDismissal {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Partial<CareerDismissal>;
  return isCareerAttemptId(row.attemptId) && row.reason === "ironman-fired"
    && typeof row.scoutName === "string" && row.scoutName.length > 0 && row.scoutName.length <= 128
    && typeof row.clubName === "string" && row.clubName.length > 0 && row.clubName.length <= 128
    && typeof row.season === "number" && Number.isSafeInteger(row.season) && row.season >= 1
    && typeof row.week === "number" && Number.isSafeInteger(row.week) && row.week >= 1;
}
