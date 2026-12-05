import type { GameState } from "../core/types";
import type { FollowUpQuestionId, FollowUpReading } from "./watchQuestionDefinitions";

// Older match, film and delegated receipts use different prefixes for the same football.
export const footballKey = (source: string) => source.replace(/^ordinary-visit\/\d+\/\d+\//,"").replace(/^(?:fixture|match):/,"");
export function returnSourceKey(read: FollowUpReading) {
  return footballKey(read.footballSourceId ?? read.sourceId);
}

export function questionReadings(state: GameState, playerId: string, question: FollowUpQuestionId): FollowUpReading[] {
  const history = state.followUpWatchHistory?.[playerId]?.[question] ?? [];
  const active = state.followUpQuestions?.[playerId];
  const old = active?.question === question ? [active.previous,active.latest] : [];
  const unique = new Map<string,FollowUpReading>();
  for (const read of [...history,...old]) if (read) unique.set(returnSourceKey(read),read);
  return [...unique.values()].sort((a,b) => a.season-b.season || a.week-b.week);
}