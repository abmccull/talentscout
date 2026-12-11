import { isClubBlacklisted } from "../network/clubAccess";
import type { Club, GameDate, GameState, InboxMessage, Position } from "../core/types";
import type {
  AgencyPlacementAgreement, AgencyPlacementClause, AgencyPlacementClauseKind,
  AgencyPlacementClauseTerms, AgencyPlacementQuote,
} from "../core/types/agencyPlacement";
import { applyFirstPlacementBonus } from "./expenses";
import { getClubScoutingBudget } from "./reportMarketplace";
import { getTransferContingentReserve } from "./clubEconomics";
import { staffOriginAt } from "./employeeTrackRecord";
import { placementScoutingRecord } from "./placementScoutingRecord";
import { getPlayerPortfolioValuation } from "../reports/playerPortfolioValuation";
import { agencyPlacementQuoteId } from "./agencyPlacementQuoteId";
import { continentalRegistration, hasContinentalRoute } from "../world/continentalCompetition";

interface PlacementInstruction {
  playerId: string;
  clubId: string;
  sourceId: string;
  pathway: AgencyPlacementQuote["pathway"];
}

export interface AgencyClauseEvidence {
  sourceId: string;
  date: GameDate;
  label?: string;
  increment?: number;
  /** Actual net proceeds credited to the seller. */
  transferFee?: number;
  saleMovementId?: string;
}

export function agencyTeamContributionMinutes(leagueClubCount: number): number {
  if (!Number.isSafeInteger(leagueClubCount) || leagueClubCount < 2) return 0;
  return Math.min(900, Math.ceil(0.25 * 90 * 2 * (leagueClubCount - 1)));
}

const positiveInteger = (value: number | undefined): value is number =>
  Number.isSafeInteger(value) && (value ?? 0) > 0;
const dated = (date: GameDate) => positiveInteger(date?.season) && positiveInteger(date?.week);
const before = (a: GameDate, b: GameDate) => a.season < b.season || (a.season === b.season && a.week < b.week);
const cash = (value: number) => `£${value.toLocaleString("en-GB")}`;

/** Performance promises reserve part of the scouting budget. A future resale finances its own share. */
export function agencyPlacementLiability(state: GameState, clubId: string) {
  let owed = 0;
  let contingent = 0;
  let performanceReserve = 0;
  for (const agreement of state.finances?.agencyPlacementAgreements ?? []) {
    if (agreement.clubId !== clubId) continue;
    for (const clause of agreement.clauses) {
      const earned = clause.earnedAmount ?? 0;
      owed += Math.max(0, earned - (clause.paidAmount ?? 0));
      if (clause.status === "contingent" || (clause.kind === "firstResale" && !clause.saleClosed && clause.status !== "expired")) {
        const outstanding = Math.max(0, clause.amount - earned);
        contingent += outstanding;
        if (clause.kind !== "firstResale") performanceReserve += outstanding;
      }
    }
  }
  return { owed, contingent, reserve: owed + Math.ceil(performanceReserve * 0.5) };
}

function resaleTerms(club: Club, agencyScale = 0): AgencyPlacementClauseTerms {
  const baseCap = club.reputation >= 80 ? 60_000 : club.reputation >= 60 ? 30_000 : 15_000;
  const isStaffedAgency = agencyScale > 0;
  const cap = isStaffedAgency
    ? Math.round((club.reputation >= 80 ? 125_000 : club.reputation >= 60 ? 60_000 : 25_000) * (1 + agencyScale * 0.25))
    : baseCap;
  const rate = isStaffedAgency ? 0.0125 : 0.005;
  return { id: "firstResale", kind: "firstResale", amount: cap, cap, rate, threshold: 1, windowSeasons: 4 };
}

