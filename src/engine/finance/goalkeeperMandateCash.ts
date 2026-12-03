import type { FinancialRecord, GameState, GameDate } from "../core/types";
import type { MandateVisit } from "../core/types/goalkeeperMandate";
import { mandateRoleName, mandateVisitSubject, MANDATE_TRAVEL } from "./mandateTerms";
import { applyBalanceTransaction } from "./expenses";

export { MANDATE_TRAVEL } from "./mandateTerms";
export function getMandateCashEvents(
  state: GameState,
): { date: GameDate; label: string; amount: number; requiresAvailableCash?: boolean }[] {
  const mandate = state.finances?.goalkeeperMandate;
  const receipts =
    mandate?.advice && mandate.advice.assessmentEarned !== false && !mandate.assessmentPaid
      ? [
          {
            date: { season: mandate.season, week: mandate.deadlineWeek + 1 },
            label: "Earned " + mandateRoleName(mandate) + " assessment fee",
            amount: mandate.assessmentFee,
          },
        ]
      : [];
  return receipts.concat(
    (mandate?.visits ?? []).flatMap((visit) => {
      const label = mandateVisitSubject(mandate!, visit).name + " at " + visit.ground.groundName;
      if (visit.status === "booked")
        return [
          {
            date: { season: visit.season, week: visit.week },
            label: "Trip and cover for " + label,
            amount: -(MANDATE_TRAVEL + (visit.coverFee ?? 0)),
            requiresAvailableCash: visit.cover !== "owner",
          },
        ];
      if (visit.funded && visit.travelPaid && !visit.reimbursed)
        return [
          {
            date: { season: visit.season, week: visit.week + 1 },
            label: "Earned visit expenses for " + label,
            amount: visit.travelPaid,
          },
        ];
      return [];
    }),
  );
}

export function postMandateTravel(
  finances: FinancialRecord,
  visit: MandateVisit,
  clubId: string,
  reimbursement: boolean,
) {
  const amount = reimbursement ? (visit.travelPaid ?? 0) : -MANDATE_TRAVEL;
  const key = visit.id + (reimbursement ? "/expenses-received" : "/trip");
  if (!amount || finances.transactions.some((t) => t.referenceId === key)) return finances;
  const movement = applyBalanceTransaction(
    finances,
    amount,
    visit.week + Number(reimbursement),
    visit.season,
    (reimbursement ? "Club reimbursed travel to " : "Travel to ") + visit.ground.groundName,
    key,
  );
  const tx = movement.transactions.at(-1)!;
  return {
    ...movement,
    transactions: [
      ...movement.transactions.slice(0, -1),
      {
        ...tx,
        category: reimbursement ? ("clientRevenue" as const) : ("operatingCost" as const),
        ...(reimbursement && { counterpartyId: clubId }),
      },
    ],
  };
}
