import type { Activity, GameState } from "../core/types";

export const FOLLOW_UP_CONDITIONS = {
  underPressure: "Against pressure",
  withoutBall: "Away from the ball",
  repeatEffort: "During a repeated effort",
  open: "In another passage",
} satisfies Record<NonNullable<Activity["eyeTestFollowUp"]>["condition"], string>;

export function findEyeTestSourceMark(state: GameState, playerId: string, markId: string) {
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    const mark = entry.eyeTestMarks?.find(item => item.id === markId && item.playerId === playerId && !item.contextual);
    if (mark) return { entry, mark };
  }
}
