import type { GameState, InboxMessage } from "@/engine/core/types";
import { countryKeyFromNationality, normalizeCountryKey } from "@/lib/country";
import {
  resolvePlayerMovements,
  type LifecycleResolution,
  type PlayerMovementIntent,
} from "@/engine/world/playerLifecycle";
import { createFreeAgentFromPlayer, type ContractExpiryResult } from "./expiry";

/** Resolve expiring ownership after transfers/loan returns have actually settled.
 * Offers are already decided: no new randomness or unaffordable forced renewal.
 * A returned loan can still renew; a rejected renewal must end in a release.
 */
export function settleSeasonContracts(
  initial: LifecycleResolution,
  decisions: Pick<ContractExpiryResult, "renewals" | "releasedPlayers"> | undefined,
  context: Pick<GameState, "currentWeek" | "currentSeason" | "leagues"> & Partial<Pick<GameState, "watchlist">>,
  seasonLength: number,
): LifecycleResolution & { messages: InboxMessage[] } {
  let result = initial;
  const ownerOf = (player: GameState["players"][string]) =>
    player.contractClubId ?? player.loanParentClubId ?? player.clubId;
  const apply = (intents: PlayerMovementIntent[]) => {
    if (intents.length === 0) return;
    const next = resolvePlayerMovements(result.state, intents,
      context.currentWeek, context.currentSeason, seasonLength);
    result = { state: next.state, applied: [...result.applied, ...next.applied],
      rejected: [...result.rejected, ...next.rejected] };
  };

  apply((decisions?.renewals ?? []).flatMap((renewal): PlayerMovementIntent[] => {
    const player = result.state.players[renewal.playerId];
    return player && ownerOf(player) === renewal.clubId
      && player.contractExpiry <= context.currentSeason
      ? [{ ...renewal, type: "contractRenewal", reason: "Season-end renewal after movement settlement" }]
      : [];
  }));

  const pendingReleases = Object.values(result.state.players).filter((player) =>
    ownerOf(player) && result.state.clubs[ownerOf(player)]
    && Number.isInteger(player.contractExpiry) && player.contractExpiry <= context.currentSeason);
  const availableRecords = new Map((decisions?.releasedPlayers ?? []).map((agent) => [agent.playerId, agent]));
  for (const player of pendingReleases) {
    const club = result.state.clubs[ownerOf(player)];
    const country = normalizeCountryKey(context.leagues[club.leagueId]?.country)
      ?? countryKeyFromNationality(player.nationality) ?? "england";
    availableRecords.set(player.id, createFreeAgentFromPlayer(player, club, context.currentSeason, country));
  }
  apply(pendingReleases.map((player) => ({ type: "release", playerId: player.id,
    fromClubId: ownerOf(player), reason: "Contract expired without an affordable completed renewal" })));

  // Index only committed releases. A proposed release superseded by retirement
  // or a transfer must not inflate the pool or its seasonal release counter.
  const existing = new Set(result.state.freeAgentPool.agents.map((agent) => agent.playerId));
  const added = result.applied.flatMap((movement) => {
    const agent = availableRecords.get(movement.playerId);
    const player = result.state.players[movement.playerId];
    if (movement.type !== "release" || !agent || !player || ownerOf(player)
      || existing.has(player.id)) return [];
    existing.add(player.id);
    return [agent];
  });
  if (added.length > 0) result = { ...result, state: { ...result.state, freeAgentPool: {
    ...result.state.freeAgentPool,
    agents: [...result.state.freeAgentPool.agents, ...added],
    totalReleasedThisSeason: result.state.freeAgentPool.totalReleasedThisSeason + added.length,
  } } };

  // Market-clearing settlement: when a large wave of unrenewed contracts pushes
  // the free-agent pool past sustainable capacity, exit the weakest unclaimed
  // outfield journeymen through canonical lifecycle movements (never touching
  // keepers, scout-discovered leads, watchlisted players, or active offers).
  const activeCount = Object.keys(result.state.players).length;
  const maxPoolAfterSettlement = Math.max(480, Math.round(activeCount * 0.115));
  if (result.state.freeAgentPool.agents.length > maxPoolAfterSettlement) {
    const watchlistSet = new Set(context.watchlist ?? []);
    const excess = result.state.freeAgentPool.agents.length - maxPoolAfterSettlement;
    const exitCandidates = result.state.freeAgentPool.agents
      .filter((agent) => {
        if (agent.status !== "available" || agent.discoveredByScout || agent.npcInterest.length > 0) return false;
        if (watchlistSet.has(agent.playerId)) return false;
        const player = result.state.players[agent.playerId];
        return Boolean(player && player.position !== "GK" && !ownerOf(player));
      })
      .sort((a, b) => {
        const pa = result.state.players[a.playerId]!;
        const pb = result.state.players[b.playerId]!;
        const scoreA = pa.currentAbility - a.weeksInPool * 4 - (pa.age >= 30 ? 20 : 0);
        const scoreB = pb.currentAbility - b.weeksInPool * 4 - (pb.age >= 30 ? 20 : 0);
        return scoreA - scoreB || a.playerId.localeCompare(b.playerId);
      })
      .slice(0, excess);

    if (exitCandidates.length > 0) {
      apply(exitCandidates.map((agent) => {
        const player = result.state.players[agent.playerId];
        return {
          type: player && player.age > 32 ? "retirement" : "footballExit",
          playerId: agent.playerId,
          reason: player && player.age > 32
            ? "Retired after season-end contract expiry"
            : "Left full-time football after season-end release",
        };
      }));
    }
  }

  const remainingPoolIds = new Set(result.state.freeAgentPool.agents.map((agent) => agent.playerId));
  const messages: InboxMessage[] = added.flatMap((agent) => {
    if (!remainingPoolIds.has(agent.playerId)) return [];
    const player = result.state.players[agent.playerId];
    if (!player || (player.currentAbility <= 65 && !context.watchlist?.includes(player.id))) return [];
    return [{
      id: `contract-release:${context.currentSeason}:${context.currentWeek}:${player.id}`,
      week: context.currentWeek, season: context.currentSeason, type: "event",
      title: `${player.firstName} ${player.lastName} Released`,
      body: `${player.firstName} ${player.lastName} (${player.age}, ${player.position}) has left ${result.state.clubs[agent.releasedFrom]?.name ?? "the club"} after the contract expired and is available as a free agent.`,
      read: false, actionRequired: false, relatedId: player.id, relatedEntityType: "player",
    }];
  });
  return { ...result, messages };
}
