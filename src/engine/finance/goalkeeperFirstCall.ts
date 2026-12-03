import type { GameState } from "../core/types";
import { normalizeCountryKey } from "@/lib/country";

/** First call covers unsigned players in the contracted position and country until a closed vacancy or the agreed deadline. */
export function goalkeeperFirstCallClub(state: GameState, playerId: string): string | undefined {
  const m = state.finances?.goalkeeperMandate;
  if (
    !m ||
    (m.status !== "accepted" && m.status !== "answered") ||
    m.vacancy === "filled" ||
    state.currentSeason !== m.season ||
    state.currentWeek > m.deadlineWeek ||
    state.scout.careerPath !== "independent"
  )
    return;
  const youth =
    state.unsignedYouth?.[playerId] ?? Object.values(state.unsignedYouth ?? {}).find((y) => y.player.id === playerId);
  if (
    youth &&
    !youth.placed &&
    !youth.retired &&
    youth.player.position === (m.keeper.position ?? "GK") &&
    normalizeCountryKey(youth.country) === m.country
  )
    return m.clubId;
}
export function conflictsWithGoalkeeperFirstCall(state: GameState, playerId: string, clubId: string): boolean {
  const first = goalkeeperFirstCallClub(state, playerId);
  return !!first && first !== clubId;
}
