import type { EyeTestMark, GameDate, GameState, Position, TacticalIdentity } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import type { EyeTestClip } from "../observation/eyeTestPossessions";
import { markedDetail, matchQuestionDetail } from "../observation/followUpQuestions";
import { documentedRoleAction } from "../observation/trialRoleEvidence";
import { trialRoleQuestion } from "../observation/trialRoleQuestions";
import { FOLLOW_UP_QUESTIONS, type FollowUpQuestionId } from "../observation/watchQuestionDefinitions";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { backingRestrictedSources } from "./backingEvidenceRights";
import { getFixtureSeason } from "../world/fixtures";

const identities: Record<TacticalIdentity,string> = {
  possessionBased: "build through possession", highPress: "press high up the pitch", counterAttacking: "attack on the break",
  directPlay: "play directly", wingPlay: "attack through the wings", balanced: "use a balanced shape",
};

export function backingRoleQuestion(state: GameState, clubId: string, position: Position) {
  const club = state.clubs[clubId];
  const style = club?.tacticalStyle?.tacticalIdentity;
  const forward = ["LW","RW","CAM","ST"].includes(position);
  const counterFullback = style === "counterAttacking" && (position === "LB" || position === "RB");
  let question: FollowUpQuestionId = trialRoleQuestion(position);
  if ((style === "highPress" && position !== "GK") || counterFullback) question = "defensiveIntervention";
  else if ((style === "wingPlay" || style === "counterAttacking") && forward && position !== "ST") question = "chanceCreation";
  else if (style === "possessionBased" && position !== "GK") question = "receivingPressure";
  else if (style === "directPlay" && forward) question = "firstTouch";
  else if (position === "GK" && style === "counterAttacking") question = "keeperHandling";
  const context = counterFullback ? club.name + " attack on the break. Watch for their " + position + " to win the ball back so a counter can start."
    : style ? (club.name + " " + identities[style] + ". The role under consideration is " + position + ".")
    : (club?.name ?? "The receiving club") + " are considering the player at " + position + ".";
  return { question, context, label: FOLLOW_UP_QUESTIONS[question] };
}

export interface BackingWatchEvidence extends GameDate {
  evidenceId: string;
  sourceId: string;
  observer: string;
  detail: string;
  kind: "mark" | "ownerWatch" | "staffWatch";
  atSeconds?: number;
}

function ownerName(state: GameState) {
  return [state.scout.firstName, state.scout.lastName].filter(Boolean).join(" ") || "You";
}

export function backingWatchMark(state: GameState, playerId: string, clubId: string, question: FollowUpQuestionId) {
  if (!state.clubs[clubId] || getCommissionDisclosureRisk(state,playerId,clubId)) return;
  const restricted = backingRestrictedSources(state,playerId,clubId);
  const today = gameDateOrdinal({ season:state.currentSeason, week:state.currentWeek });
  const options: { evidence: BackingWatchEvidence; mark: EyeTestMark; clip: EyeTestClip }[] = [];
  function read(date: GameDate, sourceId: string, marks: EyeTestMark[], clips?: EyeTestClip[]) {
    if (gameDateOrdinal(date) > today || restricted.has(sourceId)) return;
    for (const mark of marks) {
      if (mark.playerId !== playerId || restricted.has(mark.id) || restricted.has(mark.clipId)) continue;
      const clip = clips?.find(c => c.id === mark.clipId && c.v !== 1 && c.actors.some(a => a.id === playerId && !a.contextual));
      if (!clip || clip.v === 1 || gameDateOrdinal(clip.ground) > gameDateOrdinal(date)) continue;
      const read = markedDetail({eyeTestMarks:[mark],eyeTestClips:[clip]},playerId,question);
      if (!read?.evidenceId) continue;
      options.push({ mark, clip, evidence: { evidenceId:mark.id, sourceId, kind:"mark", season:clip.ground.season, week:clip.ground.week,
        atSeconds:mark.atSeconds ?? mark.frameIndex * 2, observer:ownerName(state), detail:read.detail } });
    }
  }
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    if (entry.observationIds?.some(id => restricted.has(id)) || restricted.has(entry.id)) continue;
    read(entry,entry.watchSourceId ?? entry.id,entry.eyeTestMarks ?? entry.evidenceCards?.flatMap(c => c.eyeTestMark ? [c.eyeTestMark] : []) ?? [],entry.eyeTestClips);
  }
  for (const report of Object.values(state.reports ?? {})) {
    if (report.playerId !== playerId || report.scoutId !== state.scout.id || restricted.has(report.id)
      || report.evidenceObservationIds?.some(id => restricted.has(id)) || report.evidenceWatchSourceIds?.some(id => restricted.has(id))) continue;
    read({ season:report.submittedSeason,week:report.submittedWeek },report.id,report.evidenceAssessment?.witnessedMarks ?? [],report.evidenceAssessment?.filedFilm);
  }
  return options.sort((a,b) => gameDateOrdinal(b.evidence) - gameDateOrdinal(a.evidence))[0];
}

