import type { DayResult, GameState } from "@/engine/core/types";
import {
  advanceWeek,
  processWeeklyTick,
  type TickResult,
} from "@/engine/core/gameLoop";
import { processNPCDelegations } from "@/engine/core/quickScout";
import { recordWeeklyStrategyOutcome } from "@/engine/core/weeklyStrategy";
import type { RNG } from "@/engine/rng";
import { synchronizeInternationalAssignmentProgress } from "@/engine/world/internationalDeliverables";
import { repairCompetitiveRosterGaps } from "@/engine/freeAgents/emergencyRestock";
import { processInternationalTravelLifecycle } from "./weeklySimulationSupport";
import { processWeeklyConsequenceLifecycle } from "./weeklyNarrativeConsequences";
import { emitProfessionalCaseCallbacks } from "./weeklyProfessionalCaseCallbacks";
import { settleProfessionalCaseWork } from "@/engine/youth/caseWork";

export interface WeeklyWorldProgressionInput {
  state: GameState;
  openingFatigue?: number;
  sourceWeek: number;
  sourceSeason: number;
  dayResults: readonly DayResult[];
  bookedTravelExecuted?: boolean;
  rng: RNG;
}

export interface WeeklyWorldProgressionResult {
  state: GameState;
  tick: TickResult;
}

/** Advance the living world and apply every consequence due on the new date. */
export function processWeeklyWorldProgression(
  input: WeeklyWorldProgressionInput,
): WeeklyWorldProgressionResult {
  const work = input.dayResults.length ? input.dayResults.map(day => day.activity) : input.state.schedule.activities;
  const settled = settleProfessionalCaseWork(input.state, work, { week: input.sourceWeek, season: input.sourceSeason });
  const synchronized = synchronizeInternationalAssignmentProgress(settled);
  const tick = processWeeklyTick(synchronized, input.rng, input.openingFatigue);
  let state = advanceWeek(synchronized, tick);
  // Close residual XI/GK gaps that only become visible after lifecycle apply
  // (loan returns, rejected claims, season-end settlement interactions).
  state = repairCompetitiveRosterGaps(state, input.rng);
  state = processNPCDelegations(state, input.rng).state;
  state = processInternationalTravelLifecycle(state, input.bookedTravelExecuted);
  state = {
    ...state,
    weeklyStrategy: recordWeeklyStrategyOutcome(
      state.weeklyStrategy,
      input.sourceWeek,
      input.sourceSeason,
      input.dayResults,
    ),
  };
  state = processWeeklyConsequenceLifecycle(state);
  return {
    state: emitProfessionalCaseCallbacks(state),
    tick,
  };
}
