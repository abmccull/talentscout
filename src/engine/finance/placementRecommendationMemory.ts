import type { GameDate, GameState, ScoutReport } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import type { TrialReturnReceipt } from "./trialReturnReceiptTypes";
import { snapshotTrialReturn } from "./trialReturnReceipt";
import { activeTrialVacancies } from "./trialComparisons";
import { getTrialPreference } from "./trialComparisonRecords";

export interface PlacementRecommendation {
  id: string;
  playerId: string;
  clubId: string;
  sent: GameDate;
  lastTrialWeek?: number;
  returnEvidence?: TrialReturnReceipt;
  reportId?: string;
  judgment?: { date: GameDate; reason: string; fromComparison?: boolean };
  witness?: { date: GameDate; name: string; sourceId: string; detail?: string };
}

export interface MinutesConversation {
  playerId: string;
  clubId: string;
  date: GameDate;
  speaker: string;
  detail: string;
  fixtures: { id: string; season: number; week: number; minutes: number; opponent: string }[];
  /** Fixtures already completed when the manager answered, for ordering two events within the same game week. */
  knownThisWeek?: string[];
  update?: { date: GameDate; sourceId: string; detail: string };
}
export interface PlacementFollowThroughBook {
  loans?: Record<string, import("./agencyLoanPlacements").AgencyLoanPlacement>;
  recommendations?: Record<string, PlacementRecommendation>;
  minutesCalls?: Record<string, MinutesConversation>;
  firstAppearances?: Record<string, { fixtureId: string; date: GameDate; opponent: string; minutes: number }>;
}

const dateOf = (season: number, week: number): GameDate => ({ season, week });

/** A report supplied to this destination may be read back even if it predates this feature. */
export function reportRecommendation(state: GameState, id: string, playerId: string, clubId: string, sent: GameDate,
  report?: ScoutReport, watchId?: string): PlacementRecommendation {
  const source = report && report.scoutId === state.scout.id && report.playerId === playerId
    && (!report.intendedClubId || report.intendedClubId === clubId)
    && gameDateOrdinal(dateOf(report.submittedSeason, report.submittedWeek)) <= gameDateOrdinal(sent) ? report : undefined;
  const filed = source ? dateOf(source.submittedSeason, source.submittedWeek) : sent;
  const reason = source?.decisionReceipt?.summary || source?.summary;
  const row: PlacementRecommendation = { id, playerId, clubId, sent, ...(source && { reportId: source.id }),
    ...(reason?.trim() && { judgment: { date: filed, reason } }) };
  const staff = source?.staffVacancySource && state.finances?.staffWorkProducts?.find(w =>
    w.id === source.staffVacancySource!.workProductId && w.playerId === playerId && w.fixtureVisit
    && w.reviewerId === state.scout.id && gameDateOrdinal(dateOf(w.createdSeason, w.createdWeek)) <= gameDateOrdinal(filed));
  if (staff) {
    row.witness = { sourceId: staff.id, date: dateOf(staff.createdSeason, staff.createdWeek), name: staff.employeeName,
      detail: staff.signals.find(signal => signal.category === "performance")?.statement };
  } else {
    const watch = (source?.evidenceObservationIds ?? (watchId ? [watchId] : [])).map(obs => state.observations?.[obs])
      .filter(obs => obs && obs.playerId === playerId && obs.scoutId === state.scout.id && isFirsthandVisit(obs)
        && gameDateOrdinal(obs) <= gameDateOrdinal(filed)).sort((a,b) => gameDateOrdinal(a) - gameDateOrdinal(b) || a.id.localeCompare(b.id))[0];
    if (watch) row.witness = { name: [state.scout.firstName, state.scout.lastName].filter(Boolean).join(" ") || "You",
      date: dateOf(watch.season, watch.week), sourceId: watch.id, detail: watch.flaggedMoments?.[0]?.description };
  }
  return row;
}

function remember(state: GameState, row: PlacementRecommendation, vacancyId?: string, beforeDisclosure?: GameState): GameState {
  const book = state.placementFollowThrough;
  if (book?.recommendations?.[row.id]) return state;
  const preference = vacancyId && getTrialPreference(state, vacancyId, row.playerId);
  if (preference && preference.clubId === row.clubId && preference.reviewerId === state.scout.id
    && gameDateOrdinal(preference) <= gameDateOrdinal(row.sent)) {
    row.judgment = { date: dateOf(preference.season, preference.week), reason: preference.reason, fromComparison: true };
    const cited = preference.sourceRefs.find(ref => ref.playerId === row.playerId && gameDateOrdinal(ref) <= gameDateOrdinal(preference));
    if (cited) row.witness = { date: dateOf(cited.season, cited.week), name: cited.observer, detail: cited.detail, sourceId: cited.sourceId };
  }
  if (vacancyId && beforeDisclosure && (beforeDisclosure.followUpWatchHistory || beforeDisclosure.followUpQuestions)) {
    const vacancy = activeTrialVacancies(beforeDisclosure).find(item => item.id === vacancyId);
    if (vacancy) {
      const receipt = snapshotTrialReturn(beforeDisclosure, vacancy.position, vacancy.candidates, row.playerId);
      if (receipt) row.returnEvidence = receipt;
    }
  }
  if (!row.judgment && !row.witness && !row.returnEvidence) return state;
  return { ...state, placementFollowThrough: { ...book, recommendations: { ...book?.recommendations, [row.id]: row } } };
}

