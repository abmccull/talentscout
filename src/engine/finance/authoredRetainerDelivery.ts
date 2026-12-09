import type { GameDate, GameState, RetainerBrief, RetainerContract, ScoutReport } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { getScoutingSourceKey } from "../scout/abilityProjection";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { normalizeCountryKey } from "@/lib/country";
import { canPitchPlacementReport } from "../youth/placementOffers";
import { readDecisionEvidenceObservationIds } from "../reports/archivedDecisionEvidence";
import { getFiledReportAction } from "../reports/reportAccountability";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { ensureClientRelationship, recordClientDelivery } from "./clientRelationships";
import { isValidYouthRetainerBrief } from "./retainerBriefs";
import { recordRetainerDelivery } from "./retainers";
import { adviceVisitKey } from "./clientAdviceHistory";

function citedSources(state: GameState, report: ScoutReport, playerId: string) {
  const filed = gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek });
  const ids = [...(report.evidenceObservationIds ?? []), ...(readDecisionEvidenceObservationIds(report) ?? [])];
  return ids.flatMap(id => {
    const observation = state.observations[id];
    if (!observation || observation.scoutId !== report.scoutId || gameDateOrdinal(observation) > filed
      || (observation.playerId !== playerId && state.unsignedYouth?.[observation.playerId]?.player.id !== playerId)) return [];
    return [getScoutingSourceKey(observation) ?? `observation:${observation.id}`];
  });
}

/** Work can recover a suspended contract by its next invoice close. */
export function retainerHasDeliveryWindow(contract: RetainerContract, date: GameDate): boolean {
  if (contract.status !== "active" && contract.status !== "suspended") return false;
  const now = gameDateOrdinal(date);
  if (contract.startSeason !== undefined && contract.startWeek !== undefined
    && gameDateOrdinal({ season: contract.startSeason, week: contract.startWeek }) > now) return false;
  return contract.nextSettlementSeason === undefined || contract.nextSettlementWeek === undefined
    || gameDateOrdinal({ season: contract.nextSettlementSeason, week: contract.nextSettlementWeek }) >= now;
}

/** Shared evidence fit for a dated contract or prospective client brief. */
export function reportsMatchingRetainerBrief(state: GameState, clubId: string, brief: RetainerBrief | undefined): ScoutReport[] {
  const finances = state.finances;
  if (!finances || state.scout.careerPath !== "independent" || finances.careerPath !== "independent"
    || !state.clubs[clubId] || !isValidYouthRetainerBrief(brief)) return [];
  const now = gameDateOrdinal({ week: state.currentWeek, season: state.currentSeason });
  const reports = Object.values(state.reports);
  const superseded = new Set(reports.map(report => report.supersedesReportId).filter(Boolean));
  const credited = new Set(finances.retainerContracts.filter(item => item.clubId === clubId)
    .flatMap(item => item.deliveredReportIds ?? []));
  for (const report of reports) {
    if (report.retainerDelivery?.clubId === clubId || report.creditedClientClubId === clubId) credited.add(report.id);
  }
  for (const delivery of Object.values(state.reportDeliveries ?? {})) {
    if (delivery.clubId === clubId && delivery.reportId) credited.add(delivery.reportId);
  }
  const usedSources = new Map<string, Set<string>>();
  for (const job of finances.clientFieldwork ?? []) {
    if (job.clubId !== clubId || !job.advice?.retainerContractId) continue;
    for (const row of job.advice.citations) {
      const sources = usedSources.get(row.playerId) ?? new Set<string>();
      sources.add(row.sourceId);
      const observation = state.observations[row.id];
      if (observation && adviceVisitKey(observation) === row.sourceId) sources.add("observation:" + observation.id);
      usedSources.set(row.playerId, sources);
    }
  }
  for (const id of credited) {
    const used = state.reports[id];
    if (!used) continue;
    const playerId = state.unsignedYouth?.[used.playerId]?.player.id ?? used.playerId;
    const sources = usedSources.get(playerId) ?? new Set<string>();
    for (const source of used.evidenceWatchSourceIds ?? []) sources.add(source);
    for (const source of citedSources(state, used, playerId)) sources.add(source);
    usedSources.set(playerId, sources);
  }
  return reports.filter(report => {
    if (report.scoutId !== state.scout.id || report.retainerDelivery || report.creditedClientClubId || credited.has(report.id)
      || superseded.has(report.id) || getFiledReportAction(report) === "pass"
      || !Number.isFinite(report.qualityScore) || report.qualityScore < brief.minimumReportQuality
      || gameDateOrdinal({ week: report.submittedWeek, season: report.submittedSeason }) > now
      || !canPitchPlacementReport(state, report, clubId)) return false;
    const canonicalId = state.unsignedYouth?.[report.playerId]?.player.id ?? report.playerId;
    if (canonicalId !== report.playerId && getCommissionDisclosureRisk(state, canonicalId, clubId)) return false;
    const person = resolvePlayerEntity(state, canonicalId);
    if (!person || person.isRetired || person.player.clubId === clubId || person.player.contractClubId === clubId
      || !brief.targetPositions.includes(person.player.position) || person.player.age < brief.ageRange[0] || person.player.age > brief.ageRange[1]) return false;
    if (brief.country) {
      const employer = state.clubs[person.player.clubId];
      const playingCountry = person.unsignedYouth?.country ?? (employer && state.leagues?.[employer.leagueId]?.country);
      if (normalizeCountryKey(playingCountry) !== normalizeCountryKey(brief.country)) return false;
    }
    if (finances.clientFieldwork?.some(job => job.reportId === report.id || (job.status === "active"
      && job.playerId === person.playerId && (job.clubId !== clubId || gameDateOrdinal(job.opened)
        <= gameDateOrdinal({ week: report.submittedWeek, season: report.submittedSeason }))))) return false;
    return citedSources(state, report, person.playerId).some(source => !usedSources.get(person.playerId)?.has(source));
  });
}

