import type { GameState, HiddenIntel, Player, UnsignedYouth } from "@/engine/core/types";

export interface ResolvedPlayerEntity {
  player: Player;
  unsignedYouth: UnsignedYouth | null;
  playerId: string;
  sourceId: string;
  isUnsignedYouth: boolean;
  isRetired: boolean;
}

export function findUnsignedYouthByPlayerId(
  state: Pick<GameState, "unsignedYouth">,
  playerId: string,
): UnsignedYouth | null {
  return Object.values(state.unsignedYouth).find((youth) => youth.player.id === playerId) ?? null;
}

export function resolveUnsignedYouth(
  state: Pick<GameState, "unsignedYouth">,
  entityId: string,
): UnsignedYouth | null {
  return state.unsignedYouth[entityId] ?? findUnsignedYouthByPlayerId(state, entityId);
}

export function resolvePlayerEntity(
  state: Pick<GameState, "players" | "unsignedYouth"> & {
    retiredPlayers?: Record<string, Player>;
  },
  entityId: string,
): ResolvedPlayerEntity | null {
  const seniorPlayer = state.players[entityId];
  if (seniorPlayer) {
    return {
      player: seniorPlayer,
      unsignedYouth: null,
      playerId: seniorPlayer.id,
      sourceId: entityId,
      isUnsignedYouth: false,
      isRetired: false,
    };
  }

  const retiredPlayer = state.retiredPlayers?.[entityId];
  if (retiredPlayer) {
    return {
      player: retiredPlayer,
      unsignedYouth: null,
      playerId: retiredPlayer.id,
      sourceId: entityId,
      isUnsignedYouth: false,
      isRetired: true,
    };
  }

  const youth = resolveUnsignedYouth(state, entityId);
  if (!youth) return null;

  return {
    player: youth.player,
    unsignedYouth: youth,
    playerId: youth.player.id,
    sourceId: entityId,
    isUnsignedYouth: true,
    isRetired: youth.retired || Boolean(state.retiredPlayers?.[youth.player.id]),
  };
}

/** Entity IDs the scout can already identify from their own career. World rosters alone reveal nobody. */
export function knownScoutingIds(state: GameState, includeStaffProducts = true): Set<string> {
  const ids = new Set(state.watchlist ?? []);
  for (const id of Object.keys(state.followUpWatchHistory ?? {})) ids.add(id);
  if (state.scout?.primarySpecialization === "data") {
    for (const id of Object.keys(state.statisticalProfiles ?? {})) ids.add(id);
    for (const flag of state.anomalyFlags ?? []) ids.add(flag.playerId);
  }
  for (const id of Object.keys(state.followUpQuestions ?? {})) ids.add(id);
  for (const agent of state.freeAgentPool?.agents ?? []) {
    if (agent.discoveredByScout) ids.add(agent.playerId);
  }
  for (const introduction of Object.values(state.seniorIntroductions ?? {})) {
    if (introduction.scoutId === state.scout.id) ids.add(introduction.playerId);
  }
  for (const [id, tag] of Object.entries(state.watchlistTags ?? {})) {
    if (tag === "passedForNow") ids.add(id);
  }
  for (const id of Object.keys(state.privateProspectRatings ?? {})) ids.add(id);
  for (const visit of Object.values(state.fieldVisitRosters ?? {})) {
    for (const id of visit.playerIds) ids.add(id);
  }
  if (state.openingCase?.playerId && (
    state.openingCase.stage !== "observation" || (!state.activeObservationSession?.fieldAccount && state.activeObservationSession?.eyeTestVersion !== 1)
  )) ids.add(state.openingCase.playerId);
  for (const youth of Object.values(state.unsignedYouth ?? {})) {
    if (youth.discoveredBy?.includes(state.scout.id)) {
      ids.add(youth.id);
      ids.add(youth.player.id);
    }
  }
  for (const obs of Object.values(state.observations ?? {})) ids.add(obs.playerId);
  for (const report of Object.values(state.reports ?? {})) ids.add(report.playerId);
  for (const record of state.discoveryRecords ?? []) ids.add(record.playerId);
  for (const [id, intel] of Object.entries(state.contactIntel ?? {})) {
    if (intel.length) ids.add(id);
  }
  for (const entry of Object.values(state.scoutingCases ?? {})) ids.add(entry.playerId);
  for (const entry of state.alumniRecords ?? []) ids.add(entry.playerId);
  for (const placement of state.finances?.placementFeeRecords ?? []) ids.add(placement.playerId);
  for (const agreement of state.finances?.agencyPlacementAgreements ?? []) ids.add(agreement.playerId);
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    // New field accounts also carry private alias reconciliation. Only the witnessed
    // named roster and subsequent source-bound identifications are public.
    if (entry.fieldAccounts) {
      for (const fact of entry.fieldAccounts) if (fact.subject?.playerId) ids.add(fact.subject.playerId);
      for (const name of entry.fieldIdentifications ?? []) if (name.confirmed) ids.add(name.confirmed.playerId);
    } else for (const id of entry.playerIds ?? []) ids.add(id);
  }
  if (includeStaffProducts) {
    for (const product of state.finances?.staffWorkProducts ?? []) ids.add(product.playerId);
  }
  return ids;
}

