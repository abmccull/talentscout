import type { Club, GameState, Player, Position } from "../core/types";
import { assessTransferPlayerWillingness, assessTransferRegistrationFit } from "./transferAgreement";

/** Terms the player keeps under a loan, and the role the borrowing club's depth can actually support. */
export function supportsVacancyLoanRole(state: GameState, player: Player, owner: Club, borrower: Club, position: Position): boolean {
  if (player.age < 18 || player.injured || (player.position !== position && !player.secondaryPositions?.includes(position))) return false;
  const depth = borrower.playerIds.filter(id => state.players[id]?.position === position).length;
  const levelGap = owner.reputation - borrower.reputation;
  if (depth > 1 || levelGap < -10 || levelGap > 45) return false;
  const registration = assessTransferRegistrationFit({ player, buyingClub: borrower, sellingClub: owner, leagues: state.leagues });
  if (!registration.eligible) return false;
  return assessTransferPlayerWillingness({
    player, buyingClub: borrower, sellingClub: owner, state, registration,
    terms: { wage: player.wage, contractLength: player.contractExpiry - state.currentSeason, role: depth === 0 ? "key" : "regular" },
  }).willingToJoin;
}