function offeredMilestone(state: GameState, club: Club, position: Position | undefined,
  pathway: PlacementInstruction["pathway"], amount: number, agencyScale = 0): AgencyPlacementClauseTerms {
  const league = state.leagues?.[club.leagueId];
  const term = (kind: AgencyPlacementClauseKind, threshold: number, windowSeasons: number) =>
    ({ id: kind, kind, threshold, amount, windowSeasons });
  const division = league && Object.values(state.leagues).filter(item => item.country === league.country);
  if (club.scoutingPhilosophy === "marketSmart") {
    return resaleTerms(club, agencyScale);
  }
  if (pathway === "academy") {
    if (club.scoutingPhilosophy === "academyFirst") return term("debut", 1, 3);
    return position === "GK" ? term("starts", 5, 3) : term("minutes", 450, 3);
  }
  if (club.scoutingPhilosophy === "winNow" && league && division && (position === "CB" || position === "CDM")) {
    const minutes = agencyTeamContributionMinutes(league.clubIds?.length ?? 0);
    const hasUpper = division.some(item => item.tier === league.tier - 1);
    const hasLower = division.some(item => item.tier === league.tier + 1);
    if (minutes && (hasUpper || hasLower)) {
      return { ...term(hasUpper ? "promotion" : "survival", 1, 2), contributionMinutes: minutes };
    }
  }
  if (position === "ST" || (position === "CAM" && club.scoutingPhilosophy === "winNow")) return term("goals", 5, 2);
  if (position === "GK") return term("starts", 8, 2);
  return term("appearances", club.reputation >= 75 && club.scoutingPhilosophy === "globalRecruiter" ? 20 : 10, 2);
}

function placementValueEvidence(state: GameState, playerId: string): Omit<NonNullable<AgencyPlacementQuote["valuationBasis"]>, "guaranteeIncrease"> | undefined {
  if (!state.scout?.id) return;
  const { latestEstimate, movements } = getPlayerPortfolioValuation(state, playerId, Math.max(1, state.currentSeason - 1));
  // A subsequent free signing or release supersedes an old fee. Loan fees never price a permanent placement.
  const lastMove = movements.find(move => move.type === "permanentTransfer" || move.type === "loanBuyOption"
    || move.type === "release" || move.type === "freeAgentSigning" || move.type === "youthSigning");
  if (lastMove?.fee && (!latestEstimate || !before(lastMove, latestEstimate))) {
    return { kind: "transferFee", sourceId: lastMove.id, season: lastMove.season, week: lastMove.week, value: lastMove.fee };
  }
  if (!latestEstimate) return;
  return { kind: latestEstimate.range ? "reportFloor" : "reportEstimate", sourceId: latestEstimate.reportId,
    season: latestEstimate.season, week: latestEstimate.week, value: latestEstimate.range?.[0] ?? latestEstimate.midpoint };
}

