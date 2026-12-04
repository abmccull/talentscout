import type { GameState } from "../core/types";
import type { AgencyPlacementAgreement, AgencyPlacementQuote } from "../core/types/agencyPlacement";
import { gameDateOrdinal } from "../core/gameDate";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import { academyPitchRecommendation, reportRecommendation } from "./placementRecommendationMemory";

/** Freeze the actual source of the winning pitch while its report and film are still available. */
export function placementScoutingRecord(state: GameState, quote: AgencyPlacementQuote): AgencyPlacementAgreement["scoutingRecord"] {
  const pitch = state.placementReports?.[quote.sourceId];
  const senior = state.seniorIntroductions?.[quote.sourceId];
  const matchingPitch = pitch && pitch.scoutId === state.scout.id && pitch.targetClubId === quote.clubId
    && pitch.offer?.status === "signed" && pitch.offer.agencyTerms?.quotes.some(terms =>
      terms.id === quote.id && terms.playerId === quote.playerId);
  const matchingSenior = senior && senior.playerId === quote.playerId && senior.clubId === quote.clubId
    && senior.scoutId === state.scout.id && senior.quoted.id === quote.id;
  if (!matchingPitch && !matchingSenior) return;
  const familyDecision = matchingPitch ? pitch.offer?.reason : undefined;
  const reportId = matchingPitch ? pitch.reportId : senior?.source.kind === "report" ? senior.source.id : undefined;
  const report = reportId ? state.reports?.[reportId] : undefined;
  const cutoff = gameDateOrdinal(quote.quoted);
  const validReport = report && report.playerId === quote.playerId && report.scoutId === state.scout.id
    && gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) <= cutoff;
  const remembered = matchingPitch ? academyPitchRecommendation(state, pitch.id, quote.playerId)
    : state.placementFollowThrough?.recommendations?.[quote.sourceId];
  const memory = remembered?.playerId === quote.playerId && remembered.clubId === quote.clubId ? remembered
    : validReport && report.id === reportId && reportRecommendation(state, quote.sourceId, quote.playerId, quote.clubId, quote.quoted, report);
  const recommendation = memory && (memory.judgment || memory.witness) ? memory : undefined;
  const ids = validReport ? report.evidenceObservationIds ?? []
    : matchingSenior && senior.source.kind === "observation" ? [senior.source.id] : [];
  const watch = ids.map(id => state.observations?.[id]).filter(obs => obs && obs.playerId === quote.playerId
    && obs.scoutId === state.scout.id && isFirsthandVisit(obs)
    && gameDateOrdinal(obs) <= (validReport ? gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) : cutoff))
    .sort((a, b) => gameDateOrdinal(a) - gameDateOrdinal(b) || a.id.localeCompare(b.id))[0];
  if (!watch) return familyDecision || recommendation ? { familyDecision, recommendation } : undefined;
  const entry = Object.values(state.reflectionJournal ?? {}).find(row => row.season === watch.season && row.week === watch.week
    && (row.observationIds?.includes(watch.id) || (watch.sourceSessionId && row.sessionId === watch.sourceSessionId)));
  const mark = entry?.eyeTestMarks?.find(item => !item.contextual && item.playerId === watch.playerId && watch.eyeTestMarkIds?.includes(item.id));
  const clip = mark && entry?.eyeTestClips?.find(item => item.id === mark.clipId);
  return { familyDecision, recommendation, watch: { season: watch.season, week: watch.week, observationId: watch.id,
    ...(mark && { markedAction: mark.description }), ...(clip && clip.v !== 1 && { groundName: clip.ground.groundName }) } };
}
