import type { GameState } from "@/engine/core/types";
import { getSeasonLength } from "@/engine/core/gameDate";
import { collectCausallyReferencedPlayerIds } from "@/engine/world/saveRetention";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld, type PlayerMovementIntent } from "@/engine/world/playerLifecycle";
import { UNSIGNED_YOUTH_MAX_COMPLETED_SEASONS } from "@/engine/youth/generation";

/** Repair supported careers written while closed opportunities could outlive their registration window. */
export function reconcileSavedYouthOpportunities(state: GameState): GameState {
  const closed = Object.entries(state.unsignedYouth).filter(([, youth]) => {
    if (youth.placed || youth.retired) return Boolean(state.players[youth.player.id] || state.retiredPlayers?.[youth.player.id]);
    // Only seasons already completed count. A fourth-season offer can still succeed before rollover.
    return state.currentSeason - youth.generatedSeason >= UNSIGNED_YOUTH_MAX_COMPLETED_SEASONS;
  });
  if (!closed.length) return state;

  const unsignedYouth = { ...state.unsignedYouth };
  const lifecycle = getLifecycleWorld(state);
  const players = { ...lifecycle.players };
  const exits: PlayerMovementIntent[] = [];
  const tracked = collectCausallyReferencedPlayerIds(state);
  for (const [id, youth] of closed.sort(([a], [b]) => a.localeCompare(b))) {
    delete unsignedYouth[id];
    const playerId = youth.player.id;
    if (players[playerId] || lifecycle.retiredPlayers[playerId] || (!tracked.has(playerId) && !tracked.has(id))) continue;
    players[playerId] = { ...youth.player, clubId: "", contractClubId: undefined, contractExpiry: 0, wage: 0 };
    exits.push({ type: "footballExit", playerId, reason: "Unsigned prospect opportunity expired before this save was loaded" });
  }
  const repaired = { ...state, unsignedYouth };
  if (!exits.length) return repaired;
  const resolution = resolvePlayerMovements({ ...lifecycle, players }, exits, state.currentWeek, state.currentSeason,
    getSeasonLength(state.fixtures, state.currentSeason));
  return withLifecycleWorld(repaired, resolution.state);
}
