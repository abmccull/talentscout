import type { GameState, InboxMessage } from "@/engine/core/types";
import { resolvePlayerEntity } from "@/lib/playerResolution";

export function projectWatchlistAlerts(before: GameState, after: GameState): InboxMessage[] {
  if (!before.watchlist?.length) return [];
  const messages: InboxMessage[] = [];
  const existing = new Set(after.inbox.map((message) => message.id));
  for (const entityId of before.watchlist) {
    const previous = resolvePlayerEntity(before, entityId);
    if (!previous) continue;
    const current = resolvePlayerEntity(after, previous.playerId);
    if (!current || current.isRetired) continue;
    const player = current.player;
    const name = `${player.firstName} ${player.lastName}`;
    function add(type: InboxMessage["type"], title: string, body: string) {
      const id = `watchlist-${type}-${player.id}-s${after.currentSeason}w${after.currentWeek}`;
      if (existing.has(id)) return;
      existing.add(id);
      messages.push({
        id, week: after.currentWeek, season: after.currentSeason, type, title, body,
        read: false, actionRequired: false, relatedId: player.id, relatedEntityType: "player",
      });
    }
    const previousClub = previous.unsignedYouth?.placedClubId || previous.player.clubId;
    const currentClub = current.unsignedYouth?.placedClubId || player.clubId;
    if (previousClub !== currentClub && after.clubs[currentClub]) {
      add("transferUpdate", `${name} joined ${after.clubs[currentClub].name}`,
        `Your shortlisted player has moved to ${after.clubs[currentClub].name}.`);
    }
    if (!(previous.player.injured || previous.player.injuryWeeksRemaining > 0)
      && (player.injured || player.injuryWeeksRemaining > 0)) {
      add("health", `${name} is injured`, "Your shortlisted player could miss an upcoming watch through injury.");
    }
    if (previous.player.form < 2 && player.form >= 2) {
      add("performance", `${name} is in strong form`, "Recent performances have moved your shortlisted player into strong form.");
    }
  }
  return messages;
}
