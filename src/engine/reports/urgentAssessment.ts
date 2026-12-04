import type { GameState, ScoutReport } from "../core/types";
import type { CareerUrgentAssessment } from "../core/types/urgentAssessment";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import { createRNG } from "../rng";
import { recordReputationChange } from "../career/reputationJournal";
import { isClubBlacklisted } from "../network/clubAccess";
import { backingReportEvidenceAllowed } from "../finance/backingEvidenceRights";
import { conflictsWithGoalkeeperFirstCall } from "../finance/goalkeeperFirstCall";

const minimumQuality = 60;
const reward = 3;

function authorizedOwner(state: GameState, request: CareerUrgentAssessment) {
  return state.scout.id === request.ownerId && !!state.clubs[request.clubId] &&
    (state.scout.careerPath === "independent" || state.scout.currentClubId === request.clubId);
}

export function openUrgentAssessment(state: GameState, playerId: string) {
  const request = state.urgentAssessment;
  if (request?.status === "open" && request.playerId === playerId && authorizedOwner(state, request)
    && state.currentSeason === request.season && state.currentWeek >= request.week && state.currentWeek <= request.dueWeek) return request;
}

function closeMessage(state: GameState, request: CareerUrgentAssessment, result: string) {
  return state.inbox.map(message => message.id === request.id
    ? { ...message, actionRequired: false, body: message.body + "\n\n" + result }
    : message);
}

/** Issue at most one request per window, on a date the owner can actually play. */
export function updateUrgentAssessment(state: GameState): GameState {
  const prior = state.urgentAssessment;
  if (prior?.status === "open") {
    if (openUrgentAssessment(state, prior.playerId)) return state;
    state = { ...state, urgentAssessment: { ...prior, status: "expired" },
      inbox: closeMessage(state, prior, "This request closed without a delivery. Your standing is unchanged.") };
  }
  const window = state.transferWindow;
  if (!window?.isOpen || state.scout.primarySpecialization === "youth" ||
    state.currentWeek < window.openWeek || state.currentWeek > window.closeWeek ||
    (prior?.season === state.currentSeason && prior.week >= window.openWeek && prior.week <= window.closeWeek)) return state;

  const watched = [...new Set(Object.values(state.observations).filter(o => o.scoutId === state.scout.id && isFirsthandVisit(o) &&
    (o.season < state.currentSeason || (o.season === state.currentSeason && o.week <= state.currentWeek)))
    .map(o => o.playerId))].sort().filter(id => {
      const player = state.players[id];
      return player && !state.retiredPlayerIds?.includes(id) && player.age >= (state.scout.primarySpecialization === "firstTeam" ? 20 : 18);
    });
  if (!watched.length) return state;
  const rng = createRNG(state.seed + ":urgent:" + state.currentSeason + ":" + window.openWeek);
  const player = state.players[rng.pick(watched)];
  const home = state.clubs[player.clubId];
  const candidates = state.scout.careerPath === "independent"
    ? Object.values(state.clubs).filter(club => home && club.leagueId === home.leagueId && !isClubBlacklisted(state.finances, club.id)
      && !conflictsWithGoalkeeperFirstCall(state, player.id, club.id)).sort((a,b) => a.id.localeCompare(b.id))
    : state.scout.currentClubId && state.clubs[state.scout.currentClubId] ? [state.clubs[state.scout.currentClubId]] : [];
  if (!candidates.length) return state;
  const club = rng.pick(candidates);
  const dueWeek = Math.min(window.closeWeek, state.currentWeek + 1);
  const request: CareerUrgentAssessment = { id: "urgent:" + state.scout.id + ":" + state.currentSeason + ":" + window.openWeek,
    ownerId: state.scout.id, clubId: club.id, playerId: player.id, season: state.currentSeason,
    week: state.currentWeek, dueWeek, status: "open" };
  const name = player.firstName + " " + player.lastName;
  return { ...state, urgentAssessment: request, inbox: [...state.inbox, {
    id: request.id, season: request.season, week: request.week, type: "assignment", title: "Urgent assessment: " + name,
    body: club.name + " wants your assessment of " + name + " by the end of week " + dueWeek +
      ". In the report writer, choose to send the club a new, shareable report citing your own observation. A quality score of 60 or higher earns up to +3 reputation. A supported recommendation to pass qualifies.",
    read: false, actionRequired: true, relatedEntityType: "player", relatedId: player.id,
  }] };
}

/** Explicit consent accompanies the newly accepted immutable report. Ordinary private filing never delivers it. */
export function deliverUrgentAssessment(state: GameState, requestId: string | undefined, report: ScoutReport): GameState {
  if (!requestId) return state;
  const request = openUrgentAssessment(state, report.playerId);
  if (!request || request.id !== requestId || report.scoutId !== request.ownerId
    || state.reports[report.id] !== report || report.submittedWeek !== state.currentWeek || report.submittedSeason !== state.currentSeason
    || report.urgentAssessmentDelivery) return state;
  const hasEvidence = report.evidenceObservationIds?.some(id => {
    const o = state.observations[id];
    return o?.scoutId === request.ownerId && o.playerId === request.playerId && isFirsthandVisit(o)
      && (o.season < state.currentSeason || (o.season === state.currentSeason && o.week <= state.currentWeek));
  });
  const cleared = backingReportEvidenceAllowed(state, report, request.clubId) && !conflictsWithGoalkeeperFirstCall(state, report.playerId, request.clubId);
  if (!hasEvidence || !Number.isFinite(report.qualityScore) || report.qualityScore < minimumQuality || !cleared) {
    const id = request.id + ":undelivered:" + report.id;
    if (state.inbox.some(message => message.id === id)) return state;
    return { ...state, inbox: [...state.inbox, { id, season: state.currentSeason, week: state.currentWeek,
      type: "feedback", title: "Urgent assessment still open", body: !cleared ? "The rights to this evidence prevent delivery to the requesting club."
        : "The club needs a report with your own observed evidence and quality of at least 60. A stronger revision can still qualify before the deadline.",
      read: false, actionRequired: false, relatedEntityType: "player", relatedId: request.playerId }] };
  }
  const club = state.clubs[request.clubId];
  const date = { week: state.currentWeek, season: state.currentSeason };
  const scout = recordReputationChange(state.scout, { ...date, id: request.id, playerId: request.playerId,
    clubId: club.id, label: "Urgent assessment delivered to " + club.name }, reward);
  const delta = +(scout.reputation - state.scout.reputation).toFixed(6);
  const result = club.name + " received your report in week " + date.week + ". Reputation +" + delta + ".";
  return { ...state, scout, urgentAssessment: { ...request, status: "delivered", reportId: report.id },
    reports: { ...state.reports, [report.id]: { ...report, urgentAssessmentDelivery: { ...date, requestId, clubId: club.id } } },
    inbox: [...closeMessage(state, request, result), { id: request.id + ":delivered", ...date, type: "feedback",
      title: "Urgent assessment delivered", body: result, read: false, actionRequired: false, relatedEntityType: "player", relatedId: request.playerId }] };
}
