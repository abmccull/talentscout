import { gameDateOrdinal } from "../core/gameDate";
import type { GameState } from "../core/types";
import { activeTrialVacancies } from "./trialComparisons";
import { snapshotTrialReturn } from "./trialReturnReceipt";

/** Run before the trial place is reserved, while the same shortlist is still visible. */
export function independentTrialReceipt(state: GameState, vacancyId: string | undefined, nomineeId: string) {
  if (!vacancyId || (!state.followUpWatchHistory && !state.followUpQuestions)) return;
  const vacancy = activeTrialVacancies(state).find(v => v.id === vacancyId);
  if (!vacancy) return;
  const saved = state.trialComparisons?.[vacancyId];
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const usingPair = saved && saved.reviewerId === state.scout.id && saved.clubId === vacancy.clubId
    && saved.position === vacancy.position && gameDateOrdinal(saved) <= today && saved.candidateIds.includes(nomineeId)
    && saved.candidateIds.every(id => vacancy.candidates.some(person => person.id === id));
  const considered = usingPair ? vacancy.candidates.filter(person => saved.candidateIds.includes(person.id)) : vacancy.candidates;
  return snapshotTrialReturn(state, vacancy.position, considered, nomineeId);
}