/** Draft terms use dated scouting evidence and available club funds. No hidden abilities are used. */
export function quoteAgencyPlacement(state: GameState, instruction: PlacementInstruction): AgencyPlacementQuote[] {
  const finances = state.finances;
  const club = state.clubs?.[instruction.clubId];
  if (!finances || finances.careerPath !== "independent" || state.scout?.careerPath === "club"
    || !club || isClubBlacklisted(finances, club.id) || !instruction.sourceId || !instruction.playerId || !Number.isFinite(club.budget)) return [];
  const player = state.players?.[instruction.playerId] ?? state.unsignedYouth?.[instruction.playerId]?.player
    ?? Object.values(state.unsignedYouth ?? {}).find(youth => youth.player.id === instruction.playerId)?.player;
  if (!player || state.retiredPlayers?.[player.id] || state.retiredPlayerIds?.includes(player.id)) return [];
  const league = state.leagues?.[club.leagueId];
  const calibreFee = club.reputation >= 85 ? 12_000 : club.reputation >= 75 ? 9_000
    : club.reputation >= 55 ? 6_000 : club.reputation >= 40 ? 4_000 : 2_500;
  const tierFactor = (league?.tier ?? 2) > 2 ? 0.85 : 1;
  const routeFactor = instruction.pathway === "academy" && club.scoutingPhilosophy !== "academyFirst" ? 0.8 : 1;
  const activeStaff = (finances.employees ?? []).filter(emp => !emp.onLeave).length;
  const officeRank = finances.office?.tier === "hq" ? 3
    : finances.office?.tier === "professional" ? 2
    : finances.office?.tier === "small" ? 1
    : finances.office?.tier === "coworking" ? 0.5
    : 0;
  const satellites = (finances.satelliteOffices ?? []).length;
  const agencyScale = Math.min(0.45, activeStaff * 0.10 + officeRank * 0.10 + satellites * 0.08);
  const institutionalFactor = 1 + agencyScale * 0.5;
  const obligations = (club.financialObligations ?? []).filter(item => item.status === "active");
  const triggered = obligations.filter(item => item.triggeredSeason !== undefined);
  const existingClubCommitments = triggered.reduce((sum, item) => sum + Math.max(0, item.amount ?? 0), 0)
    + getTransferContingentReserve(obligations.filter(item => item.triggeredSeason === undefined));
  const headroom = Math.min(club.budget - existingClubCommitments, getClubScoutingBudget(club))
    - agencyPlacementLiability(state, club.id).reserve;
  const baseFee = calibreFee * tierFactor * routeFactor * institutionalFactor;
  const evidence = placementValueEvidence(state, player.id);
  // One published value can add a quarter of a percent, up to half the normal fee for this placement.
  const valuePremium = Math.min(baseFee / 2, (evidence?.value ?? 0) * 0.0025);
  const fundedFee = (fee: number) => Math.floor(Math.min(fee, headroom * 0.15) / 100) * 100;
  const guarantee = fundedFee(baseFee + valuePremium);
  if (!positiveInteger(guarantee) || guarantee < 300) return [];
  const valuationBasis = evidence && { ...evidence, guaranteeIncrease: guarantee - fundedFee(baseFee) };
  const quoted = { season: state.currentSeason, week: state.currentWeek };
  if (!dated(quoted)) return [];
  const isReinvestingAgency = agencyScale > 0;
  return (["guaranteed", "upside"] as const).map(choice => {
    const upfrontRatio = isReinvestingAgency ? 0.65 : 0.75;
    const milestoneRatio = isReinvestingAgency ? 0.80 : 0.50;
    const clauses: AgencyPlacementClauseTerms[] = [{
      id: "registration", kind: "registration", amount: choice === "guaranteed" ? guarantee : Math.round(guarantee * upfrontRatio),
      threshold: 1, windowSeasons: 1,
    }];
    if (choice === "upside") {
      const milestone = offeredMilestone(state, club, player.position, instruction.pathway, Math.round(guarantee * milestoneRatio), agencyScale);
      clauses.push(milestone);
      if (hasContinentalRoute(state, club)) clauses.push({ id: "continentalSquad", kind: "continentalSquad",
        amount: Math.round(guarantee * (isReinvestingAgency ? 0.45 : 0.35)), threshold: 1, windowSeasons: 3 });
      if (milestone.kind !== "firstResale" && instruction.pathway === "academy"
        && (club.scoutingPhilosophy === "academyFirst" || club.youthAcademyRating >= 14)) clauses.push(resaleTerms(club, agencyScale));
    }
    const terms = { ...instruction, playerId: player.id, quoted, choice, clauses, ...(valuationBasis && { valuationBasis }) };
    return {
      ...terms, id: agencyPlacementQuoteId(terms),
      label: choice === "guaranteed" ? "Guaranteed fee" : "Lower guarantee with add-ons",
    };
  });
}

function replaceAgreement(state: GameState, updated: AgencyPlacementAgreement): GameState {
  const finances = state.finances!;
  return { ...state, finances: { ...finances, agencyPlacementAgreements:
    (finances.agencyPlacementAgreements ?? []).map(agreement => agreement.id === updated.id ? updated : agreement) } };
}

