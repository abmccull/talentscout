import type { GameState, Observation, Position } from "@/engine/core/types";
import { createWeekSchedule } from "@/engine/core/calendar";
import { describeRolePassage } from "@/engine/match/rolePassages";
import { recordFollowUpReading } from "@/engine/observation/followUpQuestions";
import { trialRoleQuestion } from "@/engine/observation/trialRoleQuestions";

/** Controlled firsthand action. Keep the action and its return receipt on the same physical game. */
export function fileRoleReturn(state: GameState, playerId: string, position: Position, matchId: string, completed = true): GameState {
  const question = trialRoleQuestion(position);
  const opened = { season: state.currentSeason, week: state.currentWeek };
  const rolePassage = { minute: 27, route: 0 as const, position, completed };
  const watch: Observation = { id: matchId + "/" + playerId, playerId, scoutId: state.scout.id, context: "liveMatch",
    matchId, watchSourceId: "fixture:" + matchId, ...opened, rolePassage, attributeReadings: [], flaggedMoments: [], notes: [] };
  const commissioned: GameState = { ...state, schedule: state.schedule ?? createWeekSchedule(state.currentWeek, state.currentSeason),
    observations: { ...state.observations, [watch.id]: watch },
    followUpQuestions: { ...state.followUpQuestions, [playerId]: { question, opened } } };
  return recordFollowUpReading(commissioned, playerId, question, {
    ...opened, sourceId: watch.watchSourceId!, footballSourceId: matchId, observer: "You", place: "County ground",
    evidenceId: watch.id, direction: completed ? "supports" : "concerns", detail: describeRolePassage(rolePassage),
  });
}
