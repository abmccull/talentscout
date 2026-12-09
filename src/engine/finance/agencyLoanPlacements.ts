import type { GameDate, GameState, LoanDeal } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { readStoredLoanDeal, storedLoanId } from "../world/archivedLoanHistory";

export interface AgencyLoanPlacement {
  recommendationId: string;
  playerId: string;
  clubId: string;
  parentClubId: string;
  reportId: string;
  loanDealId: string;
  movementId: string;
  signed: GameDate;
  role?: LoanDeal["agreedPlayingTime"];
  clubLoanFee?: number;
  plannedReturn: GameDate;
}

/** A recommendation or even an accepted deal cannot stand in for a posted loan registration. */
function unrecorded(state: GameState): AgencyLoanPlacement[] {
  const known = state.placementFollowThrough?.loans;
  const eligible = (state.loanRecommendations ?? []).filter(r => r.agencyTrial?.status === "passed" && r.scoutId === state.scout.id
    && (r.status === "accepted" || r.status === "completed") && r.loanDealId && !known?.[r.loanDealId]);
  if (!eligible.length) return [];
  const deals = new Map([...(state.activeLoans ?? []), ...(state.loanHistory ?? [])].map(d => [storedLoanId(d),d]));
  const starts = new Map((state.playerMovementHistory ?? []).filter(m => m.type === "loanStart" && m.loanDealId).map(m => [m.loanDealId!,m]));
  const result: AgencyLoanPlacement[] = [];
  for (const rec of eligible) {
    const trial = rec.agencyTrial!, deal = readStoredLoanDeal(deals.get(rec.loanDealId!)), move = starts.get(rec.loanDealId!);
    if (!deal || !move || deal.playerId !== rec.playerId || move.playerId !== rec.playerId || deal.scoutId !== rec.scoutId
      || deal.parentClubId !== trial.ownerClubId || move.fromClubId !== deal.parentClubId || deal.loanClubId !== rec.targetClubId
      || move.toClubId !== deal.loanClubId || move.contractClubId !== deal.parentClubId
      || move.season !== deal.startSeason || move.week !== deal.startWeek || gameDateOrdinal(move) < gameDateOrdinal(trial.date)) continue;
    result.push({ recommendationId: rec.id, playerId: rec.playerId, clubId: deal.loanClubId, parentClubId: deal.parentClubId,
      reportId: trial.reportId, loanDealId: deal.id, movementId: move.id, signed: { season: move.season, week: move.week },
      role: deal.agreedPlayingTime, ...(move.fee !== undefined && Number.isFinite(move.fee) && move.fee >= 0 && { clubLoanFee: move.fee }),
      plannedReturn: { season: deal.endSeason, week: deal.endWeek } });
  }
  return result;
}

export function registeredAgencyLoans(state: GameState): AgencyLoanPlacement[] {
  return [...Object.values(state.placementFollowThrough?.loans ?? {}), ...unrecorded(state)];
}

export function retainRegisteredAgencyLoans(state: GameState): GameState {
  const found = unrecorded(state);
  if (!found.length) return state;
  return { ...state, placementFollowThrough: { ...state.placementFollowThrough, loans: {
    ...state.placementFollowThrough?.loans, ...Object.fromEntries(found.map(r => [r.loanDealId,r])),
  } } };
}
