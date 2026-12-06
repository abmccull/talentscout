import { isSourcedAlumniEvent } from "@/engine/youth/alumniEvidence";
import type { GameState, PlayerMovementEvent, Position, ScoutSkill } from "../core/types";
import type { AcademyRecommendationReview } from "../youth/recommendationReviews";
import { eyeTestFrameAt, isPlayableEyeTestClip, playEyeTestClip, type EyeTestClip, type EyeTestPossession } from "../observation/eyeTestPossessions";
import { playedForPlacementClub, attributablePlacementSeason } from "./forecastAffiliation";
import { isFirsthandVisit } from "./firsthandVisit";
import { savedFilmList } from "../observation/frameComparison";
import { SUSTAINED_SENIOR_MINUTES } from "./placementLearning";

const units: Record<Position, string> = {
  GK: "goalkeepers", CB: "defenders", LB: "defenders", RB: "defenders",
  CDM: "midfielders", CM: "midfielders", CAM: "midfielders", LW: "attackers", RW: "attackers", ST: "attackers",
};

export interface ReviewedCall {
  reportId: string;
  playerId: string;
  group: string;
  club: string;
  week: number;
  season: number;
  reviewedWeek: number;
  reviewedSeason: number;
  verdict: "supported" | "challenged" | "open";
  explanation: string;
  pathway?: string;
}

export function getReviewedCalls(state: GameState): ReviewedCall[] {
  const result: ReviewedCall[] = [];
  const reviews = new Map<string, AcademyRecommendationReview>();
  for (const entry of Object.values(state.recommendationReviews ?? {})) {
    const review = entry as Partial<AcademyRecommendationReview>;
    if (review.status !== "complete" || review.origin === "decision" || !review.placementMovementId
      || !review.placementReportId || review.completedSeason == null || review.completedWeek == null) continue;
    const prior = reviews.get(review.placementReportId);
    if (!prior || prior.checkpoint !== "twoSeasons") reviews.set(review.placementReportId, entry as AcademyRecommendationReview);
  }
  if (!reviews.size) return result;
  const watched = new Set((state.alumniRecords ?? []).map(record => record.playerId));
  const movesByPlayer = new Map<string, PlayerMovementEvent[]>();
  for (const move of state.playerMovementHistory ?? []) {
    if (!watched.has(move.playerId)) continue;
    const moves = movesByPlayer.get(move.playerId) ?? [];
    moves.push(move);
    movesByPlayer.set(move.playerId, moves);
  }
  for (const record of state.alumniRecords ?? []) {
    const review = record.placementReportId && reviews.get(record.placementReportId);
    const report = record.originatingReportId && state.reports[record.originatingReportId];
    const pitch = record.placementReportId && state.placementReports[record.placementReportId];
    if (!report || !review || !pitch || !report.seniorMinutesForecast || report.scoutId !== state.scout.id
      || pitch.scoutId !== state.scout.id || pitch.clubResponse !== "accepted" || pitch.reportId !== report.id
      || !report.caseId || report.caseId !== record.caseId || review.caseId !== record.caseId
      || review.reportId !== report.id || review.playerId !== record.playerId || report.playerId !== record.playerId
      || pitch.targetClubId !== record.placedClubId || review.clubId !== record.placedClubId
      || (report.intendedClubId && report.intendedClubId !== record.placedClubId)
      || report.submittedSeason > record.placedSeason || (report.submittedSeason === record.placedSeason && report.submittedWeek > record.placedWeek)) continue;
    const isMinutes = report.seniorMinutesForecast === "sustainedMinutes";
    const lastSeason = record.placedSeason + (review.checkpoint === "twoSeasons" ? 1 : 0);
    const movements = movesByPlayer.get(record.playerId) ?? [];
    const seasons = record.seasonStats.filter(s => s.season >= record.placedSeason && s.season <= lastSeason
      && s.clubId === record.placedClubId && s.source === "canonicalCompetition" && s.postPlacementMinutes != null && attributablePlacementSeason(record, s.season, movements));
    const maxMinutes = Math.max(0, ...seasons.map(s => s.postPlacementMinutes!));
    const debut = record.milestones.some(m => m.type === "firstTeamDebut" && isSourcedAlumniEvent(m) &&
      (m.season > record.placedSeason || (m.season === record.placedSeason && m.week > record.placedWeek)) &&
      playedForPlacementClub(record, m, movements) &&
      (m.season < record.placedSeason + 2 || (m.season === record.placedSeason + 2 && m.week <= record.placedWeek)) &&
      (m.season < review.completedSeason! || (m.season === review.completedSeason && m.week <= review.completedWeek!)));
    let verdict: ReviewedCall["verdict"] = "open";
    let explanation = "The playing opportunity is still unclear.";
    const evidence = review.outcomeEvidence;
    if (isMinutes ? maxMinutes >= SUSTAINED_SENIOR_MINUTES : debut) {
      verdict = "supported";
      explanation = isMinutes ? `The most recorded in one season was ${maxMinutes} senior minutes.` : "A competitive senior debut was recorded.";
    } else if (evidence && evidence.weeksMissed > 0) {
      explanation = `Injury cost ${evidence.weeksMissed} weeks during the review window.`;
    } else if (isMinutes && review.checkpoint === "twoSeasons" && review.evidenceLevel === "full"
      && evidence?.clubIdAtReview === record.placedClubId && evidence.weeksMissed === 0 && evidence.appearances >= 6
      && !["loan", "released", "transferred", "freeAgent", "footballExit"].includes(evidence.pathwayStatus)
      && new Set(seasons.filter(s => s.clubId === record.placedClubId).map(s => s.season)).size === 2 && maxMinutes > 0) {
      verdict = "challenged";
      explanation = `The player got senior minutes in the review window. The busiest season reached ${maxMinutes} of the 450 forecast.`;
    }
    const position = pitch.offer?.terms.position;
    const group = `${isMinutes ? "Regular senior minutes" : "Senior debut"} · ${position ? units[position] : "position unrecorded"}`;
    result.push({
      reportId: report.id, playerId: record.playerId, group,
      club: state.clubs[record.placedClubId]?.name ?? "Former club",
      week: report.submittedWeek, season: report.submittedSeason,
      reviewedWeek: review.completedWeek!, reviewedSeason: review.completedSeason!,
      verdict, explanation, pathway: review.playerFacingDimensions?.find(d => d.key === "offeredPathway")?.summary,
    });
  }
  return result.sort((a,b) => b.reviewedSeason - a.reviewedSeason || b.reviewedWeek - a.reviewedWeek || a.reportId.localeCompare(b.reportId));
}

