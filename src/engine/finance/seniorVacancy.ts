import type { GameState, Player, PlayerAttribute, Position, ScoutReport, StaffScoutingWorkProduct } from "../core/types";
import type { SeniorScoutingCall } from "../core/types/seniorIntroduction";
import { gameDateOrdinal } from "../core/gameDate";
import { canPitchPlacementReport } from "../youth/placementOffers";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { ensureClientRelationship, recordClientDelivery } from "./clientRelationships";
import { hasDatedStaffPerformance } from "./staffWorkReview";

const backPost = { request: "defend the back post when the ball comes from the opposite wing", skill: "marking" } as const;
const wing = { request: "receive under pressure and get past the first defender", skill: "dribbling" } as const;
export const vacancyBrief: Record<Position, { request: string; skill: PlayerAttribute }> = {
  GK: { request: "read a cross before committing to the catch", skill: "anticipation" },
  CB: { request: "track the runner when the line steps out", skill: "defensiveAwareness" },
  RB: backPost, LB: backPost, RW: wing, LW: wing,
  CDM: { request: "protect the centre when a teammate loses possession", skill: "positioning" },
  CM: { request: "receive on the turn and find an outlet under pressure", skill: "firstTouch" },
  CAM: { request: "spot the spare runner between the lines", skill: "vision" },
  ST: { request: "separate from a marker before the delivery", skill: "offTheBall" },
};

export function fitsSeniorVacancy(player: Player, position: Position) {
  return player.position === position || player.secondaryPositions?.includes(position);
}

export function seniorVacancyFilled(state: GameState, clubId: string, position: Position, incumbentIds: readonly string[]) {
  return state.clubs[clubId]?.playerIds.some(id => state.players[id]?.position === position && !incumbentIds.includes(id));
}

export function canAnswerSeniorCall(state: GameState, call: SeniorScoutingCall): boolean {
  return state.finances?.seniorScoutingCall?.id === call.id && !call.closed && !call.nominationId
    && state.scout.careerPath === "independent" && !state.scout.currentClubId && !!state.clubs[call.clubId]
    && gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }) <= gameDateOrdinal(call.expires)
    && !seniorVacancyFilled(state, call.clubId, call.position, call.playersAtPosition);
}

/** Only evidence already available when the owner filed this particular revision can support advice. */
export function seniorReportWatch(state: GameState, call: SeniorScoutingCall, report: ScoutReport) {
  const filed = gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek });
  if (report.scoutId !== state.scout.id || filed > gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek })
    || (report.decisionDeadlineSeason !== undefined && report.decisionDeadlineWeek !== undefined
      && gameDateOrdinal({ season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek }) < gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }))
    || (report.intendedClubId && report.intendedClubId !== call.clubId)
    || !canPitchPlacementReport(state, report, call.clubId) || getCommissionDisclosureRisk(state, report.playerId, call.clubId)
    || Object.values(state.reports).some(row => row.supersedesReportId === report.id)) return;
  if (report.staffVacancySource && report.staffVacancySource.callId === call.id && call.kind === "openVacancy") {
    const field = seniorStaffRead(state, report.playerId, report.staffVacancySource.workProductId);
    if (field?.status === "approved" && field.reviewerId === state.scout.id) return { season: field.createdSeason, week: field.createdWeek };
    return;
  }
  return (report.evidenceObservationIds ?? []).map(id => state.observations[id]).find(o => o && o.scoutId === state.scout.id
    && o.playerId === report.playerId && o.context === "liveMatch" && o.matchId && gameDateOrdinal(o) <= filed
    && (call.kind === "openVacancy" || (call.playerId === report.playerId && call.fixtureIds.includes(o.matchId))));
}

export function canNominateForSeniorCall(state: GameState, call: SeniorScoutingCall, report: ScoutReport) {
  const player = state.players[report.playerId];
  return canAnswerSeniorCall(state, call) && player && player.age >= 18 && player.clubId !== call.clubId
    && !player.onLoan && !state.retiredPlayerIds?.includes(player.id)
    && (call.kind === "openVacancy" ? fitsSeniorVacancy(player, call.position) : player.id === call.playerId && player.clubId === call.sourceClubId)
    && report.conviction !== "note" && report.recommendedAction !== "pass" && !!seniorReportWatch(state, call, report);
}

/** The director contributes one name; all other names must already belong to the owner's match notebook. */
export function seniorVacancyBook(state: GameState, call: SeniorScoutingCall): Player[] {
  const candidates = new Set([call.playerId]);
  if (call.kind === "openVacancy") {
    for (const watch of Object.values(state.observations)) {
      const p = state.players[watch.playerId];
      if (watch.scoutId === state.scout.id && watch.context === "liveMatch" && watch.matchId && p && fitsSeniorVacancy(p, call.position))
        candidates.add(p.id);
    }
    for (const product of state.finances?.staffWorkProducts ?? []) {
      const p = state.players[product.playerId];
      if (p && fitsSeniorVacancy(p, call.position) && isEligibleStaffRead(state, product)) candidates.add(p.id);
    }
  }
  return [...candidates].map(id => state.players[id]).filter(p => p && p.age >= 18 && !p.onLoan && p.clubId !== call.clubId
    && !state.retiredPlayerIds?.includes(p.id)).sort((a, b) => Number(b.id === call.playerId) - Number(a.id === call.playerId)
    || a.lastName.localeCompare(b.lastName) || a.id.localeCompare(b.id));
}

