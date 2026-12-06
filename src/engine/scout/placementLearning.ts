import { isSourcedAlumniEvent } from "@/engine/youth/alumniEvidence";
import type {
  AlumniRecord, GameState, PlacementReport, PlayerMovementEvent, Scout, ScoutReport, ScoutSkill, ScoutingEvidenceCard,
} from "../core/types";
import type { AcademyRecommendationReview } from "../youth/recommendationReviews";
import { playedForPlacementClub, attributablePlacementSeason } from "./forecastAffiliation";
import { awardDevelopmentLesson } from "./development";

/** The report names the threshold in the writer before a club can answer. */
export const SUSTAINED_SENIOR_MINUTES = 450;

/** Freeze only citations the author actually used; old reflection entries can then be archived. */
export function forecastWatchSources(
  report: Pick<ScoutReport, "playerId" | "seniorMinutesForecast" | "evidenceAssessment">,
  cards: readonly ScoutingEvidenceCard[],
): string[] {
  if (!report.seniorMinutesForecast) return [];
  const claims = report.evidenceAssessment?.claims.filter((claim) => claim.support === "supported") ?? [];
  const watchSources = new Set<string>();
  for (const card of cards) {
    const mark = card.eyeTestMark;
    if (card.playerId === report.playerId && card.sourceType === "liveObservation"
      && mark?.playerId === report.playerId && mark.interpretation !== "noConclusion"
      && mark.supported.includes(mark.interpretation) && card.sessionId
      && claims.some((claim) => claim.classification === mark.interpretation && claim.evidenceIds.includes(card.id))) {
      watchSources.add(card.watchSourceId ?? `session:${card.sessionId}`);
    }
  }
  return [...watchSources].sort().slice(0, 2);
}

type PlacementSources = Pick<GameState, "reports" | "placementReports">;
type LearningCheckpoint = "debut" | "oneSeason" | "twoSeasons";

export function signingReport(scout: Scout, sources: PlacementSources, record: AlumniRecord): ScoutReport | undefined {
  if (!record.placementReportId || !record.originatingReportId || !record.caseId) return;
  const pitch = sources.placementReports[record.placementReportId];
  const report = sources.reports[record.originatingReportId];
  if (report?.scoutId !== scout.id || pitch?.scoutId !== scout.id || report.playerId !== record.playerId
    || record.placedClubId !== pitch.targetClubId || pitch.clubResponse !== "accepted"
    || pitch.reportId !== report.id || pitch.caseId !== record.caseId || report.caseId !== record.caseId
    || pitch.season > record.placedSeason || (pitch.season === record.placedSeason && pitch.week > record.placedWeek)
    || report.submittedSeason > pitch.season || (report.submittedSeason === pitch.season && report.submittedWeek > pitch.week)
    || report.submittedSeason > record.placedSeason || (report.submittedSeason === record.placedSeason
      && report.submittedWeek > record.placedWeek)) return;
  return report;
}

function supportsForecast(report: ScoutReport, record: AlumniRecord): boolean {
  return Boolean(report.seniorMinutesForecast && (!report.intendedClubId || report.intendedClubId === record.placedClubId)
    && new Set(report.forecastWatchSourceIds ?? []).size >= 2 && !record.learningCredits?.forecast);
}

function awardCheckpoint(
  scout: Scout, record: AlumniRecord, report: ScoutReport, checkpoint: LearningCheckpoint,
  season: number, week: number, description: string, judgmentXp: number, matchedForecast: boolean,
  revisedReportId?: string,
): { scout: Scout; record: AlumniRecord } {
  const skillXp: Partial<Record<ScoutSkill, number>> = { playerJudgment: judgmentXp };
  if (matchedForecast) skillXp.potentialAssessment = 3;
  const creditedScout = awardDevelopmentLesson(scout, {
    id: `placement-learning:${record.id}:${checkpoint}`, playerId: record.playerId,
    reportId: report.id, source: "outcome", week, season, description, skillXp,
  });
  return {
    scout: creditedScout,
    record: { ...record, learningCredits: {
      ...record.learningCredits, [checkpoint]: true,
      ...(matchedForecast ? { forecast: true } : {}),
      ...(revisedReportId ? { lastReviewedRevisionId: revisedReportId } : {}),
    } },
  };
}

/** Called only when the match ledger discovers a new, dated first senior appearance. */
export function settleAlumniDebuts(
  scout: Scout, state: Pick<GameState, "reports" | "placementReports" | "alumniRecords" | "currentWeek" | "currentSeason"> & Partial<Pick<GameState, "playerMovementHistory">>,
  next: AlumniRecord[],
): { scout: Scout; records: AlumniRecord[] } {
  const prior = new Map(state.alumniRecords.map((record) => [record.id, record]));
  let updatedScout = scout;
  let records = next;
  for (const [index, record] of next.entries()) {
    const old = prior.get(record.id);
    const debut = record.milestones.find((event) => event.type === "firstTeamDebut" && isSourcedAlumniEvent(event));
    if (!debut || record.learningCredits?.debut || !old || old.learningCredits?.debut
      || old.milestones.some((event) => event.type === "firstTeamDebut" && isSourcedAlumniEvent(event))
      || debut.season !== state.currentSeason || debut.week !== state.currentWeek) continue;
    const report = signingReport(updatedScout, state, record);
    if (!report) continue;
    const withinForecast = debut.season < record.placedSeason + 2
      || (debut.season === record.placedSeason + 2 && debut.week <= record.placedWeek);
    const forecast = supportsForecast(report, record) && report.seniorMinutesForecast === "debut" && withinForecast
      && playedForPlacementClub(record, debut, state.playerMovementHistory ?? []);
    const credited = awardCheckpoint(updatedScout, record, report, "debut", debut.season, debut.week,
      forecast ? "Your two-watch forecast of a senior appearance was borne out by a competitive debut."
        : "A player you recommended and placed made a verified senior debut.", 2, forecast);
    updatedScout = credited.scout;
    if (records === next) records = [...next];
    records[index] = credited.record;
  }
  return { scout: updatedScout, records };
}

