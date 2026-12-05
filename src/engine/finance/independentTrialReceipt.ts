import { gameDateOrdinal } from "../core/gameDate";
import type { GameState } from "../core/types";
import { activeTrialVacancies, type TrialVacancy } from "./trialComparisons";
import { snapshotTrialReturn } from "./trialReturnReceipt";

/** A named pair stays in scope while the same two prospects still qualify for this club's brief. */
export function savedTrialPair(state: GameState, vacancy: TrialVacancy, nomineeId?: string) {
  const saved = state.trialComparisons?.[vacancy.id];
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  if (!saved || saved.reviewerId !== state.scout.id || saved.clubId !== vacancy.clubId
    || saved.position !== vacancy.position || gameDateOrdinal(saved) > today
    || (nomineeId && !saved.candidateIds.includes(nomineeId))) return;
  const pair = vacancy.candidates.filter(person => saved.candidateIds.includes(person.id));
  return pair.length === 2 ? pair : undefined;
}

/** Run before the trial place is reserved, while the same shortlist is still visible. */
export function independentTrialReceipt(state: GameState, vacancyId: string | undefined, nomineeId: string) {
  if (!vacancyId || (!state.followUpWatchHistory && !state.followUpQuestions)) return;
  const vacancy = activeTrialVacancies(state).find(v => v.id === vacancyId);
  if (!vacancy) return;
  return snapshotTrialReturn(state, vacancy.position, savedTrialPair(state, vacancy, nomineeId) ?? vacancy.candidates, nomineeId);
}