export function getCoachingPatterns(calls: readonly ReviewedCall[]) {
  const groups = new Map<string, ReviewedCall[]>();
  for (const call of calls) {
    if (call.verdict === "open" || call.group.endsWith("position unrecorded")) continue;
    const peers = groups.get(call.group) ?? [];
    if (!peers.some(other => other.playerId === call.playerId)) peers.push(call);
    groups.set(call.group, peers);
  }
  return [...groups].flatMap(([group, peers]) => {
    if (peers.length < 3) return [];
    const supported = peers.filter(call => call.verdict === "supported").length;
    return [{ group, peers, supported, assessment: supported / peers.length >= 2/3 ? "Developing strength"
      : (peers.length - supported) / peers.length >= 2/3 ? "Practice opportunity" : "Mixed record" }];
  });
}

/** The tape deck only presents a captured passage that the scout actually marked. */
export type ReceptionFilter = "all" | "marked" | "space";

function findReception(film: EyeTestPossession, actorId: string, filter: ReceptionFilter, through: number) {
  const { clip, frames } = film;
  const accepts = (pressured: boolean) => filter === "all" || (filter === "marked") === pressured;
  if (clip.v !== 1) {
    for (const journey of clip.ballTravel) {
      if (journey.toId !== actorId || journey.fromId === actorId || Math.ceil(journey.end * 20) / 20 > through) continue;
      // The first available witness instant on/after contact, including a one-touch layoff between two stops.
      const received = eyeTestFrameAt(film, Math.ceil(journey.end * 20) / 20);
      if (accepts(received.facts[actorId].classifications.includes("pressureResponse"))) {
        return { before: eyeTestFrameAt(film, received.seconds - 0.5), received };
      }
    }
    return;
  }
  const index = frames.findIndex((frame, i) => i > 0 && frame.seconds <= through && frame.ownerId === actorId && frames[i - 1].ownerId !== actorId
    && accepts(frame.facts[actorId].classifications.includes("pressureResponse")));
  if (index > 0) return { before: frames[index - 1], received: frames[index] };
}

