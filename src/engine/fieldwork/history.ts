import type { GameState } from "../core/types";

type Exposure = { problemId: string; subjectIds: string[] };
type VisitExposure = { sourceId: string; problems: Exposure[] };
export interface FieldworkExposureHistory {
  version: 1;
  visits: VisitExposure[];
}

type HistoryState = Pick<GameState, "fieldworkExposureHistory">;
const MAX_VISITS = 64;
const RECENT_VISITS = 3;

/** Small-sided jobs travel between shirts. Keep the exact problem on the dated account and compare the job here. */
export function fieldworkProblemSignature(id: string): string {
  return /^(futsal-|local-)/.test(id) ? id.replace(/-(?:gk|cb|lb|rb|cdm|cm|cam|lw|rw|st)$/, "") : id;
}

/** Only use this ordering after the world, vantage and relevance have already been resolved. */
export function chooseFieldworkCandidate(candidateProblemIds: readonly string[], recent: readonly string[], current: readonly string[] = []): number {
  if (!candidateProblemIds.length) return -1;
  const candidates = candidateProblemIds.map(fieldworkProblemSignature);
  const history = recent.map(fieldworkProblemSignature);
  const seenHere = new Set(current.map(fieldworkProblemSignature));
  const unseenEverywhere = candidates.findIndex(id => !history.includes(id) && !seenHere.has(id));
  if (unseenEverywhere >= 0) return unseenEverywhere;
  const unseen = candidates.findIndex(id => !history.includes(id));
  if (unseen >= 0) return unseen;
  let oldest = 0;
  for (let i = 1; i < candidates.length; i++) {
    const here = Number(seenHere.has(candidates[i])) - Number(seenHere.has(candidates[oldest]));
    if (here < 0 || (here === 0 && history.lastIndexOf(candidates[i]) < history.lastIndexOf(candidates[oldest]))) oldest = i;
  }
  return oldest;
}

export function recentFieldworkProblems(state: HistoryState, subjectId?: string, currentSourceId?: string): string[] {
  const saved = state.fieldworkExposureHistory?.visits ?? [];
  const visits = currentSourceId ? saved.filter(visit => visit.sourceId !== currentSourceId) : saved;
  const general = visits.slice(-RECENT_VISITS);
  if (!subjectId) return general.flatMap(v => v.problems.map(p => p.problemId));
  const personal = visits.filter(v => v.problems.some(p => p.subjectIds.includes(subjectId))).slice(-RECENT_VISITS);
  const selected = new Set([...general, ...personal]);
  return visits.filter(v => selected.has(v)).flatMap(v => v.problems
    .filter(p => general.includes(v) || p.subjectIds.includes(subjectId)).map(p => p.problemId));
}

/** A quiet live visit also advances the history. Archives and a colleague's unshared notes never call this. */
export function recordFieldworkExposure(state: GameState, view: {
  sourceId: string; problemId?: string; subjectIds?: readonly string[];
}): GameState {
  const visits = state.fieldworkExposureHistory?.visits ?? [];
  if (!view.sourceId) return state;
  const index = visits.findIndex(v => v.sourceId === view.sourceId);
  const before = index < 0 ? [] : visits[index].problems;
  const prior = before.find(p => p.problemId === view.problemId);
  const subjectIds = Array.from(new Set([...(prior?.subjectIds ?? []), ...(view.subjectIds ?? [])]));
  if (index >= 0 && (!view.problemId || prior?.subjectIds.length === subjectIds.length)) return state;
  const entry = view.problemId ? { problemId: view.problemId, subjectIds } : undefined;
  const problems = !entry ? before : prior ? before.map(p => p === prior ? entry : p) : [...before, entry];
  const visit = { sourceId: view.sourceId, problems };
  const next = index < 0 ? [...visits.slice(1 - MAX_VISITS), visit] : visits.map((v, i) => i === index ? visit : v);
  return { ...state, fieldworkExposureHistory: { version: 1, visits: next } };
}
