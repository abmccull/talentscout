import { gameDateOrdinal } from "../core/gameDate";
import type { GameDate, GameState, ScoutReport } from "../core/types";
import type { SeniorScoutingCall } from "../core/types/seniorIntroduction";
import { getFieldworkProblem, FIELDWORK_BRIEFS } from "../fieldwork/incidents";
import { conflictsWithGoalkeeperFirstCall } from "./goalkeeperFirstCall";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import type { ClubRoleDemand, VacancyRoleReply } from "./clubRoleDemand";

export interface RoleConditionSource extends GameDate {
  id: string;
  observationId?: string;
  workProductId?: string;
  witnessName?: string;
  sourceId: string;
  briefId: string;
  label: string;
  detail: string;
}

const clubBriefs = new Map(FIELDWORK_BRIEFS.map(row => [row.briefId,row.position]));

export function disclosedRoleSources(report: ScoutReport) {
  const ids = report.evidenceObservationIds ?? [];
  return report.staffVacancySource ? [...ids, report.staffVacancySource.workProductId] : ids;
}

/** Only a previously named, actually marked subject can support a conditional disclosure. */
export function roleConditionSources(state: GameState, playerId: string, allowedIds?: readonly string[], filed?: GameDate) {
  const out: RoleConditionSource[] = [];
  const latest = gameDateOrdinal(filed ?? { season: state.currentSeason, week: state.currentWeek });
  for (const watch of Object.values(state.observations ?? {})) {
    if (watch.scoutId !== state.scout.id || watch.playerId !== playerId || gameDateOrdinal(watch) > latest || (allowedIds && !allowedIds.includes(watch.id))) continue;
    const official = watch.matchId && state.fixtures?.[watch.matchId]?.fieldworkAccount;
    if (official && watch.fieldworkMarkIds?.length) {
      const marks = new Set(watch.fieldworkMarkIds);
      for (const fact of official.spells.flatMap(spell => spell.accounts)) {
        if (!marks.has(fact.id) || !official.marks.includes(fact.id) || fact.playerId !== playerId || fact.vantage !== "actor" || !fact.problemId) continue;
        const job = getFieldworkProblem(fact.problemId);
        if (job && clubBriefs.has(job.briefId)) out.push({ id: fact.id, observationId: watch.id, sourceId: official.fixtureId, briefId: job.briefId, label: job.brief, detail: fact.detail, season: watch.season, week: watch.week });
      }
    }
    const incident = watch.rolePassage?.fieldwork;
    const problem = incident?.actorId === playerId ? getFieldworkProblem(incident.problemId) : undefined;
    if (!watch.fieldworkMarkIds?.length && problem && clubBriefs.has(problem.briefId) && watch.matchId && watch.context === "liveMatch") {
      out.push({ id: watch.id, observationId: watch.id, sourceId: watch.matchId, briefId: problem.briefId, label: problem.brief, detail: watch.rolePassage!.minute + "′", season: watch.season, week: watch.week });
    }
    if (!(watch.eyeTestMarkIds?.length)) continue;
    for (const entry of Object.values(state.reflectionJournal ?? {})) {
      if (!entry.fieldAccounts?.length || entry.season !== watch.season || entry.week !== watch.week
        || (watch.sourceSessionId && entry.sessionId !== watch.sourceSessionId)) continue;
      for (const mark of entry.eyeTestMarks ?? []) {
        if (mark.contextual || mark.playerId !== playerId || !watch.eyeTestMarkIds.includes(mark.id)) continue;
        const fact = entry.fieldAccounts.find(a => a.vantage === "actor" && a.subject?.playerId === playerId && a.factId === mark.factId && `field:${a.sourceId}:${a.phaseIndex}` === mark.clipId);
        const job = fact?.problemId && getFieldworkProblem(fact.problemId);
        if (fact && job && clubBriefs.has(job.briefId)) out.push({ id: mark.id, observationId: watch.id, sourceId: fact.sourceId, briefId: job.briefId, label: job.brief, detail: fact.text, season: watch.season, week: watch.week });
      }
    }
  }
  for (const work of state.finances?.staffWorkProducts ?? []) {
    if (work.playerId !== playerId || (allowedIds && !allowedIds.includes(work.id)) || work.clientClubId ||
      work.status !== "approved" || work.reviewerId !== state.scout.id) continue;
    const date = { season: work.createdSeason, week: work.createdWeek };
    const witness = work.fixtureVisit?.witness;
    if (gameDateOrdinal(date) > latest || witness?.vantage !== "actor") continue;
    const job = getFieldworkProblem(witness.problemId);
    if (job && clubBriefs.has(job.briefId)) out.push({
      id: work.id, workProductId: work.id, witnessName: work.employeeName,
      sourceId: witness.sourceId, briefId: job.briefId, label: job.brief, detail: witness.detail, ...date
    });
  }
  return [...new Map(out.map(row => [row.id, row])).values()].sort((a, b) => gameDateOrdinal(b) - gameDateOrdinal(a) || a.id.localeCompare(b.id));
}

