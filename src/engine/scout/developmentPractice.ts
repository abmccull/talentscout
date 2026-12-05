import { ATTRIBUTE_DOMAINS, type Activity, type GameState, type Observation, type ScoutSkill } from "@/engine/core/types";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { getScoutingSourceKey } from "./abilityProjection";
import { awardDevelopmentLesson, DEVELOPMENT_FOCUSES } from "./development";

import { isFirsthandVisit } from "./firsthandVisit";
import { exerciseAtSettlement, nextPracticeExercise, validPracticeAnswer, type PracticeCommitment } from "./practiceExercises";

const relevantDomain: Partial<Record<ScoutSkill, string>> = {
  technicalEye: "technical",
  tacticalUnderstanding: "tactical",
  physicalAssessment: "physical",
  psychologicalRead: "mental",
};

function isRelevant(observation: Observation, skill: ScoutSkill) {
  const domain = relevantDomain[skill];
  if (!domain || observation.focusLens === domain || observation.firsthandSkills?.includes(skill)) return true;
  return (observation.attributeReadings ?? []).some((r) => ATTRIBUTE_DOMAINS[r.attribute] === domain)
    || (observation.flaggedMoments ?? []).some((m) => ATTRIBUTE_DOMAINS[m.attribute] === domain);
}

function sourceIdentity(observation: Observation): string {
  const event = getScoutingSourceKey(observation) ?? `observation:${observation.id}`;
  return `${observation.playerId}:${event}`;
}

/** Only files the scout actually owns enter the study selector. */
function availableSources(state: GameState, skill: ScoutSkill, playerId?: string): Map<string, Observation> {
  const own = Object.values(state.observations).filter((o) =>
    o.scoutId === state.scout.id && (!playerId || o.playerId === playerId));
  const studied = new Set(own.filter((o) => o.studiedForDevelopment).map(sourceIdentity));
  const result = new Map<string, Observation>();
  for (const observation of own) {
    if (studied.has(sourceIdentity(observation)) || !isRelevant(observation, skill)) continue;
    const current = result.get(observation.playerId);
    if (!current || observation.season > current.season || (observation.season === current.season &&
      (observation.week > current.week || (observation.week === current.week && observation.id > current.id)))) {
      result.set(observation.playerId, observation);
    }
  }
  return result;
}

