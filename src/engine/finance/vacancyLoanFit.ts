import type { GameState } from "../core/types";
import { isLoanEligible } from "../world/loans";
import { supportsVacancyLoanRole } from "../transfers/vacancyLoanRole";

/** Used for a representative's conditional indication; it cannot reserve the slot or commit either club. */
export function seniorLoanRoleInterest(state: GameState, playerId: string, clubId: string): boolean {
  const call = state.finances?.seniorScoutingCall;
  if (call?.kind !== "openVacancy" || call.clubId !== clubId) return false;
  const player = state.players[playerId], borrower = state.clubs[clubId];
  const owner = player && state.clubs[player.contractClubId ?? player.clubId];
  return !!(player && borrower && owner && owner.id !== borrower.id &&
    isLoanEligible(player, owner, state.players, state.currentSeason) &&
    supportsVacancyLoanRole(state, player, owner, borrower, call.position));
}
