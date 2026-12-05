import { qualifyRoleRecommendation, disclosedRoleSources, recordSeniorRoleReply } from "../finance/vacancyRoleCondition";
import { canIntroduceAtClub, isClubBlacklisted } from "../network/clubAccess";
import type { Club, GameState, ScoutReport } from "@/engine/core/types";
import type { AgencyPlacementQuote } from "@/engine/core/types/agencyPlacement";
import type { SeniorIntroduction } from "@/engine/core/types/seniorIntroduction";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { addGameWeeks, gameDateOrdinal } from "@/engine/core/gameDate";
import { quoteAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import { considersIntroducedFreeAgent } from "@/engine/freeAgents/pool";
import { deriveRecruitmentOpportunities } from "@/engine/recruitment/recruitmentOpportunities";
import { backingRegistrationTiming, seniorReferralDeadline } from "./backingRegistrationTiming";
import { ensureScoutingCaseForReport } from "@/engine/reports/scoutingCases";
import { createRNG } from "@/engine/rng";
import { getCommissionDisclosureRisk } from "@/engine/youth/caseWork";
import { canPitchPlacementReport } from "@/engine/youth/placementOffers";
import { canNominateForSeniorCall, fitsSeniorVacancy } from "../finance/seniorVacancy";
import { independentTrialReceipt } from "../finance/independentTrialReceipt";
import { rememberSeniorRecommendation } from "../finance/placementRecommendationMemory";
import { backingDestinations, backingReports, canWorkBackingCase, hasBackingApproach } from "./prospectBackingAccess";
import { backingReportEvidenceAllowed } from "../finance/backingEvidenceRights";
import { backingWatchEvidence } from "../finance/backingWatch";
import { backingOfficeReply, declinedBackingClubs } from "./prospectBackingMarket";
import { reservePrimaryFailed } from "./prospectBackingSources";

export interface SeniorRecipient {
  club: Club;
  reason: string;
  introduction: Omit<SeniorIntroduction, "quoted" | "status">;
}

function knownRecipients(state: GameState, playerId: string, report?: ScoutReport): Map<string, string> {
  const known = new Map<string, string>();
  const call = state.finances?.seniorScoutingCall;
  if (call && report && canNominateForSeniorCall(state, call, report)) {
    known.set(call.clubId, call.reason);
  }
  for (const client of state.finances?.clientRelationships ?? []) {
    if (client.status !== "lost") known.set(client.clubId, "Agency client contact");
  }
  for (const retainer of state.finances?.retainerContracts ?? []) {
    if (retainer.status === "active") known.set(retainer.clubId, "Current retainer");
  }
  for (const job of state.finances?.clientFieldwork ?? []) {
    if (job.playerId === playerId && job.status === "active") known.set(job.clubId, "Named client assignment");
  }
  const contacts = Object.values(state.contacts ?? {});
  const date = { season: state.currentSeason, week: state.currentWeek };
  for (const club of Object.values(state.clubs)) {
    const source = contacts.find(contact => canIntroduceAtClub(contact, club, date));
    if (source) known.set(club.id, source.name + " · " + club.name);
  }
  return known;
}

function filedReport(state: GameState, playerId: string, reportId?: string): ScoutReport | undefined {
  const now = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  return Object.values(state.reports ?? {}).filter(report => report.playerId === playerId && report.scoutId === state.scout.id
    && gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) <= now)
    .sort((a, b) => b.submittedSeason - a.submittedSeason || b.submittedWeek - a.submittedWeek
      || (b.revision ?? 1) - (a.revision ?? 1) || a.id.localeCompare(b.id))
    .find(report => reportId ? report.id === reportId : !report.staffVacancySource);
}