export function getPracticeProspects(state: GameState, focus = state.scout.development?.focus): Array<{ id: string; name: string }> {
  if (!focus || state.scout.skills[focus] >= 20) return [];
  const booked = new Set(state.schedule.activities.flatMap((act) =>
    act?.scoutPractice ? [state.observations[act.scoutPractice.observationId]?.playerId] : []));
  const prospects = [];
  for (const id of availableSources(state, focus).keys()) {
    if (booked.has(id)) continue;
    const entity = resolvePlayerEntity(state, id);
    if (entity) prospects.push({ id, name: `${entity.player.firstName} ${entity.player.lastName}` });
  }
  return prospects.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

export function planCasePractice(state: GameState, draft: Activity, commitment: PracticeCommitment | undefined = draft.scoutPractice?.exercise,
  skill = draft.scoutPractice?.skill ?? state.scout.development?.focus): Activity {
  // Rebuild any caller-supplied receipt from the actual case file before booking.
  const activity = draft.scoutPractice ? { ...draft, scoutPractice: undefined } : draft;
  if (!activity.targetId || (activity.type !== "study" && activity.type !== "followUpSession")) return activity;
  const entity = resolvePlayerEntity(state, activity.targetId);
  if (!skill || !DEVELOPMENT_FOCUSES.some(f => f.skill === skill) || state.scout.skills[skill] >= 20 || !entity || (entity.isRetired && activity.type === "followUpSession")) return activity;
  if (state.schedule.activities.some((a) => a?.scoutPractice &&
    state.observations[a.scoutPractice.observationId]?.playerId === entity.playerId)) return activity;
  const source = availableSources(state, skill, entity.playerId).get(entity.playerId);
  if (!source) return activity;
  const comparison = Object.values(state.observations).find((o) =>
    o.playerId === source.playerId && o.scoutId === source.scoutId
    && isRelevant(o, skill) && sourceIdentity(o) !== sourceIdentity(source));
  const exercise = commitment && activity.type === "study" ? nextPracticeExercise(state, skill) : undefined;
  if (commitment && (!validPracticeAnswer(exercise, commitment) || state.schedule.activities.some(
    entry => entry?.scoutPractice?.exercise?.exerciseId === commitment.exerciseId))) return activity;
  return { ...activity, scoutPractice: {
    ...(commitment && { exercise: { exerciseId: commitment.exerciseId, answer: commitment.answer } }),
    skill, observationId: source.id, ...(comparison && { comparisonObservationId: comparison.id }),
  } };
}

export function resolveCasePractice(state: GameState): GameState {
  let next = state;
  const reviewed = new Set<string>();
  for (const activity of state.schedule.activities) {
    if (!activity?.scoutPractice || !activity.targetId || (activity.type !== "study" && activity.type !== "followUpSession")) continue;
    const { skill, observationId } = activity.scoutPractice;
    const focus = DEVELOPMENT_FOCUSES.find((item) => item.skill === skill);
    const entity = resolvePlayerEntity(next, activity.targetId);
    const source = next.observations[observationId];
    if (!focus || !entity || !source || source.scoutId !== next.scout.id || source.playerId !== entity.playerId
      || source.studiedForDevelopment || reviewed.has(source.playerId) || !isRelevant(source, skill)) continue;
    const comparison = activity.scoutPractice.comparisonObservationId
      ? next.observations[activity.scoutPractice.comparisonObservationId] : undefined;
    const independent = comparison?.scoutId === source.scoutId && comparison.playerId === source.playerId
      && sourceIdentity(comparison) !== sourceIdentity(source);
    const followUp = activity.type === "followUpSession";
    if (followUp && !Object.values(next.observations).some((o) =>
      o.playerId === source.playerId && o.scoutId === next.scout.id && o.context === "followUpSession"
      && o.week === state.currentWeek && o.season === state.currentSeason
      && sourceIdentity(o) !== sourceIdentity(source))) continue;
    const staffNote = next.finances?.clientFieldwork?.find((job) =>
      isFirsthandVisit(source) && job.playerId === source.playerId && job.verifiedObservationId === source.id && job.staffNote)?.staffNote;
    const name = `${entity.player.firstName} ${entity.player.lastName}`;
    const practice = staffNote
      ? `Checked ${staffNote.employeeName}'s second watch against your independent observation.`
      : independent || followUp ? "Compared observations from independent sources." : "Revisited the limits of a single observation.";
    const xp = (independent || staffNote || followUp ? 4 : 2) - (next.scout.fatigue >= 70 ? 1 : 0);
    const commitment = activity.scoutPractice.exercise;
    const exercise = commitment && activity.type === "study" ? exerciseAtSettlement(next, skill, commitment.exerciseId) : undefined;
    const checked = exercise && commitment && validPracticeAnswer(exercise, commitment);
    const drillFeedback = checked ? ` Practice example: you chose “${exercise.options[commitment.answer]}”. ${exercise.feedback}` : "";
    let scout = awardDevelopmentLesson(next.scout, {
      id: `study:${sourceIdentity(source)}`, season: state.currentSeason, week: state.currentWeek,
      source: "study", playerId: source.playerId,
      ...(checked && exercise.resolution && { practiceFilm: exercise.resolution }),
      ...(checked && exercise.id.startsWith("field-study:1:") && { practiceAccount: {
        prompt: exercise.prompt, question: exercise.question,
        answer: exercise.options[commitment.answer], feedback: exercise.feedback,
      } }),
      description: `${name} · ${focus.label}. ${practice} Source: season ${source.season}, week ${source.week}.${drillFeedback}`,
      skillXp: { [skill]: xp },
    });
    if (checked && scout.development) {
      scout = { ...scout, development: { ...scout.development, completedExercises: [...(scout.development.completedExercises ?? []), exercise.id] } };
    }
    // File the receipt on every alias of the original event. Evicting a display
    // entry or changing focus cannot make the same source eligible again.
    const observations = { ...next.observations };
    for (const o of Object.values(observations)) {
      if (o.scoutId === source.scoutId && sourceIdentity(o) === sourceIdentity(source)) {
        observations[o.id] = { ...o, studiedForDevelopment: true };
      }
    }
    reviewed.add(source.playerId);
    next = { ...next, scout, observations };
  }
  return next;
}
