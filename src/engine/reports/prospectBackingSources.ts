import type { GameDate, GameState } from "../core/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import type { SeniorIntroduction } from "../core/types/seniorIntroduction";
import { gameDateOrdinal } from "../core/gameDate";
import { agencyPlacementQuoteId } from "../finance/agencyPlacementQuoteId";

const realDate = (d: GameDate | undefined): d is GameDate =>
  !!d && Number.isSafeInteger(d.season) && d.season > 0 && Number.isSafeInteger(d.week) && d.week > 0 && d.week < 1000;

/** Establish the original disclosure independently from its financial terms. */
export function sourcedOrdinaryReferral(state: GameState, item: ProspectBackingCase, intro: SeniorIntroduction | undefined): intro is SeniorIntroduction {
  if (!intro || intro.backingCaseId || intro.id === item.id || intro.clubId === item.destination?.clubId ||
    intro.scoutId !== state.scout.id || intro.playerId !== item.playerId || intro.ownerClubId !== item.ownerClubId ||
    !realDate(intro.sent) || !realDate(intro.expires) || gameDateOrdinal(intro.expires) < gameDateOrdinal(intro.sent) ||
    state.seniorIntroductions?.[intro.id] !== intro || !intro.source?.id) return false;
  if (intro.source.kind === "report") {
    const filed = state.reportDeliveries?.[intro.id], report = state.reports?.[intro.source.id];
    return filed?.id === intro.id && filed.channel === "seniorIntroduction" && filed.reportId === intro.source.id &&
      filed.clubId === intro.clubId && filed.deliveredSeason === intro.sent.season && filed.deliveredWeek === intro.sent.week &&
      (!report || (report.scoutId === intro.scoutId && report.playerId === item.playerId));
  }
  const prefix = "senior-introduction:" + [intro.scoutId, intro.playerId, intro.clubId, intro.source.kind, intro.source.id].map(encodeURIComponent).join(":") + ":";
  if (!intro.id.startsWith(prefix)) return false;
  if (intro.source.kind === "observation") {
    const seen = state.observations?.[intro.source.id];
    return seen?.id === intro.source.id && seen.scoutId === intro.scoutId && seen.playerId === intro.playerId &&
      gameDateOrdinal(seen) <= gameDateOrdinal(intro.sent);
  }
  return intro.source.kind === "freeAgentDiscovery" && intro.pathway === "freeAgent" && intro.source.id === intro.playerId &&
    !!state.freeAgentPool?.agents.some(agent => agent.playerId === intro.playerId && agent.discoveredByScout);
}

export function acceptedPrimaryTerms(intro: SeniorIntroduction) {
  const q = intro.quoted;
  if (q && q.sourceId === intro.id && q.playerId === intro.playerId && q.clubId === intro.clubId &&
    q.pathway === "firstTeam" && realDate(q.quoted) && gameDateOrdinal(q.quoted) === gameDateOrdinal(intro.sent) &&
    (q.choice === "guaranteed" || q.choice === "upside") && Array.isArray(q.clauses) &&
    q.clauses.some(c => c?.kind === "registration" && Number.isSafeInteger(c.amount) && c.amount > 0) &&
    q.id === agencyPlacementQuoteId(q)) return q;
}

export function reservePrimaryFailed(state: GameState, item: ProspectBackingCase): boolean {
  const held = item.reserve, first = held && state.seniorIntroductions?.[held.primaryReferralId];
  if (!held || !sourcedOrdinaryReferral(state, item, first) || first.clubId !== held.primaryClubId ||
    !acceptedPrimaryTerms(first) || !["declined", "expired", "closed"].includes(first.status) || !realDate(first.resolved)) return false;
  const now = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }), resolved = gameDateOrdinal(first.resolved);
  return resolved >= gameDateOrdinal(first.sent) && resolved <= now && (!held.ready || gameDateOrdinal(held.ready) <= now);
}
