import { decisionCheckpoint, canMarkPersonalVisit, nextWeekDecision, weekBookingChanged, weekOwnerDecision, bookedDayDecision } from "@/engine/core/weekDecisions";
import { normalizeWeeklyStrategyState, resolveDelegatedDayInteraction } from "@/engine/core/weeklyStrategy";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { getScheduledActivityInstances, isElapsedScheduleSlot } from "@/engine/core/calendar";
import type { GameState, WeekSimulationState } from "@/engine/core/types";
import type { GetState, SetState } from "./types";
import { queueGameplayAutosave } from "./persistGameplayAutosave";

export function saveDecisionProgress(state: GameState, sim: WeekSimulationState | null, day: number, set: SetState, pauseId?: string) {
  const next = { ...state, schedule: { ...state.schedule, decisionProgress: decisionCheckpoint(state, sim, day, pauseId) } };
  set({ gameState: next, weekSimulation: sim });
  queueGameplayAutosave(next, set);
}

export function createWeekDecisionActions(get: GetState, set: SetState) {
  return {
    setPersonalVisit(day: number, attend: boolean) {
      const { gameState: state, weekSimulation, isAdvancingWeek } = get();
      if (!state || isAdvancingWeek || weekSimulation || isWeekPlanningLocked(state) || !Number.isInteger(day)) return;
      const activity = state.schedule.activities[day];
      if (!activity || isElapsedScheduleSlot(state.schedule, day) || !canMarkPersonalVisit(activity)) return;
      const booking = getScheduledActivityInstances(state.schedule).find(instance => instance.slotIndexes.includes(day));
      if (!booking) return;
      const attendPersonally = activity.type === "attendMatch" ? attend : attend || undefined;
      if (booking.slotIndexes.every(index => state.schedule.activities[index]?.attendPersonally === attendPersonally)) return;
      const activities = state.schedule.activities.map((slot, index) => slot && booking.slotIndexes.includes(index)
        ? { ...slot, attendPersonally } : slot);
      const next = { ...state, schedule: { ...state.schedule, activities } };
      set({ gameState: next });
      queueGameplayAutosave(next, set);
    },
    deferWeekDecision(id: string) {
      const { gameState: state, weekSimulation, isAdvancingWeek } = get();
      const saved = state?.schedule.decisionProgress;
      if (!state || !saved || isAdvancingWeek || saved.pauseId !== id || nextWeekDecision(state, weekSimulation?.currentDay ?? saved.day)?.id !== id) return;
      const next = { ...state, schedule: { ...state.schedule, decisionProgress: {
        ...saved, pauseId: undefined, deferred: [...new Set([...saved.deferred, id])],
      } } };
      set({ gameState: next });
      queueGameplayAutosave(next, set);
    },
    async continueToNextDecision() {
      const { gameState: state, activeSession, isAdvancingWeek, isLoadingSave } = get();
      if (!state || activeSession || isLoadingSave || isAdvancingWeek || get().weeklyTransactionError) return;
      let sim = get().weekSimulation;
      if (sim && !sim.pendingWorldTick && weekBookingChanged(state, sim)) {
        set({ weekSimulation: null });
        sim = null;
      }
      if (!sim) {
        const start = state.schedule.decisionProgress?.day ?? 0;
        const pending = nextWeekDecision(state, start);
        if (pending && pending.day === undefined) {
          if (state.schedule.decisionProgress?.pauseId !== pending.id) saveDecisionProgress(state, null, start, set, pending.id);
          set({ currentScreen: "calendar" });
          return;
        }
        get().requestWeekAdvance("standing");
        sim = get().weekSimulation;
      }
      const current = get().gameState;
      if (!sim || !current || sim.pendingWorldTick) return;
      const standing = normalizeWeeklyStrategyState(current.weeklyStrategy, current.currentWeek, current.currentSeason).delegationPolicyId;
      const days = [...sim.dayResults];
      const ownerDecision = weekOwnerDecision(current, sim.currentDay);
      for (let day = sim.currentDay; day < days.length; day++) {
        const pending = ownerDecision ?? bookedDayDecision(current, day, days[day]);
        if (pending) {
          if (pending.kind !== "watch" && pending.kind !== "touchline") {
            // Finance, inbox, and planner actions run against the live career. Preserve the
            // completed calls before leaving the simulation, then rebuild its preview on return.
            const progress = decisionCheckpoint(current, { ...sim, dayResults: days }, day, pending.id);
            const next = { ...current, schedule: { ...current.schedule, decisionProgress: progress } };
            set({ gameState: next, weekSimulation: null, currentScreen: "calendar" });
            queueGameplayAutosave(next, set);
            return;
          }
          if (pending.kind === "touchline") {
            days[day] = resolveDelegatedDayInteraction(days[day], standing);
          }
          if (current.schedule.decisionProgress?.pauseId !== pending.id || sim.currentDay !== day)
            saveDecisionProgress(current, { ...sim, currentDay: day, dayResults: days }, day, set, pending.id);
          set({ currentScreen: "weekSimulation" });
          return;
        }
        days[day] = resolveDelegatedDayInteraction(days[day], standing);
      }
      const finalDay = days.length - 1;
      saveDecisionProgress(current, { ...sim, currentDay: finalDay, dayResults: days }, finalDay, set);
      await get().fastForwardWeek();
    },
  };
}