function withReceipt(state: GameState, agreement: AgencyPlacementAgreement, clause: AgencyPlacementClause, date: GameDate,
  settled: boolean, amount: number): GameState {
  const club = state.clubs[agreement.clubId]?.name ?? "The club";
  const player = state.players?.[agreement.playerId] ?? state.retiredPlayers?.[agreement.playerId];
  const name = player ? `${player.firstName} ${player.lastName}` : agreement.staffOrigin?.playerName ?? "your placed player";
  const watch = agreement.scoutingRecord?.watch;
  const reminder = settled && clause.kind !== "registration" && watch
    ? ` You watched ${name} in season ${watch.season}, week ${watch.week}${watch.groundName ? " at " + watch.groundName : ""}.` : "";
  const id = `agency-agreement-notice:${agreement.id}:${clause.id}:${clause.earnedAmount}`;
  const previous = (state.inbox ?? []).find(message => message.id === id);
  const sameDate = previous?.week === date.week && previous.season === date.season;
  const receiptId = settled && previous && !sameDate ? id + ":paid" : id;
  const receipt: InboxMessage = { id: receiptId, ...date, type: "financial",
    title: settled ? `${club} paid ${cash(amount)}` : `${club} owes ${cash(amount)}`,
    body: `${name}’s ${clause.kind === "firstResale" ? "first resale" : clause.kind === "continentalSquad" ? "continental squad" : clause.kind} clause ${settled ? "was paid into the agency account" : "was earned and is awaiting club funds"}.${reminder}`,
    relatedEntityType: "agencyAgreement", relatedId: agreement.playerId, read: false, actionRequired: false };
  return { ...state, inbox: [...(state.inbox ?? []).filter(message => message.id !== receiptId), receipt] };
}

/** Accept only a committed registration for this named player and payer. Old contracts keep their original settlement. */
export function registerAgencyPlacement(state: GameState, quote: AgencyPlacementQuote,
  registration: { movementId: string; legacyReferenceId?: string }): GameState {
  const finances = state.finances;
  if (!finances || finances.careerPath !== "independent" || state.scout?.careerPath === "club") return state;
  const existing = finances.agencyPlacementAgreements ?? [];
  if (existing.some(item => item.movementId === registration.movementId || item.quoteId === quote.id)) return state;
  const move = state.playerMovementHistory?.find(item => item.id === registration.movementId);
  if (!move || !["youthSigning", "permanentTransfer", "freeAgentSigning", "loanBuyOption"].includes(move.type)
    || move.toClubId !== quote.clubId || move.playerId !== quote.playerId || !state.clubs[quote.clubId]
    || !dated(move) || !dated(quote.quoted) || before(move, quote.quoted)) return state;
  const legacyRef = registration.legacyReferenceId;
  if ((finances.placementFeeRecords ?? []).some(record => record.playerId === move.playerId && record.clubId === move.toClubId
    && record.week === move.week && record.season === move.season)
    || (legacyRef && finances.transactions.some(tx => tx.referenceId === legacyRef))) return state;
  const fixed = quote.clauses.find(clause => clause.kind === "registration");
  if (!fixed || quote.clauses.filter(clause => clause.kind === "registration").length !== 1
    || new Set(quote.clauses.map(clause => clause.id)).size !== quote.clauses.length
    || quote.clauses.some(clause => !clause.id || !positiveInteger(clause.amount) || !positiveInteger(clause.windowSeasons))) return state;
  const signed = { season: move.season, week: move.week };
  const origin = staffOriginAt(finances, move.playerId, quote.quoted);
  const player = state.players?.[move.playerId];
  const agreement: AgencyPlacementAgreement = { ...quote, id: `agency-placement:${move.id}`, quoteId: quote.id,
    scoutingRecord: placementScoutingRecord(state, quote), trackFirstAppearance: true,
    ...(origin ? { staffOrigin: { employeeId: origin.employeeId, workProductId: origin.id,
      employeeName: origin.employeeName, retainedOn: origin.originatedOn,
      playerName: player ? player.firstName + " " + player.lastName : origin.subjectName ?? "the placed player" } } : {}),
    movementId: move.id, movementType: move.type, signed,
    clauses: quote.clauses.map(clause => ({ ...clause, progress: 0, status: "contingent", evidenceIds: [] })) };
  const registered = { ...state, finances: { ...finances, agencyPlacementAgreements: [...existing, agreement] } };
  const earned = recordAgencyClauseEvidence(registered, agreement.id, fixed.id,
    { sourceId: move.id, date: signed, label: "Club registration completed" });
  return collectAgencyPlacementPayments(earned, signed);
}

