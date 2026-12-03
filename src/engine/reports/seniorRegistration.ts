import type { GameState, PlayerMovementEvent } from "@/engine/core/types";
import type { SeniorIntroduction } from "@/engine/core/types/seniorIntroduction";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { registerAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import { settleSeniorVacancyTrial } from "./seniorVacancyTrial";

/** Reconcile only recommendations present on the pre-tick state against new authoritative registrations. */
export function settleSeniorIntroductions(before: GameState, state: GameState): GameState {
  const now = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const pending = Object.values(before.seniorIntroductions ?? {}).filter(item => item.status === "open");
  if (!pending.length) return state;
  const byPlayer = new Map(pending.map(item => [item.playerId, [] as PlayerMovementEvent[]]));
  for (const move of state.playerMovementHistory ?? []) byPlayer.get(move.playerId)?.push(move);
  for (const previous of pending) {
    const receipt = state.seniorIntroductions?.[previous.id];
    if (!receipt || receipt.status !== "open") continue;
    const date = gameDateOrdinal(receipt.sent), expiry = gameDateOrdinal(receipt.expires);
    let status: SeniorIntroduction["status"] = "open";
    let matched: PlayerMovementEvent | undefined;
    let resolved = receipt.expires;
    for (const move of byPlayer.get(receipt.playerId) ?? []) {
      if (gameDateOrdinal(move) < date || gameDateOrdinal(move) > Math.min(now, expiry)
        || receipt.priorMovementIds.includes(move.id)) continue;
      const matchesPath = receipt.pathway === "transfer" ? move.type === "permanentTransfer" && move.fromClubId === receipt.ownerClubId
        : receipt.pathway === "freeAgent" ? move.type === "freeAgentSigning"
          : move.type === "loanBuyOption" && move.fromClubId === receipt.ownerClubId && move.loanDealId === receipt.loanDealId;
      const trial = receipt.vacancyTrial;
      const trialSupportsMovement = !trial || (trial.status === "passed" && gameDateOrdinal(move) >= gameDateOrdinal(trial.date));
      if (matchesPath && move.toClubId === receipt.clubId && trialSupportsMovement) {
        resolved = { season: move.season, week: move.week };
        const legacyReferenceId = ["recruitment-opportunity:" + receipt.id, "transfer", move.playerId,
          move.fromClubId ?? "", move.toClubId, `s${move.season}w${move.week}`, "placementFee"].join(":");
        state = registerAgencyPlacement(state, receipt.quoted, { movementId: move.id, legacyReferenceId });
        const agreement = state.finances?.agencyPlacementAgreements?.find(item => item.movementId === move.id && item.quoteId === receipt.quoted.id);
        status = agreement ? "registered" : "closed";
        if (agreement) matched = move;
        break;
      }
      // A different registration, departure, or loss of the original loan ends this offer.
      if (move.type !== "contractRenewal") { status = "closed"; resolved = { season: move.season, week: move.week }; break; }
    }
    if (status === "open" && now > expiry) status = "expired";
    if (status === "open") {
      state = settleSeniorVacancyTrial(state, receipt);
      continue;
    }
    const reportId = receipt.source.kind === "report" ? receipt.source.id : undefined;
    const report = reportId && state.reports[reportId];
    state = { ...state, seniorIntroductions: { ...state.seniorIntroductions,
      [receipt.id]: { ...receipt, status, resolved, ...(matched ? { movementId: matched.id } : {}) } },
      ...(matched && report ? { reports: { ...state.reports, [report.id]: { ...report, clubResponse: "signed" } } } : {}) };
  }
  return state;
}