export function getPreReceptionSheet(state: GameState, filter: ReceptionFilter = "all") {
  if (state.scout.skills.tacticalUnderstanding < 15) return [];
  const entries = Object.values(state.reflectionJournal ?? {});
  const archived = Object.values(state.reports ?? {}).filter(report => report.scoutId === state.scout.id)
    .flatMap(report => savedFilmList(report.evidenceAssessment?.filedFilm).flatMap(clip => {
      if (!clip || clip.v === 1 || !isPlayableEyeTestClip(clip)) return [];
      const marks = report.evidenceAssessment?.witnessedMarks?.filter(mark => !mark.contextual && mark.clipId === clip.id && mark.playerId === report.playerId) ?? [];
      return marks.length ? [{ id: report.id, season: clip.ground.season, week: clip.ground.week, eyeTestMarks: marks, eyeTestClips: [clip] }] : [];
    }));
  const tapes = [...entries, ...archived].sort((a,b) => b.season - a.season || b.week - a.week || a.id.localeCompare(b.id));
  const rows: { playerId: string; name: string; frame: string; received: string; date: string; clip: EyeTestClip; atSeconds: number }[] = [];
  for (const entry of tapes) {
    for (const clip of savedFilmList(entry.eyeTestClips)) {
      const marked = (entry.eyeTestMarks ?? []).filter(m => !m.contextual && m.clipId === clip?.id && !rows.some(row => row.playerId === m.playerId));
      if (!marked.length || !isPlayableEyeTestClip(clip)) continue;
      const film = playEyeTestClip(clip);
      for (const actor of clip.actors) {
        if (actor.contextual || !marked.some(mark => mark.playerId === actor.id) || rows.some(row => row.playerId === actor.id)) continue;
        const instants = marked.filter(mark => mark.playerId === actor.id).map(mark => mark.atSeconds ?? mark.frameIndex * 2)
          .filter(seconds => Number.isFinite(seconds) && seconds >= 0 && seconds <= 8);
        if (!instants.length) continue;
        const pair = findReception(film, actor.id, filter, Math.max(...instants));
        if (!pair) continue;
        const { before, received } = pair;
        rows.push({ playerId: actor.id, name: actor.name, frame: before.facts[actor.id].description, clip, atSeconds: received.seconds,
          received: received.facts[actor.id].description, date: `Season ${entry.season}, week ${entry.week} · ${before.seconds}s to ${received.seconds}s` });
        if (rows.length === 3) return rows;
      }
    }
  }
  return rows;
}

export function getCheckedSources(state: GameState) {
  const jobs = state.finances?.clientFieldwork ?? [];
  if (state.scout.skills.psychologicalRead < 12 || !jobs.length) return [];
  const marked = new Map(Object.values(state.reflectionJournal ?? {}).flatMap(entry =>
    (entry.eyeTestMarks ?? []).filter(mark => !mark.contextual).map(mark => [mark.id, mark] as const)));
  return jobs.flatMap(job => {
    const observation = job.verifiedObservationId && state.observations[job.verifiedObservationId];
    if (!job.staffNote || !observation || !isFirsthandVisit(observation) || observation.playerId !== job.playerId || observation.scoutId !== state.scout.id) return [];
    const savedFrames = (observation.eyeTestMarkIds ?? []).flatMap(id => {
      const mark = marked.get(id);
      return mark && mark.playerId === job.playerId ? [mark.description] : [];
    });
    const firsthand = [...savedFrames, ...(observation.notes ?? [])];
    const readings = (observation.attributeReadings ?? []).slice(0, 3).map(r => `${r.attribute} about ${Math.round(r.perceivedValue)}/20`);
    return [{ id: job.id, author: job.staffNote.employeeName, name: job.playerId, reported: job.staffNote.readings.join(" "),
      checked: [...firsthand, ...readings].slice(0, 3).join(" ") || "A return observation was filed without a specific reading.",
      date: `Season ${observation.season}, week ${observation.week}` }];
  });
}

export function recommendedPracticeSkill(state: GameState, calls: readonly ReviewedCall[]): ScoutSkill {
  if (getCoachingPatterns(calls).some(p => p.assessment === "Practice opportunity") && state.scout.skills.potentialAssessment < 20) return "potentialAssessment";
  return state.scout.development?.focus ?? "playerJudgment";
}
