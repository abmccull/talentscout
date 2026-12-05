import type { GameState, LoanDeal, Player } from "@/engine/core/types";
import { gameWeeksBetweenWithSeasonLength, getSeasonLength } from "@/engine/core/gameDate";
import { assessClubAffordabilityFromContext, buildClubAffordabilityContext, getOutstandingLoanWages } from "@/engine/finance/clubEconomics";
import { listRegisteredAtClub, COMPETITIVE_REGISTERED_FLOOR } from "@/engine/match/eligibleRoster";
import type { RNG } from "@/engine/rng";
import { calculateLoanTerms, findLoanDestination, isLoanEligible } from "@/engine/world/loans";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld } from "@/engine/world/playerLifecycle";
import { NPC_ACCEPTANCE_CHANCE } from "./pool";

const OUTFIELD_PLACES = COMPETITIVE_REGISTERED_FLOOR - 1;

function openingNeed(squad: readonly Player[], keeper: boolean): boolean {
  return keeper ? !squad.some(player => player.position === "GK")
    : squad.filter(player => player.position !== "GK").length < OUTFIELD_PLACES;
}

/** After funding and academy intake, approach existing reserves for unfilled places in the opening XI. */
export function recruitOpeningLoans(initial: GameState, rng: RNG): GameState {
  let state = initial;
  const targets = Object.values(state.clubs).filter(club => {
    const squad = listRegisteredAtClub(club, state.players);
    return club.budget > 0 && squad.length < 30 && (openingNeed(squad, true) || openingNeed(squad, false));
  });
  if (!targets.length) return state;

  const funding = buildClubAffordabilityContext(state.clubs, state.players, {
    currentWeek: state.currentWeek, currentSeason: state.currentSeason,
  });
  const reserveIds = Object.values(state.players).filter(player => player.age >= 18 && player.age < 26
    && !player.onLoan && !player.injured && (state.disciplinaryRecords?.[player.id]?.suspensionWeeksRemaining ?? 0) === 0
    && player.clubId && player.clubId === (player.contractClubId ?? player.clubId)
    && player.contractExpiry > state.currentSeason + 1).map(player => player.id).sort();
  const seasonLength = getSeasonLength(state.fixtures, state.currentSeason);
  const watched = new Set([...Object.values(state.observations ?? {}), ...Object.values(state.reports ?? {})]
    .map(record => record.playerId));

  for (const target of rng.shuffle(targets.sort((a, b) => a.id.localeCompare(b.id)))) {
    let approaches = 0;
    for (const keeper of [true, false]) {
      let host = state.clubs[target.id];
      const squad = listRegisteredAtClub(host, state.players);
      if (squad.length >= 30 || !openingNeed(squad, keeper)) continue;
      const matching = reserveIds.filter(id => (state.players[id].position === "GK") === keeper);
      for (const id of rng.shuffle(matching)) {
        if (approaches >= 33) break;
        const player = state.players[id];
        const parent = state.clubs[player.clubId];
        if (!parent || parent.id === host.id || !isLoanEligible(player, parent, state.players, state.currentSeason)) continue;
        const remaining = [...new Set(parent.playerIds)].filter(member => member !== id)
          .map(member => state.players[member]).filter(member => member && member.clubId === parent.id);
        if (remaining.filter(member => member.age >= 18).length < 18
          || openingNeed(remaining, true) || openingNeed(remaining, false)) continue;
        const availableCover = listRegisteredAtClub(parent, state.players).filter(member =>
          member.id !== id && !member.injured && (state.disciplinaryRecords?.[member.id]?.suspensionWeeksRemaining ?? 0) === 0);
        if (openingNeed(availableCover, true) || openingNeed(availableCover, false)) continue;
        if (!findLoanDestination(player, parent, { [host.id]: host }, state.players, rng, state.leagues)) continue;
        const terms = calculateLoanTerms(player, parent, host, state.currentWeek, state.currentSeason, rng, seasonLength);
        const weeks = gameWeeksBetweenWithSeasonLength({ week: terms.startWeek, season: terms.startSeason },
          { week: terms.endWeek, season: terms.endSeason }, seasonLength);
        const weeklyShare = Math.round(player.wage * terms.wageContribution / 100);
        const available = assessClubAffordabilityFromContext(funding[host.id], {
          upfrontCost: terms.loanFee, weeklyObligationCommitment: weeklyShare,
          contingentReserve: getOutstandingLoanWages(host) + weeklyShare * weeks,
        });
        if (!available.affordable) continue;
        approaches++;
        if (!rng.chance(NPC_ACCEPTANCE_CHANCE)) continue;

        const deal: LoanDeal = { ...terms, id: `opening-loan:${state.currentSeason}:${host.id}:${id}`,
          status: "active", agreedPlayingTime: "regular", startCurrentAbility: player.currentAbility,
          performanceRecord: { appearances: 0, goals: 0, assists: 0, avgRating: 6, developmentDelta: 0,
            parentClubSatisfaction: 50, loanClubSatisfaction: 50 } };
        const settled = resolvePlayerMovements(getLifecycleWorld(state), [
          { type: "loanStart", playerId: id, deal, reason: "Season-opening squad vacancy agreement" },
        ], state.currentWeek, state.currentSeason, seasonLength);
        if (!settled.applied.length) continue;
        state = withLifecycleWorld(state, settled.state);
        funding[parent.id].club = state.clubs[parent.id];
        funding[host.id].club = state.clubs[host.id];
        funding[host.id].currentWeeklyCommitment += weeklyShare;
        if (watched.has(id)) state = { ...state, inbox: [...state.inbox, {
          id: `opening-loan-notice:${deal.id}`, type: "transferUpdate", week: state.currentWeek, season: state.currentSeason,
          title: `Loan Move: ${player.firstName} ${player.lastName}`,
          body: `${player.firstName} ${player.lastName} has joined ${host.name} on loan from ${parent.name} until week ${deal.endWeek} of season ${deal.endSeason}.`,
          read: false, actionRequired: false, relatedEntityType: "player", relatedId: id,
        }] };
        host = state.clubs[target.id];
        const filled = listRegisteredAtClub(host, state.players);
        if (filled.length >= 30 || !openingNeed(filled, keeper)) break;
      }
    }
  }
  return state;
}
