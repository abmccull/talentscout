import type { GameState, Observation, Position } from "../core/types";
import { describeRolePassage, isMatchRolePassage, rolePassageAnswers } from "../match/rolePassages";
import { gameDateOrdinal } from "../core/gameDate";
import { footballKey, questionReadings, returnSourceKey } from "../observation/returnReadingHistory";
import { documentedRoleAction, witnessedTrialPassage } from "../observation/trialRoleEvidence";
import { questionRole, trialRoleQuestion, vacancyBrief } from "../observation/trialRoleQuestions";
import type { FollowUpQuestionId, FollowUpReading } from "../observation/watchQuestionDefinitions";
import { isFirsthandVisit } from "../scout/firsthandVisit";

export type TrialCaseStanding = "strong" | "supported" | "open" | "mixed" | "concern";
type Candidate = { id: string; name: string };
export type TrialCaseReturn = { question: FollowUpQuestionId; reading: FollowUpReading; specificity: "role" | "related" };
export interface TrialCandidateCase extends Candidate {
  priorStanding: TrialCaseStanding;
  standing: TrialCaseStanding;
  reason: string;
  returns: TrialCaseReturn[];
  visitQuestion?: string;
  visitOutcomes?: Record<PossibleAction, VisitOutcome>;
}

export function trialReturnCitationId(question: FollowUpQuestionId, reading: FollowUpReading) {
  return "return/" + question + "/" + returnSourceKey(reading);
}

function relevance(question: FollowUpQuestionId, position: Position): TrialCaseReturn["specificity"] | undefined {
  const role = questionRole(question);
  if (role && vacancyBrief[role].request === vacancyBrief[position].request) return "role";
  if (question === "range-" + vacancyBrief[position].skill) return "related";
  if ((question === "firstTouch" || question === "receivingPressure") && ["CM","LW","RW"].includes(position)) return "related";
  if (question === "defensiveIntervention" && ["RB","LB","CB","CDM"].includes(position)) return "related";
  if (question === "chanceCreation" && position === "CAM") return "related";
  return undefined;
}

/** Quiet visits are visible, but a ranking needs a directional action the observer actually filed. */
function direction(entry: TrialCaseReturn) {
  const value = entry.reading.direction;
  return entry.reading.evidenceId && (value === "supports" || value === "concerns" || value === "mixed") ? value : undefined;
}

function observationKey(watch: Observation) {
  return footballKey(watch.watchSourceId ?? watch.matchId ?? watch.sourceSessionId ?? watch.activityInstanceId ?? watch.id);
}

export function trialCaseReturns(state: GameState, playerId: string, position: Position, today: number) {
  const active = state.followUpQuestions?.[playerId];
  const questions = new Set(Object.keys(state.followUpWatchHistory?.[playerId] ?? {}) as FollowUpQuestionId[]);
  if (active) questions.add(active.question);
  const selected = new Map<string, TrialCaseReturn>();
  const visited = new Set<string>();
  for (const question of questions) {
    for (const reading of questionReadings(state, playerId, question)) {
      if (gameDateOrdinal(reading) > today) continue;
      const key = returnSourceKey(reading);
      const original = reading.commissionedFrom && state.observations?.[reading.commissionedFrom];
      if (original && original.playerId === playerId && observationKey(original) === key) continue;
      const source = reading.evidenceId && state.observations?.[reading.evidenceId];
      // A retained citation can disprove attribution. Compaction can remove the original
      // notebook row while preserving a valid self-contained receipt.
      if (source) {
        const sameMatch = !!source.matchId && footballKey(source.matchId) === key;
        const sameFootball = source.matchId && reading.footballSourceId ? sameMatch : sameMatch || observationKey(source) === key;
        const firsthand = isFirsthandVisit(source) || (source.context === "liveMatch" && sameMatch && isMatchRolePassage(source.rolePassage));
        if (source.id !== reading.evidenceId || source.playerId !== playerId || source.scoutId !== state.scout.id
          || source.season !== reading.season || source.week !== reading.week || !firsthand
          || !sameFootball) continue;
      }
      const observed = source ? source.rolePassage : undefined;
      const passage = isMatchRolePassage(reading.rolePassage) ? reading.rolePassage : observed;
      const exact = isMatchRolePassage(passage) && (!passage.fieldwork || passage.fieldwork.actorId === playerId)
        && rolePassageAnswers(passage, trialRoleQuestion(position)) && rolePassageAnswers(passage, question);
      // A retained, structured action can disprove an old receipt's claim to answer this precise remit.
      if (isMatchRolePassage(reading.rolePassage) && !exact && questionRole(question)
        && relevance(question, position) === "role") continue;
      const specificity = exact ? "role" : relevance(question, position);
      if (!specificity) continue;
      const item = { question, reading, specificity };
      if (direction(item)) visited.add(key);
      const previous = selected.get(key);
      if (!previous || (direction(item) ? !direction(previous) || (specificity === "role" && previous.specificity === "related")
        : !direction(previous) && specificity === "role")) selected.set(key, item);
    }
  }
  return { visited, rows: [...selected.values()].sort((a,b) => gameDateOrdinal(a.reading) - gameDateOrdinal(b.reading)) };
}

