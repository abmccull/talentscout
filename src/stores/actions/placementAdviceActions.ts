import { advisePlacement } from "@/engine/youth/placementOffers";
import { recordVacancyChoice, type VacancyChoice } from "@/engine/youth/employerVacancy";
import type { GetState, SetState } from "./types";

export function createPlacementAdviceActions(get: GetState, set: SetState) {
  return {
    adviseYouthPlacement(youthId: string, advice: Parameters<typeof advisePlacement>[2]) {
      const state = get().gameState;
      if (!state) return;
      const next = advisePlacement(state, youthId, advice);
      if (next !== state) set({ gameState: next });
    },
    chooseAcademyCandidate(briefId: string, choice: VacancyChoice, playerId?: string) {
      const state = get().gameState;
      if (!state) return;
      const next = recordVacancyChoice(state, briefId, choice, playerId);
      if (next !== state) set({ gameState: next });
    },
  };
}