function isEligibleStaffRead(state: GameState, product: StaffScoutingWorkProduct) {
  return product.fixtureVisit && !product.clientClubId && !product.unsignedYouthId && hasDatedStaffPerformance(product)
    && ["approved", "keptPrivate", "awaitingReview"].includes(product.status)
    && gameDateOrdinal({ season: product.createdSeason, week: product.createdWeek }) <= gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
}

export function seniorStaffRead(state: GameState, playerId: string, workId?: string) {
  return state.finances?.staffWorkProducts?.filter(p => p.playerId === playerId && (!workId || p.id === workId) && isEligibleStaffRead(state, p))
    .sort((a,b) => b.createdSeason - a.createdSeason || b.createdWeek - a.createdWeek || a.id.localeCompare(b.id))[0];
}

/** Owner explicitly vouches for an identified employee's actual fixture. No personal observation or hidden valuation is created. */
export function endorseVacancyFieldReport(state: GameState, callId: string, workId: string): GameState {
  const call = state.finances?.seniorScoutingCall;
  const work = state.finances?.staffWorkProducts?.find(p => p.id === workId);
  if (!call || call.id !== callId || call.kind !== "openVacancy" || !canAnswerSeniorCall(state, call) || !work
    || work.status !== "approved" || work.reviewerId !== state.scout.id || !isEligibleStaffRead(state, work)) return state;
  const id = ["vacancy-endorsement", callId, work.id].join("/");
  if (state.reports[id]) return state;
  const report: ScoutReport = { id, playerId: work.playerId, scoutId: state.scout.id, intendedClubId: call.clubId,
    caseId: id, evidenceObservationIds: [], evidenceWatchSourceIds: [],
    submittedSeason: state.currentSeason, submittedWeek: state.currentWeek, estimatedValue: 0, qualityScore: work.signedOffQualityScore ?? work.qualityScore,
    staffVacancySource: { callId, workProductId: work.id }, conviction: "recommend", attributeAssessments: [], strengths: [], weaknesses: [],
    summary: "I back " + work.employeeName + "’s S" + work.createdSeason + " W" + work.createdWeek + " fixture report. "
      + work.signals.find(s => s.category === "performance")!.statement + " " + work.limitation };
  if (!canNominateForSeniorCall(state, call, report)) return state;
  return { ...state, reports: { ...state.reports, [id]: report } };
}

export function closeSeniorScoutingCall(state: GameState, id: string, passReportId?: string): GameState {
  const call = state.finances?.seniorScoutingCall;
  if (!call || call.id !== id || !canAnswerSeniorCall(state, call)) return state;
  let finances = state.finances!;
  let reports = state.reports;
  let closed = "You left this vacancy to the club without a recommendation.";
  if (passReportId) {
    const report = state.reports[passReportId];
    const player = report && state.players[report.playerId];
    if (!player || player.age < 18 || player.clubId === call.clubId || report.recommendedAction !== "pass" || !fitsSeniorVacancy(player, call.position)
      || report.seniorPassDeliveries?.some(d => d.clubId === call.clubId) || !seniorReportWatch(state, call, report)) return state;
    const club = state.clubs[call.clubId];
    closed = club.name + " accepted your advice to pass on " + player.firstName + " " + player.lastName + " and kept your report.";
    finances = recordClientDelivery(ensureClientRelationship(finances, club.id, state.currentWeek, state.currentSeason),
      club.id, 0, state.currentWeek, state.currentSeason);
    reports = { ...reports, [report.id]: { ...report, seniorPassDeliveries: [...(report.seniorPassDeliveries ?? []),
      { clubId: club.id, callId: call.id, season: state.currentSeason, week: state.currentWeek }] } };
  }
  const openAfterPass = !!passReportId && call.kind === "openVacancy";
  const decision: SeniorScoutingCall = { ...call, ...(openAfterPass ? {} : { closed }),
    ...(passReportId && { passReportId, passReportIds: [...(call.passReportIds ?? []), passReportId] }) };
  return { ...state, reports, finances: { ...finances, seniorScoutingCall: decision },
    inbox: [...state.inbox, { id: call.id + "/response/" + (passReportId ?? "close"), week: state.currentWeek, season: state.currentSeason, type: "feedback",
      title: state.clubs[call.clubId].name + " · " + call.position + " vacancy", body: closed, read: false, actionRequired: false,
      ...(passReportId && { relatedId: passReportId, relatedEntityType: "report" as const }) }] };
}
