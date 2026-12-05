import type { GameState, InboxMessage, PlayerMovementEvent, TransferRecord } from "@/engine/core/types";
import type { TickResult } from "@/engine/core/gameLoop";
import { gameWeeksBetween } from "@/engine/core/gameDate";
import { settleSeniorIntroductions } from "@/engine/reports/seniorRegistration";
import { settleVacancyLoanTrials } from "@/engine/reports/settleVacancyLoanTrials";
import { awardSeniorSigningCredit, makeSigningCredit } from "@/engine/reports/registrationCredit";
import { createRNG } from "@/engine/rng";
import {
  linkReportsToTransfers,
} from "@/engine/firstTeam";
import {
  calculateDiscoveryBonus,
  calculatePlacementFee,
  calculateSellOnPercentage,
  checkPlacementFeeEligibility,
  processSellOnClauses,
  triggerPlacementFee,
} from "@/engine/finance";
import {
  deriveRecruitmentOpportunities,
  getRecruitmentOpportunityTransferReference,
} from "@/engine/recruitment";

export interface WeeklyTransferAccountabilityInput {
  beforeTick: GameState;
  state: GameState;
  transfers: TickResult["transfers"];
}

/** Link only lifecycle-applied transfers to reports, rewards, and sell-ons. */
export function processWeeklyTransferAccountability(
  input: WeeklyTransferAccountabilityInput,
): GameState {
  let state = input.state;
  const previousLedger = input.beforeTick.playerMovementHistory;
  let newMovements = state.playerMovementHistory.slice(previousLedger.length);
  // A rollover can compact the ledger prefix before this phase runs.
  if (previousLedger.length && state.playerMovementHistory[previousLedger.length - 1]?.id !== previousLedger.at(-1)?.id) {
    const seen = new Set(previousLedger.map(move => move.id));
    newMovements = state.playerMovementHistory.filter(move => !seen.has(move.id));
  }
  state = settleSeniorIntroductions(input.beforeTick, state);
  state = settleVacancyLoanTrials(state);
  return accountForAppliedTransfers({ ...input,state },newMovements);
}