interface FiledAction {
  key: string;
  specific: boolean;
  polarity: "supports" | "concerns" | "mixed";
  detail: string;
}

function filedActions(watches: readonly Observation[], position: Position): FiledAction[] {
  const skill = vacancyBrief[position].skill;
  const actions: FiledAction[] = [];
  for (const watch of watches) {
    const key = observationKey(watch);
    const passage = witnessedTrialPassage(watch, position);
    if (passage) {
      actions.push({ key, specific: true, polarity: passage.completed ? "supports" : "concerns",
        detail: passage.minute + "′ · The player " + describeRolePassage(passage) + "." });
      continue;
    }
    const documented = (watch.flaggedMoments ?? []).filter(m => documentedRoleAction({ ...watch, flaggedMoments: [m] }, trialRoleQuestion(position)));
    const flagged = documented.length ? documented : watch.flaggedMoments?.filter(m => m.attribute === skill);
    if (flagged?.length) {
      const positive = flagged.some(m => m.positive);
      const negative = flagged.some(m => !m.positive);
      actions.push({ key, specific: documented.length > 0, polarity: positive && negative ? "mixed" : positive ? "supports" : "concerns",
        detail: positive && negative ? "The watch recorded both a strength and a concern in this part of the role." : flagged[0].description });
      continue;
    }
    // A bounded field estimate can suggest a trial. An interval straddling midscale cannot distinguish candidates.
    const estimate = watch.attributeReadings?.find(r => r.attribute === skill && r.confidence > 0 && r.confidence <= 1
      && Number.isFinite(r.rangeLow) && Number.isFinite(r.rangeHigh) && r.rangeLow! >= 1 && r.rangeHigh! <= 20 && r.rangeLow! <= r.rangeHigh!);
    if (!estimate || (estimate.rangeLow! <= 10 && estimate.rangeHigh! >= 10)) continue;
    const label = skill.replace(/([A-Z])/g, " $1").toLowerCase();
    actions.push({ key, specific: false, polarity: estimate.rangeLow! > 10 ? "supports" : "concerns",
      detail: "The scout estimated " + label + " at " + estimate.rangeLow + "–" + estimate.rangeHigh + " out of 20." });
  }
  return actions;
}

type PossibleAction = "supports" | "concerns";
interface RoleAssessment { standing: TrialCaseStanding; weight: number }
interface VisitOutcome { standing: TrialCaseStanding; preferredId?: string }

function assessActions(actions: readonly FiledAction[], possible?: PossibleAction): RoleAssessment {
  // A witnessed test of the actual remit carries more weight than an adjacent skill estimate.
  const specific = actions.filter(action => action.specific);
  const exact = !!possible || specific.length > 0;
  const relevant = exact ? specific : actions;
  const supports = possible === "supports" || relevant.some(a => a.polarity === "supports");
  const concerns = possible === "concerns" || relevant.some(a => a.polarity === "concerns");
  if (relevant.some(a => a.polarity === "mixed") || (concerns && supports)) return { standing: "mixed", weight: 1 };
  if (concerns) return { standing: "concern", weight: 0 };
  if (!supports) return { standing: "open", weight: 1 };
  const sources = new Set(actions.filter(a => a.polarity === "supports").map(a => a.key));
  if (exact && sources.size + Number(possible === "supports") >= 2) return { standing: "strong", weight: 4 };
  return { standing: "supported", weight: exact ? 3 : 2 };
}

function leader(files: ReadonlyArray<{ id: string; weight: number }>) {
  const highest = Math.max(0, ...files.map(f => f.weight));
  const best = files.filter(f => f.weight === highest);
  return highest >= 2 && best.length === 1 ? best[0].id : undefined;
}