export function seniorIntroductionRecipients(state: GameState, playerId: string, reportId?: string, backingCaseId?: string): SeniorRecipient[] {
  const player = state.players[playerId], scout = state.scout, finance = state.finances;
  if (!player || player.age < 18 || finance?.careerPath !== "independent" || scout.careerPath !== "independent" || scout.currentClubId
    || state.retiredPlayerIds?.includes(playerId)) return [];
  const now = { season: state.currentSeason, week: state.currentWeek };
  const nowOrdinal = gameDateOrdinal(now);
  const report = filedReport(state, playerId, reportId);
  if (report?.staffVacancySource) {
    const call = finance.seniorScoutingCall;
    if (!call || call.id !== report.staffVacancySource.callId || !canNominateForSeniorCall(state, call, report)) return [];
  }
  if ((reportId && !report) || (report && (report.conviction === "note" || report.recommendedAction === "pass"
    || Object.values(state.reports).some(newer => newer.supersedesReportId === report.id)
    || (report.decisionDeadlineWeek !== undefined && report.decisionDeadlineSeason !== undefined
      && gameDateOrdinal({ season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek }) < nowOrdinal)))) return [];
  const ownerClubId = player.contractClubId ?? player.loanParentClubId ?? player.clubId;
  const loan = state.activeLoans?.find(item => item.playerId === playerId && item.status === "active" && item.buyOptionFee
    && gameDateOrdinal({ season: item.endSeason, week: item.endWeek }) >= nowOrdinal);
  const agent = !ownerClubId && state.freeAgentPool?.agents.find(item => item.playerId === playerId && item.status === "available");
  const pathway = player.onLoan ? "loanPurchase" : ownerClubId ? "transfer" : "freeAgent";
  if ((pathway === "loanPurchase" && !loan) || (pathway === "freeAgent" && !agent) || (pathway === "transfer" && !report)) return [];
  const observed = Object.values(state.observations ?? {}).filter(item => item.playerId === playerId && item.scoutId === scout.id
    && gameDateOrdinal(item) <= nowOrdinal).sort((a,b) => b.season - a.season || b.week - a.week || a.id.localeCompare(b.id))[0];
  const source: SeniorIntroduction["source"] | undefined = report ? { kind: "report", id: report.id }
    : observed ? { kind: "observation", id: observed.id }
    : agent && agent.discoveredByScout ? { kind: "freeAgentDiscovery", id: playerId } : undefined;
  if (!source) return [];
  const recipients = knownRecipients(state, playerId, report);
  if (backingCaseId) {
    const backing = state.prospectBacking?.[backingCaseId], dest = backing?.destination;
    if (!backing || backing.status !== "investigating" || backing.playerId !== playerId || !dest || state.schedule?.completed ||
        !hasBackingApproach(state,backing,dest.clubId) || backingOfficeReply(backing,dest.clubId)?.status === "decline" ||
        !backingDestinations(state,backing).some(row => row.clubId === dest.clubId && row.position === dest.position) ||
        !backingReports(state,backing,dest.clubId).some(row => row.id === report?.id)) return [];
    recipients.clear();
    recipients.set(dest.clubId, dest.need);
  }
  if (loan) recipients.set(loan.loanClubId, "Borrowing club with an outstanding purchase option");
  const backing = backingCaseId && state.prospectBacking?.[backingCaseId];
  const timing = backing && pathway === "transfer" ? backingRegistrationTiming(state, backing, report?.id) : undefined;
  if (timing?.status === "outOfTime") return [];
  const expires = timing?.deadline ?? seniorReferralDeadline(state, report);
  const priorMovementIds = (state.playerMovementHistory ?? []).filter(move => move.playerId === playerId
    && move.season === now.season && move.week === now.week).map(move => move.id);
  const alreadyDelivered = new Set(deriveRecruitmentOpportunities(state).filter(item => item.playerId === playerId
    && item.scoutId === scout.id && (item.reportId === report?.id || ["delivered", "followUpRequested", "trial", "accepted"].includes(item.outcome)))
    .map(item => item.targetClubId));
  const declined = declinedBackingClubs(state, playerId);
  return [...recipients].flatMap(([clubId, reason]): SeniorRecipient[] => {
    const club = state.clubs[clubId];
    if (declined.has(clubId)) return [];
    if (!backingCaseId && Object.values(state.prospectBacking ?? {}).some(c => c.playerId === playerId &&
        c.destination?.clubId === clubId && canWorkBackingCase(state,c))) return [];
    if (state.loanRecommendations?.some(r => r.agencyTrial && r.status === "pending" && r.playerId === playerId && r.targetClubId === clubId)) return [];
    const call = finance.seniorScoutingCall;
    const vacancy = call?.kind === "openVacancy" && call.clubId === clubId && report && canNominateForSeniorCall(state, call, report) ? call : undefined;
    if (report?.staffVacancySource && !vacancy) return [];
    if (vacancy && gameDateOrdinal(addGameWeeks(state.fixtures ?? {}, now, 1)) > gameDateOrdinal(expires)) return [];
    if (Object.values(state.seniorIntroductions ?? {}).some(i => i.status === "open" && i.clubId === clubId && i.vacancyTrial
      && fitsSeniorVacancy(player, i.vacancyTrial.position) && gameDateOrdinal(i.expires) >= nowOrdinal)) return [];
    if (!club || isClubBlacklisted(finance, clubId) || clubId === ownerClubId || (loan && loan.loanClubId !== clubId)
      || (agent && (agent.releasedFrom === clubId || agent.npcInterest.length >= 3 || agent.npcInterest.some(i => i.clubId === clubId)))
      || getCommissionDisclosureRisk(state, playerId, clubId) || (report && (!canPitchPlacementReport(state, report, clubId) ||
        (!report.staffVacancySource && !backingReportEvidenceAllowed(state, report, clubId))))) return [];
    const priorMove = state.playerMovementHistory?.some(move => move.playerId === playerId && move.toClubId === clubId
      && move.season === now.season && move.week === now.week && move.type !== "loanStart");
    if (alreadyDelivered.has(clubId) || priorMove || report?.retainerDelivery?.clubId === clubId || report?.creditedClientClubId === clubId) return [];
    const id = "senior-introduction:" + [scout.id, playerId, clubId, source.kind, source.id,
      loan?.id ?? (ownerClubId || String(agent && agent.releasedSeason)), ...(vacancy ? [vacancy.id] : [])].map(encodeURIComponent).join(":");
    if (state.seniorIntroductions?.[id] || Object.values(state.seniorIntroductions ?? {}).some(prior =>
      prior.playerId === playerId && prior.clubId === clubId && prior.status === "open" && gameDateOrdinal(prior.expires) >= nowOrdinal)) return [];
    return [{ club, reason: vacancy?.reason ?? reason, introduction: { id, scoutId: scout.id, playerId, clubId, source,
      ...(vacancy && { vacancyTrial: { callId: vacancy.id, position: vacancy.position, incumbentIds: [...vacancy.playersAtPosition],
        date: addGameWeeks(state.fixtures ?? {}, now, 1), status: "booked" as const } }),
      pathway, ownerClubId: ownerClubId || undefined, loanDealId: loan?.id, priorMovementIds, sent: now, expires } }];
  }).sort((a,b) => a.club.name.localeCompare(b.club.name) || a.club.id.localeCompare(b.club.id));
}