export function qualifyRoleRecommendation(state: GameState, playerId: string, demand: ClubRoleDemand | undefined,
  conditionId: string, allowedIds?: readonly string[], filed?: GameDate, reportId?: string): VacancyRoleReply | undefined {
  if (!demand || !state.clubs[demand.clubId]) return;
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  if (today < gameDateOrdinal(demand.issued) || today > gameDateOrdinal(demand.expires)
    || conflictsWithGoalkeeperFirstCall(state,playerId,demand.clubId) || getCommissionDisclosureRisk(state,playerId,demand.clubId)) return;
  const source = roleConditionSources(state, playerId, allowedIds, filed).find(row => row.id === conditionId);
  if (!source) return;
  return {
    playerId, demand, sourceId: source.sourceId, evidenceId: source.id, ...(source.observationId && { observationId: source.observationId }), ...(source.workProductId && { workProductId: source.workProductId, witnessName: source.witnessName }),
    briefId: source.briefId, label: source.label, evidenceDetail: source.detail, ...(reportId && {reportId}),
    evidenceDate: { season: source.season, week: source.week }, submitted: { season: state.currentSeason, week: state.currentWeek },
    response: clubBriefs.get(source.briefId) !== demand.position || (demand.briefId && demand.briefId !== source.briefId) ? "seekEvidence" : "consider"
  };
}

export function rememberVacancyRole(state: GameState, vacancyId: string, reply: VacancyRoleReply): GameState {
  const f = state.finances;
  if (!f || f.vacancyRoleDecisions?.some(item => item.vacancyId === vacancyId && item.evidenceId === reply.evidenceId && item.response === reply.response)) return state;
  return { ...state, finances: { ...f, vacancyRoleDecisions: [...(f.vacancyRoleDecisions ?? []), { ...reply, vacancyId }] } };
}

export function recordSeniorRoleReply(state: GameState, call: SeniorScoutingCall, reply: VacancyRoleReply) {
  if (call.roleReplies?.some(r => r.playerId === reply.playerId && r.evidenceId === reply.evidenceId && r.response === reply.response)) return state;
  const saved = rememberVacancyRole(state, call.id, reply);
  return { ...saved, finances: { ...saved.finances!, seniorScoutingCall: { ...call, roleReplies: [...(call.roleReplies ?? []), reply] } } };
}

export function roleReplyText(reply: VacancyRoleReply) {
  return reply.response === "seekEvidence"
    ? "You recommended the player for the " + reply.label.toLowerCase() + " role. The director wants evidence for the " + (reply.demand.label?.toLowerCase() ?? reply.demand.position) + " job before using the trial place."
    : "The director will consider the player for the " + reply.label.toLowerCase() + " role, based on " + (reply.witnessName ? reply.witnessName + "’s" : "your") + " S" + reply.evidenceDate.season + " W" + reply.evidenceDate.week + " visit.";
}
