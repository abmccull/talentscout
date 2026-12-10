import type { GetState, SetState } from "./types";
import { queueGameplayAutosave } from "./persistGameplayAutosave";
import {
  executeCounterPitchClub,
  executeFastTrackFamilyPitch,
  type CounterplayActionResult,
} from "@/engine/scout/visibilityRace";

export function createCounterplayActions(get: GetState, set: SetState) {
  return {
    fastTrackFamilyPitch: (playerId: string): Pick<CounterplayActionResult, "ok" | "reason" | "summary"> => {
      const state = get().gameState;
      if (!state) return { ok: false, reason: "No active career." };
      const res = executeFastTrackFamilyPitch(state, playerId);
      if (res.ok) {
        set({ gameState: res.state });
        queueGameplayAutosave(res.state, set);
      }
      return { ok: res.ok, reason: res.reason, summary: res.summary };
    },
    counterPitchClub: (playerId: string): Pick<CounterplayActionResult, "ok" | "reason" | "summary"> => {
      const state = get().gameState;
      if (!state) return { ok: false, reason: "No active career." };
      const res = executeCounterPitchClub(state, playerId);
      if (res.ok) {
        set({ gameState: res.state });
        queueGameplayAutosave(res.state, set);
      }
      return { ok: res.ok, reason: res.reason, summary: res.summary };
    },
  };
}