function previewVisit(candidate: Candidate, actions: FiledAction[], rival: Candidate & { weight: number }) {
  const outcome = (possible: PossibleAction): VisitOutcome => {
    const { standing, weight } = assessActions(actions, possible);
    return { standing, preferredId: leader([{ id: candidate.id, weight }, rival]) };
  };
  const supports = outcome("supports"), concerns = outcome("concerns");
  const lead = (id?: string) => id === candidate.id ? candidate.name : rival.name;
  let visitQuestion: string;
  if (supports.preferredId === concerns.preferredId) {
    visitQuestion = supports.preferredId
      ? "Either outcome would leave " + lead(supports.preferredId) + " ahead on the evidence."
      : "One more action would still leave this pair without a clear leader.";
  } else {
    const consequence = (id?: string) => id ? lead(id) + " would lead" : "neither player would have a clear lead";
    visitQuestion = "If the player handles the club’s test, " + consequence(supports.preferredId)
      + ". If it breaks down, " + consequence(concerns.preferredId) + ".";
  }
  return { visitOutcomes: { supports, concerns }, visitQuestion };
}

/** Compare only the eligible people supplied by the open case. No simulation attributes, fee terms or future results. */
export function assessTrialCandidateCases(state: GameState, position: Position, candidates: readonly Candidate[]) {
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const watches = new Map<string, Observation[]>();
  const ids = new Set(candidates.map(c => c.id));
  for (const watch of Object.values(state.observations ?? {})) {
    if (!ids.has(watch.playerId) || watch.scoutId !== state.scout.id || gameDateOrdinal(watch) > today || !(isFirsthandVisit(watch) || (watch.context === "liveMatch" && watch.matchId && isMatchRolePassage(watch.rolePassage)))) continue;
    const rows = watches.get(watch.playerId) ?? [];
    rows.push(watch);
    watches.set(watch.playerId, rows);
  }
  const files = candidates.map(candidate => {
    const { rows: returns, visited } = trialCaseReturns(state, candidate.id, position, today);
    const observed = filedActions(watches.get(candidate.id) ?? [], position);
    const first = observed.filter(action => !visited.has(action.key));
    const later = returns.flatMap(entry => {
      const polarity = direction(entry);
      return polarity ? [{ key: returnSourceKey(entry.reading), specific: entry.specificity === "role",
        polarity, detail: entry.reading.detail }] : [];
    });
    const all = [...observed, ...later];
    const current = assessActions(all);
    const best = all.filter(a => a.specific);
    const latest = (best.length ? best : all).at(-1);
    const reason = current.standing === "mixed" ? "The dated evidence includes both a strength and a concern for this brief."
      : latest?.detail ?? "There is no decisive football evidence for this brief yet.";
    return { ...candidate, prior: assessActions(first), current, reason, returns, actions: all };
  });
  const preferredId = leader(files.map(f => ({ id: f.id, weight: f.current.weight })));
  const priorPreferredId = leader(files.map(f => ({ id: f.id, weight: f.prior.weight })));
  files.sort((a,b) => b.current.weight - a.current.weight);
  const rows: TrialCandidateCase[] = files.map((file, index) => {
    const rival = files.length === 2 ? files[1 - index] : undefined;
    return { id: file.id, name: file.name, priorStanding: file.prior.standing, standing: file.current.standing,
      reason: file.reason, returns: file.returns,
      ...(rival && previewVisit(file, file.actions, { id: rival.id, name: rival.name, weight: rival.current.weight })) };
  });
  return { candidates: rows, preferredId, priorPreferredId, changed: preferredId !== priorPreferredId };
}

/** Preserve the original stable order for ties and expose the same evidence order in the career pickers. */
export function orderTrialCandidates<T>(state: GameState, position: Position, candidates: T[], playerId: (row: T) => string) {
  if (candidates.length < 2 || (!state.followUpQuestions && !state.followUpWatchHistory)) return candidates;
  const byId = new Map(candidates.map(row => [playerId(row), row]));
  const assessment = assessTrialCandidateCases(state, position, [...byId.keys()].map(id => ({ id, name: "" })));
  // A quietly completed visit does not displace the director's original listing.
  if (!assessment.candidates.some(c => c.returns.some(direction))) return candidates;
  return assessment.candidates.map(c => byId.get(c.id)!);
}
