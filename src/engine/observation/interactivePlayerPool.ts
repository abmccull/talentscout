import type { DayResult, GameState } from "../core/types";
import { ACTIVITY_MODE_MAP } from "./types";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";

export type SessionPlayerPoolEntry = {
  playerId: string;
  name: string;
  position: string;
};

export function buildInteractivePlayerPool(
  dayResult: DayResult | undefined,
  gameState: GameState | null,
): SessionPlayerPoolEntry[] {
  if (!dayResult?.activity || !gameState) return [];

  const groundRoster = dayResult.activity.groundRoster;
  const present = groundRoster && new Set(groundRoster);
  const poolById = new Map<string, SessionPlayerPoolEntry>();
  const addPlayer = (
    playerId: string | undefined,
    name: string | undefined,
    position: string | undefined,
  ) => {
    if (!playerId || !name || !position || (present && !present.has(playerId))) return;
    if (!poolById.has(playerId)) {
      poolById.set(playerId, { playerId, name, position });
    }
  };

  for (const obs of dayResult.observations) {
    addPlayer(obs.playerId, obs.playerName, obs.position ?? "UNK");
  }

  const targetId = dayResult.activity.targetId;
  if (targetId && dayResult.activity.type !== "attendMatch") {
    const resolved = resolvePlayerEntity(gameState, targetId);
    if (resolved) {
      addPlayer(
        resolved.player.id,
        `${resolved.player.firstName} ${resolved.player.lastName}`,
        resolved.player.position,
      );
    }
  }

  const focusedIds = dayResult.interaction?.focusedPlayerIds
    ?? (dayResult.interaction?.focusedPlayerId ? [dayResult.interaction.focusedPlayerId] : []);
  for (const focusedId of focusedIds) {
    const resolved = resolvePlayerEntity(gameState, focusedId);
    if (resolved) {
      addPlayer(
        resolved.player.id,
        `${resolved.player.firstName} ${resolved.player.lastName}`,
        resolved.player.position,
      );
    }
  }

  if (groundRoster) {
    const known = knownScoutingIds(gameState);
    const named = new Set([...(dayResult.activity.hostIntroductions ?? []), ...(dayResult.activity.identifiableYouthIds ?? [])]);
    for (const id of groundRoster.filter(id => known.has(id) || named.has(id))) {
      const player = resolvePlayerEntity(gameState, id)?.player;
      if (player) addPlayer(player.id, player.firstName + " " + player.lastName, player.position);
    }
    return [...poolById.values()];
  }
  if (dayResult.activity.type === "attendMatch" && targetId) {
    const ratings = gameState.matchRatings[targetId];
    for (const playerId of Object.keys(ratings ?? {})) {
      const player = resolvePlayerEntity(gameState, playerId)?.player;
      if (player) addPlayer(player.id, player.firstName + " " + player.lastName, player.position);
    }
  }

  if (poolById.size === 0 && !dayResult.activity.eyeTestFollowUp && !dayResult.activity.commissionVisitId && !dayResult.activity.fieldVisitReturn &&
    ACTIVITY_MODE_MAP[dayResult.activity.type] !== "fullObservation") {
    const knownIds = new Set([
      ...gameState.watchlist,
      ...gameState.discoveryRecords.map((entry) => entry.playerId),
      ...Object.values(gameState.observations).map((entry) => entry.playerId),
      ...Object.values(gameState.reports).map((entry) => entry.playerId),
      ...Object.values(gameState.unsignedYouth)
        .filter((youth) => youth.discoveredBy.includes(gameState.scout.id))
        .map((youth) => youth.player.id),
    ]);
    for (const playerId of knownIds) {
      const known = resolvePlayerEntity(gameState, playerId)?.player;
      if (known) addPlayer(known.id, `${known.firstName} ${known.lastName}`, known.position);
      if (poolById.size >= 12) break;
    }
  }

  return [...poolById.values()].slice(0, 16);
}

export function resolveSessionTargetId(
  dayResult: DayResult | undefined,
  playerPool: SessionPlayerPoolEntry[],
  gameState: GameState | null,
): string | undefined {
  if (!dayResult?.activity || playerPool.length === 0) return undefined;
  const allowed = new Set(playerPool.map((p) => p.playerId));
  const selectedFocusIds = dayResult.interaction?.focusedPlayerIds ?? [];
  for (const focusId of selectedFocusIds) {
    if (allowed.has(focusId)) return focusId;
  }
  if (dayResult.interaction?.focusedPlayerId && allowed.has(dayResult.interaction.focusedPlayerId)) {
    return dayResult.interaction.focusedPlayerId;
  }
  if (dayResult.activity.targetId && allowed.has(dayResult.activity.targetId)) {
    return dayResult.activity.targetId;
  }
  if (dayResult.observations[0]?.playerId && allowed.has(dayResult.observations[0].playerId)) {
    return dayResult.observations[0].playerId;
  }
  const canonicalTarget = gameState && dayResult.activity.targetId
    ? resolvePlayerEntity(gameState, dayResult.activity.targetId)?.player.id : undefined;
  return canonicalTarget && allowed.has(canonicalTarget) ? canonicalTarget : undefined;
}
