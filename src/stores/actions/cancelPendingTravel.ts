import type { GameState } from "@/engine/core/types";
import { applyBalanceTransaction } from "@/engine/finance/expenses";
import { normalizeCountryKey } from "@/lib/country";

/** Cancel once. Refund half the fare to the accounts used when booking. */
export function cancelPendingTravel(state: GameState): GameState {
  const booking = state.scout.travelBooking;
  if (!booking || booking.isAbroad) return state;
  const employerRefund = Math.floor((booking.employerPaid ?? 0) / 2);
  const personalRefund = Math.floor(booking.cost / 2) - employerRefund;
  const contract = state.scout.employmentContract;
  const assignment = state.activeInternationalAssignment;
  const cancelledAssignment = assignment && (booking.assignmentId
    ? assignment.id === booking.assignmentId
    : normalizeCountryKey(assignment.country) === normalizeCountryKey(booking.destinationCountry));
  return {
    ...state,
    scout: {
      ...state.scout,
      travelBooking: undefined,
      employmentContract: employerRefund && contract && contract.id === booking.employerContractId
        ? { ...contract, travelBudget: (contract.travelBudget ?? 0) + employerRefund }
        : contract,
    },
    finances: state.finances
      ? applyBalanceTransaction(state.finances, personalRefund, state.currentWeek, state.currentSeason,
          `Cancelled travel to ${booking.destinationCountry}`, undefined, undefined, "operatingCost")
      : state.finances,
    activeInternationalAssignment: cancelledAssignment ? null : assignment,
    internationalAssignments: cancelledAssignment && assignment.acceptedSeason === state.currentSeason
      && assignment.weekAvailable >= state.currentWeek - 1 && !state.internationalAssignments.some((offer) => offer.id === assignment.id)
      ? [...state.internationalAssignments, { ...assignment, acceptedSeason: undefined, acceptedWeek: undefined }]
      : state.internationalAssignments,
  };
}