export function getResolvedPlayerIds(
  state: Pick<GameState, "players" | "unsignedYouth"> & {
    retiredPlayers?: Record<string, Player>;
  },
  entityId: string,
): string[] {
  const resolved = resolvePlayerEntity(state, entityId);
  if (!resolved) return [entityId];

  const ids = new Set<string>([
    entityId,
    resolved.playerId,
    resolved.unsignedYouth?.id ?? "",
  ]);
  ids.delete("");
  return [...ids];
}

/** A personal source must already identify a player before their dossier can be surfaced by a career event. */
export function isPlayerVisibleToScout(state: GameState, playerId: string): boolean {
  const resolvedIds = new Set(getResolvedPlayerIds(state, playerId));
  if (Object.values(state.reflectionJournal ?? {}).some(entry =>
    entry.fieldIdentifications?.some(reply => reply.confirmed && resolvedIds.has(reply.confirmed.playerId)))) return true;
  const discoveryCredits = new Set(state.scout.discoveryCredits ?? []);
  for (const id of resolvedIds) {
    if (discoveryCredits.has(id)) return true;
    if ((state.contactIntel?.[id]?.length ?? 0) > 0) return true;
  }

  const resolvedEntity = resolvePlayerEntity(state, playerId);
  if (resolvedEntity?.unsignedYouth?.discoveredBy.includes(state.scout.id)) return true;

  if (Object.values(state.observations ?? {}).some((observation) =>
    observation.scoutId === state.scout.id && resolvedIds.has(observation.playerId),
  )) {
    return true;
  }

  if (Object.values(state.reports ?? {}).some((report) =>
    report.scoutId === state.scout.id && resolvedIds.has(report.playerId),
  )) {
    return true;
  }

  return false;
}

export function getResolvedContactIntel(
  state: Pick<GameState, "players" | "unsignedYouth" | "contactIntel"> & {
    retiredPlayers?: Record<string, Player>;
  },
  entityId: string,
): HiddenIntel[] {
  const deduped = new Map<string, HiddenIntel>();

  for (const id of getResolvedPlayerIds(state, entityId)) {
    for (const intel of state.contactIntel[id] ?? []) {
      const key = `${intel.playerId}:${intel.attribute}:${intel.hint}`;
      if (!deduped.has(key)) {
        deduped.set(key, intel);
      }
    }
  }

  return [...deduped.values()];
}

/** Historical naming never invents a replacement person after record pruning. */
export function resolvePlayerDisplayName(state: GameState, entityId: string): string {
  const player = resolvePlayerEntity(state, entityId)?.player;
  return player ? `${player.firstName} ${player.lastName}`
    : state.playerPortraits?.reservations["person:v1:" + entityId]?.displayName ?? "Unknown Player";
}
