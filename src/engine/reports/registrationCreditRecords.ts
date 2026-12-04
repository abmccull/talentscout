import type { GameState } from "../core/types";
import type { SigningCredit } from "../core/types/signingCredit";
import { gameDateOrdinal } from "../core/gameDate";

export function registrationCredits(state: GameState): SigningCredit[] {
  const credits = new Map<string, SigningCredit>();
  const today = gameDateOrdinal({ season:state.currentSeason,week:state.currentWeek });
  function retain(c: SigningCredit,sourceId: string,clubId: string) {
    if (c.scoutId === state.scout.id && c.sourceId === sourceId && c.clubId === clubId && c.movementId && c.playerName && c.playerId
      && Number.isInteger(c.season) && c.season > 0 && Number.isInteger(c.week) && c.week > 0 && gameDateOrdinal(c) <= today
      && Number.isFinite(c.delta) && c.delta >= 0) credits.set(c.movementId,c);
  }
  for (const intro of Object.values(state.seniorIntroductions ?? {})) {
    const c = intro.signingCredit;
    if (c && intro.status === "registered" && intro.movementId === c.movementId && intro.playerId === c.playerId
      && intro.scoutId === c.scoutId && intro.resolved && gameDateOrdinal(intro.resolved) === gameDateOrdinal(c)) retain(c,intro.id,intro.clubId);
  }
  for (const pitch of Object.values(state.placementReports ?? {})) {
    const c = pitch.signingCredit;
    if (c && pitch.clubResponse === "accepted" && pitch.scoutId === c.scoutId) retain(c,pitch.id,pitch.targetClubId);
  }
  for (const delivery of Object.values(state.reportDeliveries ?? {})) {
    const c = delivery.signingCredit;
    if (!c || !delivery.reportId || c.reportId !== delivery.reportId) continue;
    const report = state.reports?.[c.reportId];
    if (!report || (report.playerId === c.playerId && report.scoutId === c.scoutId)) retain(c,delivery.id,delivery.clubId);
  }
  return [...credits.values()].sort((a,b) => b.season - a.season || b.week - a.week || a.movementId.localeCompare(b.movementId));
}

export function registrationCreditsForClub(state: GameState, clubId: string) {
  return registrationCredits(state).filter(c => c.clubId === clubId);
}