export function rememberSeniorRecommendation(state: GameState, introductionId: string, beforeDisclosure?: GameState): GameState {
  const intro = state.seniorIntroductions?.[introductionId];
  if (!intro || intro.scoutId !== state.scout.id || intro.status !== "open") return state;
  const row = reportRecommendation(state, intro.id, intro.playerId, intro.clubId, intro.sent,
    intro.source.kind === "report" ? state.reports?.[intro.source.id] : undefined,
    intro.source.kind === "observation" ? intro.source.id : undefined);
  return remember(state, row, intro.vacancyTrial?.callId, beforeDisclosure);
}

export function rememberLoanRecommendation(state: GameState, id: string, beforeDisclosure?: GameState): GameState {
  const rec = state.loanRecommendations?.find(r => r.id === id);
  const trial = rec?.agencyTrial;
  if (!rec || !trial || rec.scoutId !== state.scout.id || rec.status !== "pending") return state;
  const row = reportRecommendation(state, rec.id, rec.playerId, rec.targetClubId, dateOf(rec.season, rec.week), state.reports?.[trial.reportId]);
  return remember(state, row, trial.callId, beforeDisclosure);
}

export function rememberAcademyRecommendation(state: GameState, beforeDisclosure?: GameState): GameState {
  const mandate = state.finances?.goalkeeperMandate;
  if (!mandate || mandate.status !== "answered" || mandate.advice?.verdict !== "recommend") return state;
  const alternative = mandate.advice.alternative;
  const playerId = alternative?.prospect.playerId ?? mandate.keeper.playerId;
  const row = reportRecommendation(state, mandate.id, playerId, mandate.clubId, dateOf(mandate.season, mandate.advice.week),
    alternative ? state.reports?.[alternative.reportId] : undefined);
  row.lastTrialWeek = mandate.closingWeek;
  if (!alternative) {
    const visit = mandate.visits.find(v => v.playerId === playerId && v.status === "attended" && v.evidenceId
      && mandate.advice!.sourceIds.includes(v.sourceId) && v.finding && v.week <= row.sent.week);
    if (visit?.evidenceId && (visit.coverName || visit.cover === "owner")) {
      row.witness = { date: dateOf(visit.season, visit.week), name: visit.coverName || "You", sourceId: visit.evidenceId, detail: visit.finding };
    }
  }
  return remember(state, row, mandate.id, beforeDisclosure);
}

/** Only carry a dated academy comparison into the pitch for that exact report and club in the reserved window. */
export function academyPitchRecommendation(state: GameState, pitchId: string, playerId: string): PlacementRecommendation | undefined {
  const pitch = state.placementReports?.[pitchId];
  if (!pitch || pitch.scoutId !== state.scout.id) return;
  const identity = state.unsignedYouth?.[pitch.unsignedYouthId]?.player.id
    ?? (pitch.reportId && state.reports?.[pitch.reportId]?.playerId)
    ?? pitch.offer?.agencyTerms?.quotes[0]?.playerId;
  if (identity !== playerId) return;
  const candidates = Object.values(state.placementFollowThrough?.recommendations ?? {}).filter(row =>
    row.lastTrialWeek !== undefined && row.playerId === playerId && row.clubId === pitch.targetClubId && row.sent.season === pitch.season
    && row.sent.week <= pitch.week && pitch.week <= row.lastTrialWeek
    && (row.reportId ? row.reportId === pitch.reportId : state.finances?.goalkeeperMandate?.id === row.id
      && state.finances.goalkeeperMandate.visits.some(v => v.purpose === "trial" && v.playerId === playerId && v.status === "attended" && !!v.evidenceId)));
  if (candidates.length === 1) return candidates[0];
  if (!pitch.reportId) return;
  return reportRecommendation(state, pitch.id, playerId, pitch.targetClubId, dateOf(pitch.season, pitch.week), state.reports?.[pitch.reportId]);
}