export function recordAgencyClauseEvidence(state: GameState, agreementId: string, clauseId: string,
  evidence: AgencyClauseEvidence): GameState {
  const agreement = state.finances?.agencyPlacementAgreements?.find(item => item.id === agreementId);
  const clause = agreement?.clauses.find(item => item.id === clauseId);
  if (!agreement || !clause || !evidence.sourceId || !dated(evidence.date) || before(evidence.date, agreement.signed)
    || clause.status === "expired" || clause.evidenceIds.includes(evidence.sourceId)) return state;
  if (!clause.saleMovementId && evidence.date.season >= agreement.signed.season + clause.windowSeasons) return state;
  if (clause.kind === "continentalSquad" && (!before(agreement.signed, evidence.date)
    || evidence.sourceId !== continentalRegistration(state, agreement.clubId, agreement.playerId,
      evidence.date.season, evidence.date.week)?.sourceId)) return state;
  const previous = clause.earnedAmount ?? 0;
  let earnedAmount = previous;
  let progress = clause.progress;
  let saleProceeds = clause.saleProceeds;
  let saleMovementId = clause.saleMovementId;
  if (clause.kind === "firstResale") {
    if (clause.saleClosed || !evidence.saleMovementId || !Number.isSafeInteger(evidence.transferFee) || evidence.transferFee! < 0
      || (saleMovementId && saleMovementId !== evidence.saleMovementId) || previous >= (clause.cap ?? clause.amount)) return state;
    if (!saleMovementId) {
      const sale = state.playerMovementHistory?.find(move => move.id === evidence.saleMovementId);
      if (!sale || sale.playerId !== agreement.playerId || sale.fromClubId !== agreement.clubId || !sale.toClubId
        || sale.toClubId === sale.fromClubId || (sale.type !== "permanentTransfer" && sale.type !== "loanBuyOption")
        || before(sale, agreement.signed) || sale.week !== evidence.date.week || sale.season !== evidence.date.season
        || !Number.isSafeInteger(sale.fee)) return state;
      const otherShares = sale.financialSettlements ?? [];
      if (otherShares.some(item => !Number.isSafeInteger(item.amount) || item.amount < 0)) return state;
      const sellerNet = sale.fee! - otherShares.reduce((sum, item) => sum + item.amount, 0);
      if (evidence.transferFee !== sellerNet) return state;
    }
    saleMovementId = evidence.saleMovementId;
    saleProceeds = (saleProceeds ?? 0) + evidence.transferFee!;
    progress = 1;
    earnedAmount = Math.min(clause.cap ?? clause.amount, Math.round(saleProceeds * (clause.rate ?? 0)));
  } else {
    if (clause.status !== "contingent" || !positiveInteger(evidence.increment ?? 1)
      || (clause.kind === "registration" && evidence.sourceId !== agreement.movementId)) return state;
    const threshold = clause.threshold ?? 1;
    progress = Math.min(threshold, progress + (evidence.increment ?? 1));
    if (progress === threshold) earnedAmount = clause.amount;
  }
  const newlyEarned = earnedAmount - previous;
  const updated: AgencyPlacementClause = { ...clause, progress, saleProceeds, saleMovementId,
    ...(clause.kind === "firstResale" ? { saleReceipts: [...(clause.saleReceipts ?? []), {
      sourceId: evidence.sourceId, amount: evidence.transferFee!, date: { ...evidence.date } }] } : {}),
    evidenceIds: [...clause.evidenceIds, evidence.sourceId],
    lastEvidence: { sourceId: evidence.sourceId, date: { ...evidence.date }, label: evidence.label },
    ...(clause.kind === "firstResale" && earnedAmount >= (clause.cap ?? clause.amount) ? { saleClosed: true } : {}),
    ...(newlyEarned > 0 ? { status: "earned" as const, earnedAmount, earnedDate: { ...evidence.date } } : {}) };
  const next = replaceAgreement(state, { ...agreement, clauses: agreement.clauses.map(c => c.id === clauseId ? updated : c) });
  return newlyEarned > 0 ? withReceipt(next, agreement, updated, evidence.date, false, earnedAmount - (updated.paidAmount ?? 0)) : next;
}