/** A completed live checkpoint is the authority. It can spend at most one credit per placement/stage. */
export function settlePlacementReviewLearning(
  scout: Scout, record: AlumniRecord, report: ScoutReport, pitch: PlacementReport,
  review: AcademyRecommendationReview, revisions: readonly ScoutReport[], movements: readonly PlayerMovementEvent[] = [],
): { scout: Scout; record: AlumniRecord } {
  const unchanged = { scout, record };
  if (record.learningCredits?.[review.checkpoint] || review.status !== "complete" || review.origin === "decision"
    || review.playerId !== record.playerId || review.reportId !== report.id || review.caseId !== record.caseId
    || review.placementReportId !== record.placementReportId || review.clubId !== record.placedClubId
    || !review.placementMovementId
    || !signingReport(scout, { reports: { [report.id]: report }, placementReports: { [pitch.id]: pitch } }, record)) return unchanged;

  const observedSeason = record.placedSeason + (review.checkpoint === "oneSeason" ? 0 : 1);
  const stats = record.seasonStats.find((row) => row.season === observedSeason && row.source === "canonicalCompetition");
  const minutes = stats?.postPlacementMinutes ?? 0;
  // Use the newest complete season only. The same spell cannot pay again a year later.
  const sustained = minutes >= SUSTAINED_SENIOR_MINUTES;
  const revision = qualifyingRevision(report, revisions, review, record);
  if (!sustained && !revision) return unchanged;
  const forecast = sustained && report.seniorMinutesForecast === "sustainedMinutes" && supportsForecast(report, record)
    && stats?.clubId === record.placedClubId && attributablePlacementSeason(record, observedSeason, movements);
  const notes: string[] = [];
  if (sustained) notes.push(`Your placement recorded ${minutes} senior minutes in season ${observedSeason}.`);
  if (forecast) notes.push("Your pre-signing forecast of a 450-minute season was backed by two separate watches.");
  if (revision) notes.push("You revised your recommendation after gathering fresh evidence.");
  return awardCheckpoint(scout, record, report, review.checkpoint, review.completedSeason ?? review.dueSeason,
    review.completedWeek ?? review.dueWeek, notes.join(" "), (sustained ? 3 : 0) + (revision ? 2 : 0), forecast, revision?.id);
}

function qualifyingRevision(
  original: ScoutReport, revisions: readonly ScoutReport[], review: AcademyRecommendationReview, record: AlumniRecord,
): ScoutReport | undefined {
  // A legacy season total may include appearances from before the scout placed the player.
  const playedSincePlacement = record.milestones.some((milestone) => milestone.type === "firstTeamDebut" && isSourcedAlumniEvent(milestone)
    && (milestone.season > record.placedSeason || (milestone.season === record.placedSeason && milestone.week > record.placedWeek))
    && (milestone.season < review.dueSeason || (milestone.season === review.dueSeason && milestone.week <= review.dueWeek)))
    || record.seasonStats.some((stats) => stats.source === "canonicalCompetition" && (stats.postPlacementMinutes ?? 0) > 0
      && stats.season >= record.placedSeason && stats.season < review.dueSeason);
  if (!review.opinionRevised || !playedSincePlacement || !review.playerFacingDimensions?.some(
    (dimension) => dimension.key === "revisionQuality" && dimension.status === "positive",
  )) return;
  const byId = new Map(revisions.map((revision) => [revision.id, revision]));
  if (record.learningCredits?.lastReviewedRevisionId && !byId.has(record.learningCredits.lastReviewedRevisionId)) return;
  const latest = revisions.filter((revision) => {
    const previous = revision.supersedesReportId && byId.get(revision.supersedesReportId);
    return previous && previous.scoutId === original.scoutId && previous.playerId === original.playerId && previous.caseId === original.caseId
      && revision.scoutId === original.scoutId && revision.playerId === original.playerId && revision.caseId === original.caseId
      && (revision.conviction !== previous.conviction || revision.recommendedAction !== previous.recommendedAction)
      && (revision.submittedSeason < review.dueSeason || (revision.submittedSeason === review.dueSeason && revision.submittedWeek <= review.dueWeek))
      && revision.evidenceObservationIds?.some((id) => !previous.evidenceObservationIds?.includes(id));
  }).sort((a, b) => b.submittedSeason - a.submittedSeason || b.submittedWeek - a.submittedWeek
    || (b.revision ?? 0) - (a.revision ?? 0) || b.id.localeCompare(a.id))[0];
  return latest?.id === record.learningCredits?.lastReviewedRevisionId ? undefined : latest;
}