/** Used on both a weekly settlement and a directly negotiated registration. */
export function accountForAppliedTransfers(input: WeeklyTransferAccountabilityInput,newMovements: readonly PlayerMovementEvent[],
  eligibleDeliveryIds?: ReadonlySet<string>): GameState {
  let state = input.state;
  const appliedTransferKeys = new Set(
    newMovements
      .filter((movement) => movement.type === "permanentTransfer")
      .map((movement) =>
        `${movement.playerId}:${movement.fromClubId ?? ""}:${movement.toClubId ?? ""}:${movement.fee ?? 0}`,
      ),
  );
  const appliedTransfers = input.transfers.filter((transfer) =>
    appliedTransferKeys.has(
      `${transfer.playerId}:${transfer.fromClubId}:${transfer.toClubId}:${transfer.fee}`,
    ),
  );
  if (appliedTransfers.length === 0) return state;
  const recruitmentOpportunities = deriveRecruitmentOpportunities(state).filter(opportunity => {
    const before = input.beforeTick.reportDeliveries[opportunity.deliveryId];
    return before?.reportId === opportunity.reportId && before.clubId === opportunity.targetClubId
      && (!eligibleDeliveryIds || eligibleDeliveryIds.has(before.id))
      && (before.channel !== "employerRecommendation" || (state.scout.careerPath === "club" && state.scout.currentClubId === before.clubId))
      && before.deliveredWeek === opportunity.deliveredWeek && before.deliveredSeason === opportunity.deliveredSeason;
  });

  const rng = createRNG(
    `${input.beforeTick.seed}-trlink-${input.beforeTick.currentWeek}-${input.beforeTick.currentSeason}`,
  );
  const existingTransferKeys = new Set(
    state.transferRecords.map((record: TransferRecord) =>
      `${record.playerId}:${record.fromClubId}:${record.toClubId}:${record.transferSeason}:${record.transferWeek}`,
    ),
  );
  // Deferred settlements can arrive one week later or across a season boundary.
  // Only recommendations that existed on the actual signing date are eligible.
  const bySigningDate = new Map<string, typeof appliedTransfers>();
  const eligibilityBySigning = new Map<string, NonNullable<ReturnType<typeof checkPlacementFeeEligibility>>>();
  const signingKey = (playerId: string, clubId: string, season: number, week: number) =>
    `${playerId}:${clubId}:s${season}w${week}`;
  for (const transfer of appliedTransfers) {
    const key = `${transfer.season}:${transfer.week}`;
    const group = bySigningDate.get(key);
    if (group) group.push(transfer);
    else bySigningDate.set(key, [transfer]);
    const eligibility = checkPlacementFeeEligibility(state, transfer, state.scout.id, recruitmentOpportunities);
    if (eligibility) {
      eligibilityBySigning.set(signingKey(transfer.playerId, transfer.toClubId, transfer.season, transfer.week), eligibility);
    }
  }
  const newTransferRecords = [...bySigningDate.values()].flatMap(group =>
    linkReportsToTransfers(
      rng, group, state.reports, state.players, state.scout.id,
      group[0].week, group[0].season, existingTransferKeys,
    ),
  );
  if (newTransferRecords.length > 0) {
    // Transfer records evaluate prior judgment against later observable
    // outcomes. Only destination-matching delivered opportunities can claim
    // the stronger player-facing "signed from this report" state.
    const causallySignedReportIds = new Set([...eligibilityBySigning.values()].map(({ report }) => report.id));
    for (const record of newTransferRecords) {
      const eligibility = eligibilityBySigning.get(signingKey(record.playerId, record.toClubId, record.transferSeason, record.transferWeek));
      if (eligibility) {
        record.recruitmentOpportunityId = eligibility.opportunity.id;
        record.deliveredReportId = eligibility.report.id;
        record.reportId = eligibility.report.id;
        record.scoutConviction = eligibility.report.conviction;
        record.registrationMovementId = eligibility.opportunity.transferMovementId;
      }
    }
    state = {
      ...state,
      reports: Object.fromEntries(
        Object.entries(state.reports).map(([reportId, report]) => [
          reportId,
          causallySignedReportIds.has(reportId)
            ? { ...report, clubResponse: "signed" as const }
            : report,
        ]),
      ),
      transferRecords: [...state.transferRecords, ...newTransferRecords],
    };
  }

  if (state.finances) {
    let finances = state.finances;
    const messages: InboxMessage[] = [];
    for (const transfer of appliedTransfers) {
      // Tick transfers carry the source date. `state` has already advanced to
      // the following week, so replacing this date would sever the movement
      // ledger link and make manual/batch attribution diverge at rollover.
      const datedTransfer = transfer;
      const eligibility = eligibilityBySigning.get(
        signingKey(transfer.playerId, transfer.toClubId, transfer.season, transfer.week),
      );
      if (!eligibility) continue;
      const { report, opportunity } = eligibility;
      if (state.reportDeliveries[opportunity.deliveryId]?.signingCredit?.movementId === opportunity.transferMovementId
        && opportunity.transferMovementId) continue;
      // Prospective first-team terms settle through the agreement ledger, including a club that still owes payment.
      if (state.reportDeliveries?.[opportunity.deliveryId]?.channel === "seniorIntroduction"
        || state.finances?.agencyPlacementAgreements?.some(item => item.movementId === opportunity.transferMovementId)) continue;
      const causalReference = getRecruitmentOpportunityTransferReference(
        opportunity,
        datedTransfer,
      );
      const player = state.players[transfer.playerId];
      const playerName = player ? `${player.firstName} ${player.lastName}` : "a player";

      if (state.scout.careerPath === "club") {
        const referenceId = `${causalReference}:discoveryBonus`;
        if (finances.transactions.some((transaction) => transaction.referenceId === referenceId)) {
          continue;
        }
        const bonus = calculateDiscoveryBonus(
          state.scout.careerTier,
          report.conviction,
          state.scout.primarySpecialization,
        );
        if (bonus > 0) {
          finances = {
            ...finances,
            balance: finances.balance + bonus,
            bonusRevenue: finances.bonusRevenue + bonus,
            transactions: [
              ...finances.transactions,
              {
                week: state.currentWeek,
                season: state.currentSeason,
                amount: bonus,
                description: `Discovery bonus (${playerName})`,
                referenceId,
                category: "bonus",
                counterpartyId: transfer.toClubId,
              },
            ],
          };
          messages.push({
            id: `discovery-bonus-${opportunity.deliveryId}-w${state.currentWeek}`,
            week: state.currentWeek,
            season: state.currentSeason,
            type: "event",
            title: "Discovery Bonus",
            body: `Your report on ${playerName} reached ${state.clubs[opportunity.targetClubId]?.name ?? "the destination club"} before the £${transfer.fee.toLocaleString()} transfer, qualifying you for a £${bonus.toLocaleString()} discovery bonus.`,
            read: false,
            actionRequired: false,
          });
        }
      } else if (state.scout.careerPath === "independent") {
        // A purchased dossier or delivered pitch carries no implied success fee.
        // Historical unmarked deliveries keep the terms in force when they were sent.
        if (state.reportDeliveries[opportunity.deliveryId]?.agencyFeeTerms === "separateAgreement") continue;
        const referenceId = `${causalReference}:placementFee`;
        if (finances.transactions.some((transaction) => transaction.referenceId === referenceId)
          || finances.placementFeeRecords.some(record => record.id === "pf_"+referenceId)) {
          continue;
        }
        const weeksAgo = gameWeeksBetween(
          state.fixtures,
          { season: report.submittedSeason, week: report.submittedWeek },
          { season: state.currentSeason, week: state.currentWeek },
        );
        const fee = calculatePlacementFee(
          transfer.fee,
          report,
          state.scout,
          weeksAgo,
          opportunity.exclusivity === "exclusive",
        );
        const firstPlacementBonusAvailable = !finances.starterBonus?.firstPlacementBonusUsed;
        const sellOnPercentage = player
          ? calculateSellOnPercentage(player.age, report.conviction)
          : 0;
        finances = triggerPlacementFee(
          finances,
          fee,
          transfer.playerId,
          transfer.toClubId,
          transfer.fee,
          sellOnPercentage,
          state.currentWeek,
          state.currentSeason,
          referenceId,
        );
        const welcomeBonus = firstPlacementBonusAvailable
          && finances.starterBonus?.firstPlacementBonusUsed
          ? Math.round(fee * 0.25)
          : 0;
        messages.push({
          id: `placement-fee-${opportunity.deliveryId}-w${state.currentWeek}`,
          week: state.currentWeek,
          season: state.currentSeason,
          type: "event",
          title: "Placement Fee Earned",
          body: `Your report on ${playerName} reached ${state.clubs[opportunity.targetClubId]?.name ?? "the destination club"} before the £${transfer.fee.toLocaleString()} transfer, qualifying you for a £${fee.toLocaleString()} placement fee.${welcomeBonus > 0 ? ` Your first placement also unlocked a £${welcomeBonus.toLocaleString()} welcome bonus.` : ""}${sellOnPercentage > 0 ? ` A ${(sellOnPercentage * 100).toFixed(1)}% sell-on clause has been registered.` : ""}`,
          read: false,
          actionRequired: false,
        });
      }
    }
    state = {
      ...state,
      finances,
      inbox: [...state.inbox, ...messages],
    };
  }

  for (const { report, opportunity } of eligibilityBySigning.values()) {
    const delivery = state.reportDeliveries[opportunity.deliveryId];
    const move = newMovements.find(m => m.id === opportunity.transferMovementId);
    if (!move || !move.toClubId || move.type !== "permanentTransfer" || move.toClubId !== delivery?.clubId
      || move.playerId !== report.playerId || report.scoutId !== state.scout.id || delivery.reportId !== report.id
      || delivery.channel === "seniorIntroduction" || state.finances?.agencyPlacementAgreements?.some(a => a.movementId === move.id)) continue;
    const transfer = appliedTransfers.find(t => t.playerId === move.playerId && t.toClubId === move.toClubId
      && t.fromClubId === move.fromClubId && t.season === move.season && t.week === move.week);
    if (!transfer) continue;
    const paymentId = getRecruitmentOpportunityTransferReference(opportunity,transfer) + ":placementFee";
    state = awardSeniorSigningCredit(state,makeSigningCredit(state,move,delivery.clubId,delivery.id,
      { season:delivery.deliveredSeason,week:delivery.deliveredWeek },report),"delivery",paymentId);
  }

  if (state.finances && state.finances.placementFeeRecords.length > 0) {
    const afterSellOn = processSellOnClauses(
      state.finances,
      appliedTransfers.map((transfer) => ({
        playerId: transfer.playerId,
        fee: transfer.fee,
        fromClubId: transfer.fromClubId,
        toClubId: transfer.toClubId,
      })),
      state.currentWeek,
      state.currentSeason,
    );
    const sellOnEarned = afterSellOn.sellOnRevenue - state.finances.sellOnRevenue;
    state = {
      ...state,
      finances: afterSellOn,
      inbox: sellOnEarned > 0
        ? [
            ...state.inbox,
            {
              id: `sell-on-w${state.currentWeek}-s${state.currentSeason}`,
              week: state.currentWeek,
              season: state.currentSeason,
              type: "event",
              title: "Sell-On Clause Payment",
              body: `A player you previously placed has been transferred. You've received £${sellOnEarned.toLocaleString()} from sell-on clauses.`,
              read: false,
              actionRequired: false,
            },
          ]
        : state.inbox,
    };
  }

  return state;
}
