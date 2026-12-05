import type { Club, GameState, UnsignedYouth } from "../core/types";
import type { GoalkeeperMandate } from "../core/types/goalkeeperMandate";
import { getEligibleClubsForPlacement } from "../youth/placement";
import { normalizeCountryKey } from "@/lib/country";

/** Identifying a possible trialist and disclosing a formal recommendation are separate decisions. */
export function isKnownAcademyAlternative(state: GameState, mandate: GoalkeeperMandate, club: Club, youth: UnsignedYouth) {
  return youth.player.id !== mandate.keeper.playerId && !youth.placed && !youth.retired
    && youth.discoveredBy.includes(state.scout.id) && youth.player.position === (mandate.keeper.position ?? "GK")
    && normalizeCountryKey(youth.country) === mandate.country
    && getEligibleClubsForPlacement(youth, [club], state.scout, state.leagues).length > 0;
}
