import { filePlacementAftercare, openPlacementAftercare } from "@/engine/youth/placementAftercare";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { advisePlacement, chooseYouthAgencyTerms } from "@/engine/youth/placementOffers";
import { reservePlacementCheck } from "@/engine/finance/placementCheckAssignment";
import { recordVacancyChoice, type VacancyChoice } from "@/engine/youth/employerVacancy";
import type { GetState, SetState } from "./types";

export function createPlacementAdviceActions(get: GetState, set: SetState) {
  return {
    respondToPlacementCheck(eventId: string, choice: "visit" | "file") {
      const state = get().gameState;
      if (!state || isWeekPlanningLocked(state)) return;
      const visit = openPlacementAftercare(state);
      if (!visit || visit.id !== eventId) return;
      if (choice === "file") {
        const next = filePlacementAftercare(state, eventId);
        if (next !== state) set({ gameState: next });
        return;
      }
      if (state.finances?.employees?.some(e => e.currentAssignment?.placementCheckId === eventId)
        || state.schedule.activities.some(a => a?.instanceId === `aftercare:${eventId}`)) return;
      const day = state.schedule.activities.findIndex(a => !a);
      if (day < 0) return;
      get().scheduleActivity({ type: "placementCheck", slots: 1, targetId: visit.playerId, instanceId: `aftercare:${eventId}`,
        description: `Check the placement pathway at ${state.clubs[visit.clubId].name}` }, day);
    },
    adviseYouthPlacement(youthId: string, advice: Parameters<typeof advisePlacement>[2]) {
      const state = get().gameState;
      if (!state) return;
      const next = advisePlacement(state, youthId, advice);
      if (next !== state) set({ gameState: next });
    },
    chooseYouthAgencyTerms(reportId: string, choice: Parameters<typeof chooseYouthAgencyTerms>[2]) {
      const { gameState, weekSimulation } = get();
      if (!gameState || weekSimulation || isWeekPlanningLocked(gameState)) return;
      const next = chooseYouthAgencyTerms(gameState, reportId, choice);
      if (next !== gameState) set({ gameState: next });
    },
    delegatePlacementCheck(eventId: string, employeeId: string) {
      const state = get().gameState;
      if (!state) return;
      const next = reservePlacementCheck(state, eventId, employeeId);
      if (next !== state) set({ gameState: next });
    },
    chooseAcademyCandidate(briefId: string, choice: VacancyChoice, playerId?: string, citedObservationId?: string, conditionId?: string) {
      const state = get().gameState;
      if (!state) return;
      const next = recordVacancyChoice(state, briefId, choice, playerId, citedObservationId, conditionId);
      if (next !== state) set({ gameState: next });
    },
  };
}
