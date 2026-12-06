import type { GameState, InboxMessage, PlayerMovementEvent } from "@/engine/core/types";

/** A club offer can still fail its final ownership or affordability check. */
export function committedFreeAgentSigningNews(
  state: Pick<GameState, "freeAgentPool" | "inbox" | "players" | "clubs">,
  movements: readonly PlayerMovementEvent[],
): InboxMessage[] {
  const signings = movements.filter(move => move.type === "freeAgentSigning");
  if (!signings.length || !state.freeAgentPool) return [];
  const discovered = new Set(state.freeAgentPool.agents.filter(agent => agent.discoveredByScout).map(agent => agent.playerId));
  const announced = new Set((state.inbox ?? []).map(message => message.id));
  const messages: InboxMessage[] = [];
  for (const move of signings) {
    const player = state.players[move.playerId];
    const club = move.toClubId && state.clubs[move.toClubId];
    const id = `free-agent-signing:${move.id}`;
    if (!player || !club || !discovered.has(player.id) || announced.has(id)) continue;
    announced.add(id);
    messages.push({
      id, week: move.week, season: move.season, type: "event",
      title: `${player.firstName} ${player.lastName} Signs with ${club.name}`,
      body: `Free agent ${player.firstName} ${player.lastName} has signed with ${club.name}. He is no longer available.`,
      relatedEntityType: "player", relatedId: player.id, read: false, actionRequired: false,
    });
  }
  return messages;
}
