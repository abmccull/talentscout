import type { GameDate, GameState, PlayerMovementEvent, ScoutReport } from "../core/types";
import type { SigningCredit } from "../core/types/signingCredit";
import { gameDateOrdinal } from "../core/gameDate";
import { scaleReputationChange } from "../core/difficulty";
import { recordReputationChange } from "../career/reputationJournal";
import { staffOriginAt } from "../finance/employeeTrackRecord";
import { academyPitchRecommendation, reportRecommendation } from "../finance/placementRecommendationMemory";
import { recordYouthPlacementRelationship } from "../finance/youthAgencySettlement";
import { registrationCreditsForClub } from "./registrationCreditRecords";

export function makeSigningCredit(state: GameState, move: PlayerMovementEvent, clubId: string, sourceId: string,
  sent: GameDate, report?: ScoutReport, observationId?: string): SigningCredit {
  const player = state.players?.[move.playerId];
  const remembered = state.placementFollowThrough?.recommendations?.[sourceId] ?? academyPitchRecommendation(state,sourceId,move.playerId);
  const recommendation = remembered?.playerId === move.playerId && remembered.clubId === clubId
    && gameDateOrdinal(remembered.sent) <= gameDateOrdinal(move) ? remembered
    : reportRecommendation(state,sourceId,move.playerId,clubId,sent,report,observationId);
  const observed = recommendation.witness && gameDateOrdinal(recommendation.witness.date) <= gameDateOrdinal(sent) ? recommendation.witness : undefined;
  const staff = state.finances?.staffWorkProducts?.find(work => work.id === observed?.sourceId && work.playerId === move.playerId
    && !!work.fixtureVisit && (!work.clientClubId || work.clientClubId === clubId) && work.reviewerId === state.scout.id
    && gameDateOrdinal({ season: work.createdSeason, week: work.createdWeek }) <= gameDateOrdinal(sent))
    ?? (state.finances && staffOriginAt(state.finances,move.playerId,sent));
  return { movementId:move.id, scoutId:state.scout.id, playerId:move.playerId, clubId, sourceId,
    playerName: player ? [player.firstName,player.lastName].filter(Boolean).join(" ") || move.playerId : move.playerId,
    season:move.season, week:move.week, delta:0, ...(report && { reportId:report.id }),
    ...(observed && { evidenceId:observed.sourceId }), ...(staff && { staffId:staff.employeeId, staffName:staff.employeeName, staffWorkId:staff.id }) };
}

/** The resolver calls this after a buying club, an accepted source, and its official movement agree. */
export function awardSeniorSigningCredit(state: GameState, credit: SigningCredit, route: "introduction" | "delivery",
  legacyPaymentId?: string): GameState {
  const { sourceId, clubId } = credit;
  const source = route === "introduction" ? state.seniorIntroductions?.[sourceId] : state.reportDeliveries?.[sourceId];
  if (!source || source.signingCredit || source.clubId !== clubId || state.scout.id !== credit.scoutId
    || (state.scout.careerPath === "club" && state.scout.currentClubId !== clubId)
    || registrationCreditsForClub(state,clubId).some(c => c.movementId === credit.movementId)) return state;
  const clubName = state.clubs[clubId]?.name ?? clubId;
  const scout = recordReputationChange(state.scout,{ id:"registration:"+credit.movementId, season:credit.season, week:credit.week,
    label:clubName+" signed "+credit.playerName+" on your recommendation", playerId:credit.playerId, clubId },
    scaleReputationChange(2,state.difficulty ?? "normal"));
  const signed = { ...credit, delta:scout.reputation-state.scout.reputation };
  let finances = state.finances;
  if (finances?.careerPath === "independent" && state.scout.careerPath === "independent") {
    const payment = legacyPaymentId && finances.transactions.find(tx => tx.referenceId === legacyPaymentId && tx.category === "placement"
      && tx.counterpartyId === clubId && tx.amount > 0);
    const agreement = finances.agencyPlacementAgreements?.find(a => a.sourceId === signed.sourceId && a.playerId === signed.playerId
      && a.clubId === clubId && a.movementId === signed.movementId);
    const receipts = new Set(agreement?.clauses.flatMap(c => c.payments?.map(p => p.referenceId) ?? []) ?? []);
    const firstClientRevenue = !finances.clientRelationships?.some(c => c.clubId === clubId)
      ? finances.transactions.reduce((total,tx) => total+(tx.referenceId && receipts.has(tx.referenceId) && tx.category === "placement"
        && tx.counterpartyId === clubId && tx.amount > 0 ? tx.amount : 0),0) : 0;
    finances = recordYouthPlacementRelationship({...finances,clientRelationships:finances.clientRelationships ?? []},clubId,signed.week,signed.season,
      (payment ? payment.amount : 0)+firstClientRevenue);
    if (signed.staffId && signed.staffWorkId) {
      finances = { ...finances, staffWorkProducts: finances.staffWorkProducts.map(work => work.id === signed.staffWorkId
        ? { ...work, seniorRegistrations: [...(work.seniorRegistrations ?? []),signed] } : work),
        agencyPlacementAgreements: agreement && !agreement.staffOrigin ? finances.agencyPlacementAgreements!.map(a => a !== agreement ? a : {
          ...a, staffOrigin:{ employeeId:signed.staffId!, workProductId:signed.staffWorkId!, employeeName:signed.staffName, playerName:signed.playerName },
        }) : finances.agencyPlacementAgreements,
        transactions: finances.transactions.map(tx => (tx === payment || (tx.referenceId && receipts.has(tx.referenceId) && tx.counterpartyId === clubId))
          && tx.category === "placement" && !tx.employeeCredit
          ? { ...tx, employeeCredit: { employeeId:signed.staffId!, kind:"placement",label:signed.playerName+" · registration fee paid" } } : tx)
      };
    }
  }
  if (route === "introduction") return { ...state, scout, finances, seniorIntroductions: { ...state.seniorIntroductions,
    [sourceId]: { ...state.seniorIntroductions![sourceId], signingCredit:signed } } };
  return { ...state, scout, finances, reportDeliveries: { ...state.reportDeliveries,[sourceId]: { ...state.reportDeliveries[sourceId], signingCredit:signed } } };
}