export function seniorIntroductionQuotes(state: GameState, recipient: SeniorRecipient): AgencyPlacementQuote[] {
  return quoteAgencyPlacement(state, { playerId: recipient.introduction.playerId, clubId: recipient.club.id,
    sourceId: recipient.introduction.id, pathway: "firstTeam" });
}

/** Re-evaluate authority, scope, current terms and club availability at the actual point of disclosure. */
export function sendSeniorIntroduction(state: GameState, playerId: string, clubId: string,
  choice: AgencyPlacementQuote["choice"], quoteId: string, reportId?: string, backingCaseId?: string, acceptUncertainty?: boolean, conditionId?: string): GameState {
  const recipient = seniorIntroductionRecipients(state, playerId, reportId, backingCaseId).find(row => row.club.id === clubId);
  if (!recipient) return state;
  const backingCase = backingCaseId ? state.prospectBacking?.[backingCaseId] : undefined;
  const destination = backingCase?.destination;
  if (backingCase?.reserve && (!backingCase.reserve.ready || !reservePrimaryFailed(state, backingCase))) return state;
  const evidence = backingCase && destination && backingWatchEvidence(state,playerId,clubId,destination.question,backingCase.opened);
  if (backingCase && !evidence) {
    const target = backingDestinations(state,backingCase).find(row => row.clubId === clubId);
    if (!target || target.requiresRoleEvidence || acceptUncertainty !== true) return state;
  }
  const quote = seniorIntroductionQuotes(state, recipient).find(item => item.id === quoteId && item.choice === choice);
  if (!quote) return state;
  const intro: SeniorIntroduction = { ...recipient.introduction, quoted: quote, status: "open", ...(backingCaseId && {backingCaseId}) };
  let updated = state;
  if (conditionId) {
    const call = state.finances?.seniorScoutingCall;
    const report = intro.source.kind === "report" && state.reports[intro.source.id];
    if (!call || !report || call.id !== intro.vacancyTrial?.callId) return state;
    const reply = qualifyRoleRecommendation(state,playerId,call.roleDemand,conditionId,disclosedRoleSources(report),
      {season:report.submittedSeason,week:report.submittedWeek}, report.id);
    if (!reply) return state;
    updated = recordSeniorRoleReply(state,call,reply);
    if (reply.response === "seekEvidence") return updated;
    intro.vacancyTrial = { ...intro.vacancyTrial!, roleCondition:reply };
  }
  if (intro.pathway === "freeAgent" && !intro.vacancyTrial) {
    const agent = state.freeAgentPool!.agents.find(item => item.playerId === playerId)!;
    const considered = considersIntroducedFreeAgent(state, state.players[playerId], agent, recipient.club, createRNG(intro.id));
    if (considered) {
      updated = { ...updated, freeAgentPool: { ...state.freeAgentPool!, agents: state.freeAgentPool!.agents.map(item =>
        item.playerId === playerId ? { ...item, npcInterest: [...item.npcInterest, { clubId, offerWeek: state.currentWeek, accepted: false }] } : item) } };
    } else {
      intro.status = "declined";
      intro.resolved = intro.sent;
    }
  }
  if (intro.source.kind === "report") {
    const linked = ensureScoutingCaseForReport(state.scoutingCases ?? {}, state.reports[intro.source.id], { activateReport: false });
    const delivery = { id: intro.id, caseId: linked.scoutingCase.id, reportId: linked.report.id, clubId,
      channel: "seniorIntroduction" as const, status: "delivered" as const, deliveredWeek: state.currentWeek, deliveredSeason: state.currentSeason };
    updated = { ...updated, reports: { ...state.reports, [linked.report.id]: linked.report },
      reportDeliveries: { ...state.reportDeliveries, [intro.id]: delivery }, scoutingCases: { ...linked.scoutingCases,
        [delivery.caseId]: { ...linked.scoutingCase, deliveryIds: [...new Set([...linked.scoutingCase.deliveryIds, intro.id])] } } };
  }
  if (intro.vacancyTrial) {
    const finance = updated.finances!;
    updated = { ...updated, finances: { ...finance, seniorScoutingCall: { ...finance.seniorScoutingCall!, nominationId: intro.id } } };
  }
  if (backingCase && destination) {
    const history: ProspectBackingCase["history"] = [...backingCase.history];
    if (evidence) history.push({ kind:"watch", date:intro.sent, clubId, sourceId:evidence.evidenceId,
      text:evidence.observer+" · S"+evidence.season+" W"+evidence.week+". "+evidence.detail });
    history.push({ kind:"refer", date:intro.sent, clubId, sourceId:intro.id,
      text:evidence ? "You recommended "+backingCase.playerName+" to "+destination.clubName+"."
        : "You sent the report to "+destination.clubName+" and recorded that the new role was still untested." });
    updated = { ...updated, prospectBacking: { ...updated.prospectBacking, [backingCase.id]: {
      ...backingCase, status:"referred", referralId:intro.id, due:undefined, reserve:undefined, history
    }}};
  }
  const returnEvidence = independentTrialReceipt(state, intro.vacancyTrial?.callId, playerId);
  return rememberSeniorRecommendation({ ...updated, seniorIntroductions: { ...state.seniorIntroductions, [intro.id]: intro } }, intro.id, returnEvidence);
}
