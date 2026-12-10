import type { GameState, Player } from "@/engine/core/types";
import type { PlayerPortraitState, VisibilityReason } from "./types";

export interface FilmPortraitAppearanceLike {
  skin: number;
  hair: number;
  cut: number;
}

export interface PortraitRuntime {
  revealGamePortraits: (
    state: GameState,
    entityIds: readonly string[],
    reason: VisibilityReason,
    visibleSnapshots?: readonly Player[],
  ) => GameState;
  revealLoadedGamePortraits: (state: GameState) => GameState;
  filmPortraitAppearance?: (
    ledger: PlayerPortraitState | undefined,
    playerId: string,
    age?: number,
  ) => FilmPortraitAppearanceLike | undefined;
}

let installedRuntime: PortraitRuntime | null = null;

/**
 * Installs the bundled portrait catalog integration once gameplay chunks load,
 * keeping the 800KB+ portrait runtime catalog out of the initial /play menu bundle.
 */
export function installPortraitRuntime(runtime: PortraitRuntime): void {
  installedRuntime = runtime;
}

export function revealGamePortraits(
  state: GameState,
  entityIds: readonly string[],
  reason: VisibilityReason,
  visibleSnapshots: readonly Player[] = [],
): GameState {
  return installedRuntime
    ? installedRuntime.revealGamePortraits(state, entityIds, reason, visibleSnapshots)
    : state;
}

export function revealLoadedGamePortraits(state: GameState): GameState {
  return installedRuntime
    ? installedRuntime.revealLoadedGamePortraits(state)
    : state;
}

export function resolveFilmPortraitAppearance(
  ledger: PlayerPortraitState | undefined,
  playerId: string,
  age?: number,
): FilmPortraitAppearanceLike | undefined {
  return installedRuntime?.filmPortraitAppearance?.(ledger, playerId, age);
}

/** Only the portrait ledger may have changed while a football worker was running. */
export function isPortraitOnlyStateChange(source: GameState, current: GameState | null): boolean {
  if (!current) return false;
  if (source === current) return true;
  return [...new Set([...Object.keys(source), ...Object.keys(current)])]
    .filter((key) => key !== "playerPortraits")
    .every((key) => Object.is(source[key as keyof GameState], current[key as keyof GameState]));
}