function reportsForRetainer(state: GameState, contract: RetainerContract): ScoutReport[] {
  return contract.reportsDeliveredThisMonth < contract.requiredReportsPerMonth
    ? reportsMatchingRetainerBrief(state, contract.clubId, contract.brief) : [];
}

/** Uses retained named evidence and the recipient's actual contract and disclosure rights. */
export function eligibleRetainerReports(state: GameState, contractId: string): ScoutReport[] {
  const contract = state.finances?.retainerContracts.find(item => item.id === contractId);
  const date = { season: state.currentSeason, week: state.currentWeek };
  return contract && retainerHasDeliveryWindow(contract, date) ? reportsForRetainer(state, contract) : [];
}

/** Preview existing evidence for a real pending offer without accepting it. */
export function eligibleRetainerOfferReports(state: GameState, offer: Pick<RetainerContract, "id">): ScoutReport[] {
  const pending = state.finances?.pendingRetainerOffers?.find(item => item.id === offer.id);
  if (!pending || pending.status !== "active") return [];
  const date = { season: state.currentSeason, week: state.currentWeek };
  if (pending.offerExpiresSeason !== undefined && pending.offerExpiresWeek !== undefined
    && gameDateOrdinal({ season: pending.offerExpiresSeason, week: pending.offerExpiresWeek }) <= gameDateOrdinal(date)) return [];
  if (pending.offeredSeason !== undefined && pending.offeredWeek !== undefined
    && gameDateOrdinal({ season: pending.offeredSeason, week: pending.offeredWeek }) > gameDateOrdinal(date)) return [];
  return retainerHasDeliveryWindow(pending, date) ? reportsForRetainer(state, pending) : [];
}

export function deliverRetainerReport(state: GameState, contractId: string, reportId: string): GameState {
  const report = eligibleRetainerReports(state, contractId).find(item => item.id === reportId);
  const contract = state.finances?.retainerContracts.find(item => item.id === contractId);
  if (!report || !contract || !state.finances) return state;
  const player = resolvePlayerEntity(state, state.unsignedYouth?.[report.playerId]?.player.id ?? report.playerId)?.player;
  const finance = recordRetainerDelivery(state.finances, contract.clubId, report, player, contractId);
  if (!finance.retainerContracts.find(item => item.id === contract.id)?.deliveredReportIds?.includes(report.id)) return state;
  const { currentWeek: week, currentSeason: season } = state;
  const relationship = ensureClientRelationship(finance, contract.clubId, week, season);
  return { ...state,
    reports: { ...state.reports, [report.id]: { ...report, creditedClientClubId: contract.clubId,
      retainerDelivery: { contractId, clubId: contract.clubId, week, season } } },
    finances: recordClientDelivery(relationship, contract.clubId, 0, week, season),
  };
}
