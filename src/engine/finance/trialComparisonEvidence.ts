import { trialCaseReturns, trialReturnCitationId } from "./trialCasePreference";
import type { EyeTestMark, GameState, Observation, Position, ScoutReport } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import type { EyeTestClip } from "../observation/eyeTestPossessions";
import { isPlayableEyeTestClip } from "../observation/checkTouchlineRecording";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import { trialRoleQuestion, vacancyBrief } from "../observation/trialRoleQuestions";
import { documentedRoleAction, recordedRoleAction, witnessedTrialPassage } from "../observation/trialRoleEvidence";
import { describeRolePassage } from "../match/rolePassages";
import type { TrialComparisonSource } from "./trialComparisonRecords";

export interface TrialComparisonEvidence extends TrialComparisonSource {
  kind: "watch" | "mark" | "matchFilm" | "colleague" | "return";
  roleReading: boolean;
  mark?: EyeTestMark;
  clip?: EyeTestClip;
}

function observationDetail(watch: Observation, position: Position) {
  const skill = vacancyBrief[position].skill;
  const passage = witnessedTrialPassage(watch, position);
  if (passage) return { detail: passage.minute + "′ · The player " + describeRolePassage(passage) + ".", roleReading: true };
  const witnessed = documentedRoleAction(watch, trialRoleQuestion(position));
  if (witnessed) return { detail: witnessed, roleReading: true };
  const action = watch.flaggedMoments?.find(m => m.attribute === skill);
  if (action) return { detail: action.description, roleReading: false };
  const reading = watch.attributeReadings?.find(r => r.attribute === skill && r.confidence > 0);
  const other = watch.flaggedMoments?.[0]?.description;
  if (!reading && other) return { detail: other, roleReading: false };
  const estimate = reading ?? watch.attributeReadings?.find(r => r.confidence > 0);
  if (!estimate) {
    const note = watch.notes?.find(line => line.trim() && !/attributes? assessed\.?$/i.test(line));
    return note ? { detail: note, roleReading: false } : undefined;
  }
  const label = estimate.attribute.replace(/([A-Z])/g, " $1").toLowerCase();
  const range = estimate.rangeLow !== undefined && estimate.rangeHigh !== undefined
    ? estimate.rangeLow + "–" + estimate.rangeHigh : String(estimate.perceivedValue);
  return { detail: "Your " + label + " estimate was " + range + " out of 20.", roleReading: false };
}

