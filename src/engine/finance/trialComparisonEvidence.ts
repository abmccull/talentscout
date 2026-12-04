import type { EyeTestMark, GameState, Observation, PlayerAttribute, Position } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import type { EyeTestClip } from "../observation/eyeTestPossessions";
import { isPlayableEyeTestClip } from "../observation/checkTouchlineRecording";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import { seniorStaffRead, vacancyBrief } from "./seniorVacancy";
import type { TrialComparisonSource } from "./trialComparisonRecords";

export interface TrialComparisonEvidence extends TrialComparisonSource {
  kind: "watch" | "mark" | "matchFilm" | "colleague";
  roleReading: boolean;
  mark?: EyeTestMark;
  clip?: EyeTestClip;
}

function observationDetail(watch: Observation, skill: PlayerAttribute) {
  const action = watch.flaggedMoments?.find(m => m.attribute === skill);
  if (action) return { detail: action.description, roleReading: true };
  const reading = watch.attributeReadings?.find(r => r.attribute === skill && r.confidence > 0);
  const other = watch.flaggedMoments?.[0]?.description ?? watch.notes?.find(note => note.trim());
  if (!reading && other) return { detail: other, roleReading: false };
  const estimate = reading ?? watch.attributeReadings?.find(r => r.confidence > 0);
  if (!estimate) return;
  const label = estimate.attribute.replace(/([A-Z])/g, " $1").toLowerCase();
  const range = estimate.rangeLow !== undefined && estimate.rangeHigh !== undefined
    ? estimate.rangeLow + "–" + estimate.rangeHigh : String(estimate.perceivedValue);
  return { detail: "Your " + label + " estimate was " + range + " out of 20.", roleReading: !!reading };
}

/** Only owner-visible, dated records can appear next to a candidate. Preserve their original source. */
export function trialComparisonEvidence(state: GameState, playerId: string, position: Position): TrialComparisonEvidence[] {
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const skill = vacancyBrief[position].skill;
  const choices = new Map<string, TrialComparisonEvidence>();
  const owner = [state.scout.firstName, state.scout.lastName].filter(Boolean).join(" ") || "Your watch";
  for (const watch of Object.values(state.observations ?? {})) {
    if (watch.playerId !== playerId || watch.scoutId !== state.scout.id || gameDateOrdinal(watch) > today
      || (!isFirsthandVisit(watch) && !(watch.context === "liveMatch" && watch.matchId))) continue;
    const filing = { playerId, season: watch.season, week: watch.week, observer: owner };
    const detail = observationDetail(watch, skill);
    if (detail) choices.set(watch.id, { ...filing, ...detail, sourceId: watch.id, kind: "watch" });
    const fixture = watch.matchId && state.fixtures?.[watch.matchId];
    if (!fixture || !Array.isArray(fixture.attendedFilm)) continue;
    for (const clip of fixture.attendedFilm) {
      if (!isPlayableEyeTestClip(clip) || clip.officialFixture?.id !== fixture.id
        || !clip.actors.some(actor => !actor.contextual && actor.id === playerId)) continue;
      choices.set(clip.id, { ...filing, kind: "matchFilm", sourceId: clip.id, clip, roleReading: false,
        detail: clip.ground.groundName + " · recorded match passage at " + clip.minute + "′." });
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
      choices.set(mark.id, { playerId, sourceId: mark.id, kind: "mark", mark, clip,
        season: filed && shotDate ? shotDate.season : season, week: filed && shotDate ? shotDate.week : week,
        detail: mark.description, roleReading: false, observer: owner });
    }
  }
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    readMarks(entry.eyeTestMarks ?? entry.evidenceCards?.flatMap(card => card.eyeTestMark ? [card.eyeTestMark] : []),
      entry.eyeTestClips, entry.season, entry.week);
  }
  for (const report of Object.values(state.reports ?? {})) {
    if (report.playerId !== playerId || report.scoutId !== state.scout.id) continue;
    const evidence = report.evidenceAssessment;
    readMarks(evidence?.witnessedMarks, evidence?.filedFilm, report.submittedSeason, report.submittedWeek, true);
  }
  const staff = seniorStaffRead(state, playerId);
  const signal = staff?.signals.find(s => s.category === "performance" && !s.id.endsWith(":unverified"));
  if (staff && signal) choices.set(staff.id, { playerId, sourceId: staff.id, kind: "colleague",
    season: staff.createdSeason, week: staff.createdWeek, observer: staff.employeeName,
    detail: [signal.statement, staff.limitation].filter(Boolean).join(" "), roleReading: false });
  return [...choices.values()].sort((a,b) => Number(b.roleReading) - Number(a.roleReading) || gameDateOrdinal(b) - gameDateOrdinal(a)
    || Number(!!b.clip) - Number(!!a.clip) || a.sourceId.localeCompare(b.sourceId));
}
