import type { GameState, TournamentEvent } from "../core/types";
import { getSeasonalScoutingCostMultiplier } from "../core/seasonEventModifiers";
import { getActiveWorldShockModifiers } from "../world/worldShocks";
import { hasShowcaseAccreditationPass } from "./equipmentTools";
import { getScoutHomeCountry } from "../world/travel";
import { deriveRegionalPresence } from "../world/regionalPresence";
import { getContextualEquipmentBonuses } from "./equipmentBonuses";

/** Payable once, upon attending a booked competition. The international travel booking itself was prepaid. */
export function getTournamentVisitCosts(state: GameState, competition: TournamentEvent) {
  const costs: { amount: number; description: string; referenceId: string }[] = [];
  if (competition.attended || !state.finances) return costs;
  const passDiscount = hasShowcaseAccreditationPass(state) ? 0.65 : 1;
  const seasonalCostMultiplier = getSeasonalScoutingCostMultiplier(state) * passDiscount;
  const travelShockMultiplier = getActiveWorldShockModifiers(state).scoutingCostMultiplier;
  if (competition.travelCost) {
    const presence = deriveRegionalPresence(state, competition.country);
    const equipment = state.finances.equipment;
    const discount = equipment ? getContextualEquipmentBonuses(equipment.loadout, {
      scoutHomeCountry: getScoutHomeCountry(state.scout), country: competition.country,
    }).travelCostReduction : 0;
    costs.push({
      amount: -Math.round(
        competition.travelCost
        * presence.effects.travelCostMultiplier
        * (1 - discount)
        * seasonalCostMultiplier
        * travelShockMultiplier,
      ),
      description: `Travel + accommodation: ${competition.name} (${presence.accessTier} regional route)`,
      referenceId: `competition-visit:${competition.id}:travel`,
    });
  }
  if (competition.organizationCost) costs.push({
    amount: -Math.round(competition.organizationCost * seasonalCostMultiplier),
    description: competition.sourceLeagueId ? `Local circuit admission: ${competition.name}` : `Organization cost: ${competition.name}`,
    referenceId: `competition-visit:${competition.id}:organisation`,
  });
  return costs;
}