/** Only owner-visible, dated records can appear next to a candidate. Preserve their original source. */
export function trialComparisonEvidence(state: GameState, playerId: string, position: Position, citedReport?: ScoutReport): TrialComparisonEvidence[] {
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const question = trialRoleQuestion(position);
  const filed = citedReport && gameDateOrdinal({ season: citedReport.submittedSeason, week: citedReport.submittedWeek });
  if (citedReport && (citedReport.playerId !== playerId || citedReport.scoutId !== state.scout.id || filed! > today)) return [];
  const choices = new Map<string, TrialComparisonEvidence>();
  const owner = [state.scout.firstName, state.scout.lastName].filter(Boolean).join(" ") || "Your watch";
  for (const watch of Object.values(state.observations ?? {})) {
    if (citedReport && (!citedReport.evidenceObservationIds?.includes(watch.id) || gameDateOrdinal(watch) > filed!)) continue;
    if (watch.playerId !== playerId || watch.scoutId !== state.scout.id || gameDateOrdinal(watch) > today
      || (!isFirsthandVisit(watch) && !(watch.context === "liveMatch" && watch.matchId))) continue;
    const filing = { playerId, season: watch.season, week: watch.week, observer: owner };
    const detail = observationDetail(watch, position);
    if (detail) choices.set(watch.id, { ...filing, ...detail, sourceId: watch.id, kind: "watch" });
    const fixture = watch.matchId && state.fixtures?.[watch.matchId];
    if (!fixture || fixture.week !== watch.week || (fixture.season !== undefined && fixture.season !== watch.season)
      || !Array.isArray(fixture.attendedFilm)) continue;
    for (const clip of fixture.attendedFilm) {
      if (!isPlayableEyeTestClip(clip) || clip.officialFixture?.id !== fixture.id
        || !clip.actors.some(actor => !actor.contextual && actor.id === playerId)) continue;
      if (citedReport && !citedReport.evidenceAssessment?.filedFilm?.some(film => film.id === clip.id)) continue;
      const action = recordedRoleAction([clip], playerId, question);
      choices.set(clip.id, { ...filing, kind: "matchFilm", sourceId: clip.id, clip, roleReading: !!action,
        detail: clip.ground.groundName + " · " + clip.minute + "′. " + (action?.detail ?? "Recorded match passage.") });
    }
  }
  function readMarks(marks: readonly EyeTestMark[] | undefined, clips: readonly EyeTestClip[] | undefined, season: number, week: number, filed = false) {
    if (gameDateOrdinal({ season, week }) > today) return;
    for (const mark of marks ?? []) {
      if (mark.playerId !== playerId || mark.contextual) continue;
      const saved = clips?.find(clip => clip.id === mark.clipId);
      if (saved && !saved.actors?.some(actor => actor.id === playerId && !actor.contextual)) continue;
      const prior = choices.get(mark.id);
      if (prior?.clip) continue;
      const clip = saved && isPlayableEyeTestClip(saved) ? saved : undefined;
      const shotDate = clip && clip.v !== 1 ? clip.ground : undefined;
      if (shotDate && gameDateOrdinal(shotDate) > gameDateOrdinal({ season, week })) continue;
      if (prior) {
        if (clip) choices.set(mark.id, { ...prior, clip });
        continue;
      }
      const action = clip && recordedRoleAction([clip], playerId, question, mark.atSeconds ?? mark.frameIndex * 2);
      const supported = !!action && mark.interpretation !== "noConclusion" && mark.reaction !== "needs_more_data"
        && mark.supported.includes(mark.interpretation);
      choices.set(mark.id, { playerId, sourceId: mark.id, kind: "mark", mark, clip,
        season: filed && shotDate ? shotDate.season : season, week: filed && shotDate ? shotDate.week : week,
        detail: supported ? action.detail : mark.description, roleReading: supported, observer: owner });
    }
  }
  for (const entry of citedReport ? [] : Object.values(state.reflectionJournal ?? {})) {
    readMarks(entry.eyeTestMarks ?? entry.evidenceCards?.flatMap(card => card.eyeTestMark ? [card.eyeTestMark] : []),
      entry.eyeTestClips, entry.season, entry.week);
  }
  for (const report of citedReport ? [citedReport] : Object.values(state.reports ?? {})) {
    if (report.playerId !== playerId || report.scoutId !== state.scout.id) continue;
    const evidence = report.evidenceAssessment;
    readMarks(evidence?.witnessedMarks, evidence?.filedFilm, report.submittedSeason, report.submittedWeek, true);
  }
  for (const staff of state.finances?.staffWorkProducts ?? []) {
    if (staff.playerId !== playerId || !staff.fixtureVisit || staff.clientClubId || !["awaitingReview","keptPrivate","approved"].includes(staff.status)
      || (citedReport && citedReport.staffVacancySource?.workProductId !== staff.id)) continue;
    const date = { season: staff.createdSeason, week: staff.createdWeek };
    if (gameDateOrdinal(date) > (filed ?? today)) continue;
    const signal = staff.signals.find(s => s.category === "performance" && s.source === "liveCoverage" && s.evidenceDate?.week === date.week
      && s.evidenceDate.season === date.season && !s.id.endsWith(":unverified"));
    if (!signal) continue;
    const prefix = ["ordinary-visit", date.season, date.week, ""].join("/");
    const fixtureId = staff.fixtureVisit.id.startsWith(prefix) ? staff.fixtureVisit.id.slice(prefix.length) : undefined;
    const fixture = fixtureId && state.fixtures?.[fixtureId];
    const recorded = fixture && fixture.week === date.week && (fixture.season ?? date.season) === date.season
      && recordedRoleAction(fixture.attendedFilm?.filter(c => c.officialFixture?.id === fixture.id), playerId, question);
    choices.set(staff.id, { playerId, sourceId: staff.id, kind: "colleague", ...date, observer: staff.employeeName,
      detail: [signal.statement, staff.limitation].filter(Boolean).join(" "), roleReading: false });
    if (!recorded || (citedReport && !citedReport.evidenceAssessment?.filedFilm?.some(c => c.id === recorded.clipId))) continue;
    const film = fixture.attendedFilm?.find(c => c.id === recorded.clipId);
    if (film && isPlayableEyeTestClip(film) && !choices.has(film.id)) choices.set(film.id, {
      playerId, sourceId: film.id, kind: "matchFilm", ...date, observer: "Match recording",
      detail: recorded.detail, roleReading: true, clip: film,
    });
  }
  // A private return may support the owner's current comparison without rewriting an already-filed report.
  if (!citedReport) {
    for (const { question, reading, specificity } of trialCaseReturns(state, playerId, position, today).rows) {
      if (!reading.evidenceId || !reading.direction) continue;
      const sourceId = trialReturnCitationId(question, reading);
      choices.set(sourceId, { playerId, sourceId, kind: "return", season: reading.season, week: reading.week,
        roleReading: specificity === "role", observer: reading.observer, detail: reading.place + " · " + reading.detail });
    }
  }
  return [...choices.values()].sort((a,b) => Number(b.roleReading) - Number(a.roleReading) || gameDateOrdinal(b) - gameDateOrdinal(a)
    || Number(!!b.clip) - Number(!!a.clip) || a.sourceId.localeCompare(b.sourceId));
}