/** End only the right to additional receipts. Cash already earned remains collectible. */
export function closeAgencyResale(state: GameState, agreementId: string, clauseId: string): GameState {
  const agreement = state.finances?.agencyPlacementAgreements?.find(item => item.id === agreementId);
  const clause = agreement?.clauses.find(item => item.id === clauseId);
  if (!agreement || !clause || clause.kind !== "firstResale" || !clause.saleMovementId || clause.saleClosed) return state;
  const updated: AgencyPlacementClause = { ...clause, saleClosed: true,
    ...(clause.status === "contingent" ? { status: "expired" as const, expiryReason: "First sale closed without a payable share" } : {}) };
  return replaceAgreement(state, { ...agreement, clauses: agreement.clauses.map(item => item.id === clauseId ? updated : item) });
}

export function expireAgencyPlacementClause(state: GameState, agreementId: string, clauseId: string, reason: string): GameState {
  const agreement = state.finances?.agencyPlacementAgreements?.find(item => item.id === agreementId);
  const clause = agreement?.clauses.find(item => item.id === clauseId);
  if (!agreement || !clause || clause.status !== "contingent") return state;
  return replaceAgreement(state, { ...agreement, clauses: agreement.clauses.map(item =>
    item.id === clauseId ? { ...item, status: "expired", expiryReason: reason } : item) });
}

/** A signed amount stays owed until the payer can fund it. Debit and credit are one state transition. */
export function collectAgencyPlacementPayments(state: GameState, date: GameDate): GameState {
  if (!dated(date)) return state;
  let result = state;
  for (const contract of state.finances?.agencyPlacementAgreements ?? []) {
    for (const promise of contract.clauses) {
      const amount = (promise.earnedAmount ?? 0) - (promise.paidAmount ?? 0);
      if (promise.status !== "earned" || !positiveInteger(amount) || !promise.earnedDate || before(date, promise.earnedDate)) continue;
      const club = result.clubs[contract.clubId];
      const resale = promise.kind === "firstResale";
      if (!club || !Number.isFinite(club.budget) || club.budget < amount || (!resale && getClubScoutingBudget(club) < amount)) continue;
      const finances = result.finances!;
      const referenceId = `agency-payment:${contract.movementId}:${promise.id}:${promise.earnedAmount}`;
      if (finances.transactions.some(tx => tx.referenceId === referenceId)) continue;
      const paid: AgencyPlacementClause = { ...promise, paidAmount: promise.earnedAmount, paidDate: { ...date }, status: "paid",
        payments: [...(promise.payments ?? []), { referenceId, amount, date: { ...date } }] };
      const agreements = finances.agencyPlacementAgreements!.map(agreement => agreement.id === contract.id
        ? { ...agreement, clauses: agreement.clauses.map(item => item.id === paid.id ? paid : item) } : agreement);
      const paymentKind = promise.kind === "continentalSquad" ? "continental squad" : promise.kind;
      const credited = { ...finances, agencyPlacementAgreements: agreements, balance: finances.balance + amount,
        sellOnRevenue: (finances.sellOnRevenue ?? 0) + (resale ? amount : 0),
        placementFeeRevenue: (finances.placementFeeRevenue ?? 0) + (resale ? 0 : amount),
        clientRelationships: (finances.clientRelationships ?? []).map(client => client.clubId === club.id
          ? { ...client, totalRevenue: client.totalRevenue + amount } : client),
        transactions: [...finances.transactions, { ...date, amount, category: "placement" as const,
          description: `Agency placement agreement: ${paymentKind}`, referenceId, counterpartyId: club.id,
          ...(contract.staffOrigin ? { employeeCredit: { employeeId: contract.staffOrigin.employeeId, kind: "placement" as const,
            label: contract.staffOrigin.playerName + " · " + paymentKind + " fee paid" } } : {}) }] };
      const funded = { ...club, budget: club.budget - amount,
        ...(!resale ? { scoutingBudget: getClubScoutingBudget(club) - amount } : {}) };
      result = { ...result, clubs: { ...result.clubs, [club.id]: funded },
        finances: promise.kind === "registration" ? applyFirstPlacementBonus(credited, amount, date.week, date.season) : credited };
      result = withReceipt(result, contract, paid, date, true, amount);
    }
  }
  return result;
}
