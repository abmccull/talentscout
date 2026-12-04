import type { CardEvent, MatchEvent, MatchPlayerStats, PlayerMatchRating } from "../core/types";
import type { RNG } from "../rng";
import type { ScoringEvent } from "./simulatedEvents";

export interface OfficialMatchSheet {
  ratings: Record<string, PlayerMatchRating>;
  scorers: ScoringEvent[];
  cards: CardEvent[];
  substitutions: Array<{ playerOutId: string; playerInId: string; minute: number }>;
}

type PassageEvent = Pick<MatchEvent, "minute" | "type" | "playerId" | "assistId" | "card" | "substituteId">;
const optionalActions = {
  keyPasses: "throughBall", crosses: "cross", dribbles: "dribble", tackles: "tackle",
  interceptions: "interception", aerialDuelsWon: "aerialDuel", saves: "save", errors: "error",
} as const satisfies Partial<Record<keyof MatchPlayerStats, MatchEvent["type"]>>;

/** Place highlights inside recorded appearances. Goals, shots, cards and changes always make the cut. */
export function officialPassages(sheet: OfficialMatchSheet, rng: RNG, count: number): PassageEvent[][] {
  const windows = Array.from({ length: count }, () => ({ required: [] as PassageEvent[], other: [] as PassageEvent[] }));
  const record = (event: PassageEvent, required = true) => {
    const index = Math.min(count - 1, Math.ceil(event.minute * count / 90) - 1);
    windows[Math.max(0, index)][required ? "required" : "other"].push(event);
  };
  for (const goal of sheet.scorers) {
    if (goal.assistId) record({ type: "assist", minute: goal.minute, playerId: goal.assistId });
    record({ type: "goal", ...goal });
  }
  for (const card of sheet.cards) record({ type: "card", minute: card.minute, playerId: card.playerId, card });
  for (const sub of sheet.substitutions) {
    record({ type: "substitution", minute: sub.minute, playerId: sub.playerOutId, substituteId: sub.playerInId });
  }
  const dismissed = new Set(sheet.cards.filter(card => card.type === "red").map(card => card.playerId));
  for (const rating of Object.values(sheet.ratings)) {
    const { playerId, stats } = rating;
    const entered = rating.enteredMinute ?? 0;
    const left = entered + (rating.minutesPlayed ?? 90);
    const last = left === 90 && !dismissed.has(playerId) ? 90 : left - 1;
    if (last <= entered) continue;
    const nextMinute = () => rng.nextInt(entered + 1, last);
    const openShots = (stats.shots ?? 0) - (stats.goals ?? 0);
    for (let i = 0; i < openShots; i++) record({ playerId, type: "shot", minute: nextMinute() });
    for (const [stat, type] of Object.entries(optionalActions)) {
      const total = stats[stat as keyof typeof optionalActions] ?? 0;
      for (let i = 0; i < total; i++) record({ playerId, type, minute: nextMinute() }, false);
    }
  }
  return windows.map(({ required, other }) => [
    ...rng.shuffle(other).slice(0, 3), ...required,
  ].sort((a, b) => a.minute - b.minute));
}