/** Reuse a witnessed action only where the scout can trace it to their own match and share it. */
function filedMatchEvidence(state: GameState, playerId: string, clubId: string, question: FollowUpQuestionId): BackingWatchEvidence | undefined {
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const restricted = backingRestrictedSources(state, playerId, clubId);
  let latest: BackingWatchEvidence | undefined;
  for (const watch of Object.values(state.observations ?? {})) {
    if (watch.playerId !== playerId || watch.scoutId !== state.scout.id || watch.context !== "liveMatch" || !watch.matchId
      || watch.sourceSessionId || watch.eyeTestMarkIds?.length || gameDateOrdinal(watch) > today) continue;
    const sourceId = watch.watchSourceId ?? watch.matchId;
    if ([watch.id, sourceId, watch.matchId, watch.activityInstanceId].some(id => id && restricted.has(id))) continue;
    const fixture = state.fixtures?.[watch.matchId];
    if (!fixture?.played || fixture.week !== watch.week || (getFixtureSeason(fixture) ?? state.currentSeason) !== watch.season) continue;
    const rating = state.matchRatings?.[fixture.id]?.[playerId];
    const detail = documentedRoleAction(watch, question)
      || (rating?.source === "attended" && rating.fixtureId === fixture.id && rating.playerId === playerId
        && (rating.minutesPlayed ?? 0) > 0 && matchQuestionDetail(question, rating.witnessedStats ?? rating.stats));
    if (detail && (!latest || gameDateOrdinal(watch) > gameDateOrdinal(latest))) {
      latest = { kind: "ownerWatch", evidenceId: watch.id, sourceId, detail, observer: ownerName(state), week: watch.week, season: watch.season };
    }
  }
  return latest;
}

export function backingWatchEvidence(state: GameState, playerId: string, clubId: string, question: FollowUpQuestionId, opened?: GameDate): BackingWatchEvidence | undefined {
  if (!state.clubs[clubId] || getCommissionDisclosureRisk(state,playerId,clubId)) return;
  const mark = backingWatchMark(state,playerId,clubId,question);
  if (mark) return mark.evidence;
  const pending = state.followUpQuestions?.[playerId];
  const reading = pending?.question === question && pending.latest;
  const archived = () => filedMatchEvidence(state,playerId,clubId,question);
  if (!reading || (opened && gameDateOrdinal(reading) < gameDateOrdinal(opened)) ||
    gameDateOrdinal(reading) > gameDateOrdinal({season:state.currentSeason,week:state.currentWeek})) return archived();
  // A recent inconclusive return is itself evidence. Keep the question open.
  if (!reading.evidenceId) return;
  const restricted = backingRestrictedSources(state,playerId,clubId);
  if (restricted.has(reading.evidenceId) || restricted.has(reading.sourceId)) return archived();
  const facts = { season:reading.season, week:reading.week, sourceId:reading.sourceId, evidenceId:reading.evidenceId, detail:reading.detail };
  const field = state.observations[reading.evidenceId];
  if (field?.playerId === playerId && field.scoutId === state.scout.id && gameDateOrdinal(field) === gameDateOrdinal(reading)
    && [field.watchSourceId,field.matchId,field.activityInstanceId].includes(reading.sourceId))
    return { ...facts, observer:ownerName(state), kind:"ownerWatch" };
  const staff = state.finances?.staffWorkProducts?.find(w => w.id === reading.evidenceId && w.playerId === playerId &&
    w.fixtureVisit?.id === reading.sourceId && w.createdSeason === reading.season && w.createdWeek === reading.week &&
    (!w.clientClubId || w.clientClubId === clubId) && !["rejected","passedPrivate","keptPrivate"].includes(w.status));
  if (staff) return { ...facts, observer:staff.employeeName, kind:"staffWatch" };
  return archived();
}
