import type { DayResult, GameState } from "@/engine/core/types";
import {
  advanceWeek,
  processWeeklyTick,
  type TickResult,
} from "@/engine/core/gameLoop";
import { processNPCDelegations } from "@/engine/core/quickScout";
import { recordWeeklyStrategyOutcome } from "@/engine/core/weeklyStrategy";
import { offerSeasonEventDecisions } from "@/engine/core/seasonEventEffects";
import { createRNG, type RNG } from "@/engine/rng";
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

/** Process invitations and decisions due on the date the owner is about to play. */
export function processNewWeekConsequences(state: GameState): GameState {
  return offerSeasonEventDecisions(emitProfessionalCaseCallbacks(processWeeklyConsequenceLifecycle(state)));
}

/** Advance the living world. At rollover the old season must close before the new week's decisions settle. */
export function processWeeklyWorldProgression(
  input: WeeklyWorldProgressionInput,
): WeeklyWorldProgressionResult {
  const work = input.dayResults.length ? input.dayResults.map(day => day.activity) : input.state.schedule.activities;
  const settled = settleProfessionalCaseWork(input.state, work, { week: input.sourceWeek, season: input.sourceSeason });
  const synchronized = synchronizeInternationalAssignmentProgress(settled);
  // Scouting visits consume calendar draws. Football development, injuries and roster
  // repairs use the world's own stream so watching Saturday cannot injure another player.
  const football = createRNG(`${synchronized.runManifest?.rootSeed ?? synchronized.seed}:world-tick:s${input.sourceSeason}:w${input.sourceWeek}`);
  const tick = processWeeklyTick(synchronized, football, input.openingFatigue);
  let state = advanceWeek(synchronized, tick);
  // Close residual XI/GK gaps that only become visible after lifecycle apply
  // (loan returns, rejected claims, season-end settlement interactions).
  if (!tick.endOfSeasonTriggered) state = repairCompetitiveRosterGaps(state, football);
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
  return {
    state: tick.endOfSeasonTriggered ? state : processNewWeekConsequences(state),
    tick,
  };
}
