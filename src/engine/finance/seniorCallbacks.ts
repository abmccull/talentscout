import type { GameState } from "../core/types";
import type { SeniorCallback } from "../core/types/seniorIntroduction";
import { gameDateOrdinal, gameWeeksBetween } from "../core/gameDate";
import { registrationCredits } from "../reports/registrationCreditRecords";

export const CALLBACK_WINDOW_WEEKS = 52;

/** Return one dated reason per club. The call generator must still find a vacancy and an attendable fixture. */
export function seniorCallbackSources(state: GameState): Map<string, SeniorCallback> {
  const now = { season: state.currentSeason, week: state.currentWeek };
  const used = new Set(state.finances?.seniorCallbackHistory?.map(row => row.sourceId));
  const sources = new Map<string, SeniorCallback>();
  const retain = (clubId: string, source: SeniorCallback) => {
    if (!source.playerName || used.has(source.sourceId) || source.season < now.season - 2 || source.season > now.season) return;
    const elapsed = gameWeeksBetween(state.fixtures, source, now);
    if (elapsed < 2 || elapsed > CALLBACK_WINDOW_WEEKS) return;
    const prior = sources.get(clubId);
    if (prior && (prior.kind === "registration" && source.kind === "pass"
      || prior.kind === source.kind && gameDateOrdinal(prior) >= gameDateOrdinal(source))) return;
    sources.set(clubId, source);
  };
  for (const credit of registrationCredits(state)) {
    if (credit.scoutId === state.scout.id) retain(credit.clubId, { sourceId: credit.movementId, kind: "registration",
      playerId: credit.playerId, playerName: credit.playerName, season: credit.season, week: credit.week });
  }
  // Existing careers retain signed, attributed agreements from before reputation receipts were recorded.
  for (const agreement of state.finances?.agencyPlacementAgreements ?? []) {
    const player = state.players[agreement.playerId];
    if (agreement.pathway === "firstTeam" && player && agreement.movementId) retain(agreement.clubId, {
      ...agreement.signed, kind: "registration", sourceId: agreement.movementId,
      playerId: player.id, playerName: player.firstName + " " + player.lastName,
    });
  }
  for (const report of Object.values(state.reports ?? {})) {
    if (report.scoutId !== state.scout.id || report.recommendedAction !== "pass" || !report.seniorPassDeliveries?.length) continue;
    const player = state.players[report.playerId];
    if (!player) continue;
    for (const delivery of report.seniorPassDeliveries) retain(delivery.clubId, {
      sourceId: delivery.callId + "/supported-pass", kind: "pass", season: delivery.season, week: delivery.week,
      playerId: player.id, playerName: player.firstName + " " + player.lastName,
    });
  }
  return sources;
}
