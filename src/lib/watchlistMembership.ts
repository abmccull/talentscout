import type { GameState, Position } from "@/engine/core/types";
import { revealGamePortraits } from "@/engine/players/portraits/gameIntegration";
import type { ResolvedPlayerEntity } from "./playerResolution";

export function updateWatchlistMembership(state: GameState, player: ResolvedPlayerEntity, track: boolean): GameState {
  const matches = (id: string) => id === player.playerId || id === player.unsignedYouth?.id;
  if (state.watchlist.some(matches) === track) return state;
  const watchlist = track ? [...state.watchlist, player.playerId] : state.watchlist.filter(id => !matches(id));
  let shadowSquad = state.shadowSquad;
  if (!track && shadowSquad) {
    shadowSquad = { ...shadowSquad };
    for (const position of Object.keys(shadowSquad) as Position[]) {
      const choices = { ...shadowSquad[position] };
      if (choices.firstChoice === player.playerId) delete choices.firstChoice;
      if (choices.cover === player.playerId) delete choices.cover;
      if (choices.firstChoice || choices.cover) shadowSquad[position] = choices;
      else delete shadowSquad[position];
    }
  }
  let watchlistTags = state.watchlistTags;
  if (track && watchlistTags?.[player.playerId] === "passedForNow") {
    watchlistTags = { ...watchlistTags, [player.playerId]: "track" };
  }
  return revealGamePortraits({ ...state, watchlist, watchlistTags, shadowSquad }, track ? [player.playerId] : [], "tracked");
}
