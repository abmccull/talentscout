import type { CardEvent, MatchEvent, MatchPhase, MatchPlayerStats, PlayerMatchRating } from "../core/types";
import { describeRolePassage } from "./rolePassages";
import { describeFieldworkIncident } from "../fieldwork/incidents";
import type { RNG } from "../rng";
import type { ScoringEvent } from "./simulatedEvents";
import { REASON_DESCRIPTIONS } from "./discipline";
import type { NonScoringShot } from "./causalFixture";

export interface OfficialMatchSheet {
  ratings: Record<string, PlayerMatchRating>;
  scorers: ScoringEvent[];
  cards: CardEvent[];
  substitutions: Array<{ playerOutId: string; playerInId: string; minute: number }>;
  openShots?: readonly NonScoringShot[];
}

type PassageEvent = Pick<MatchEvent, "minute" | "type" | "playerId" | "assistId" | "card" | "substituteId" | "rolePassage">;
const optionalActions = {
  keyPasses: "throughBall", crosses: "cross", dribbles: "dribble", tackles: "tackle",
  interceptions: "interception", aerialDuelsWon: "aerialDuel", saves: "save", errors: "error",
} as const satisfies Partial<Record<keyof MatchPlayerStats, MatchEvent["type"]>>;

const observedActions: Partial<Record<MatchEvent["type"], string>> = {
  assist: "sets up the goal", shot: "gets a shot away without scoring",
  throughBall: "creates a shooting opportunity with a pass", cross: "sends in a cross",
  dribble: "carries the ball past an opponent", tackle: "makes a tackle",
  interception: "intercepts the pass", aerialDuel: "wins the aerial duel",
  save: "makes a save", error: "makes an error", positioning: "moves into a supporting position",
};

/** A sheet can identify a scorer without recording the foot, shot placement or keeper's reaction. */
export function describeOfficialEvent(event: PassageEvent, playerName: (id: string) => string | undefined): string {
  const actor = playerName(event.playerId) ?? "An unidentified player";
  let action: string;
  if (event.rolePassage?.fieldwork) {
    return `${event.minute}′ ${describeFieldworkIncident(event.rolePassage.fieldwork, "wide")}`;
  }
  if (event.rolePassage) {
    action = `${actor} ${describeRolePassage(event.rolePassage)}`;
  } else if (event.type === "goal") {
    const provider = event.assistId && playerName(event.assistId);
    action = provider ? `${actor} scores, assisted by ${provider}` : `${actor} scores`;
  } else if (event.card) {
    action = `${actor} receives a ${event.card.type} card for ${REASON_DESCRIPTIONS[event.card.reason]}`;
  } else if (event.substituteId) {
    const replacement = playerName(event.substituteId) ?? "A substitute";
    action = `${replacement} replaces ${actor}`;
  } else {
    action = `${actor} ${observedActions[event.type] ?? "is involved in play"}`;
  }
  return `${event.minute}' — ${action}.`;
}

export function hasOfficialFocusEvidence(phase: MatchPhase, playerId: string): boolean {
  if (phase.endMinute === undefined) return true;
  if (!phase.involvedPlayerIds.includes(playerId)) return false;
  const personal = phase.events.filter(e => e.playerId === playerId || e.substituteId === playerId);
  // Other named participants were visible supporting players. A substitution or card in isolation only identifies the actor.
  return !personal.length || personal.some(e => e.playerId === playerId && e.attributesRevealed.length > 0);
}

export function passageClock(phase: Pick<MatchPhase, "minute" | "endMinute">): string {
  return phase.endMinute === undefined ? `${phase.minute}′` : `${phase.minute}–${phase.endMinute}′`;
}

/** Place highlights inside recorded appearances. Goals, shots, cards and changes always make the cut. */
export function officialPassages(sheet: OfficialMatchSheet, rng: RNG, count: number): PassageEvent[][] {
  const windows = Array.from({ length: count }, () => ({ required: [] as PassageEvent[], other: [] as PassageEvent[] }));
  const record = (event: PassageEvent, required = true) => {
    const index = Math.min(count - 1, Math.ceil(event.minute * count / 90) - 1);
    windows[Math.max(0, index)][required ? "required" : "other"].push(event);
  };
  const recordGoals = () => {
    for (const goal of sheet.scorers) {
      if (goal.assistId) record({ type: "assist", minute: goal.minute, playerId: goal.assistId });
      record({ type: "goal", ...goal });
    }
  };
  if (!sheet.openShots) recordGoals();
  for (const card of sheet.cards) record({ type: "card", minute: card.minute, playerId: card.playerId, card });
  for (const sub of sheet.substitutions) {
    record({ type: "substitution", minute: sub.minute, playerId: sub.playerOutId, substituteId: sub.playerInId });
  }
  if (sheet.openShots) {
    recordGoals();
    for (const { minute, playerId, savedById } of sheet.openShots) {
      record({ type: "shot", minute, playerId });
      if (savedById) record({ type: "save", minute, playerId: savedById });
    }
  }
  const dismissed = new Set(sheet.cards.filter(card => card.type === "red").map(card => card.playerId));
  for (const rating of Object.values(sheet.ratings)) {
    const { playerId, stats } = rating;
    const entered = rating.enteredMinute ?? 0;
    const left = entered + (rating.minutesPlayed ?? 90);
    const last = left === 90 && !dismissed.has(playerId) ? 90 : left - 1;
    if (last <= entered) continue;
    if (rating.rolePassage && rating.rolePassage.minute > entered && rating.rolePassage.minute <= last) {
      record({ playerId, type: "positioning", minute: rating.rolePassage.minute, rolePassage: rating.rolePassage });
    }
    if (rating.fieldworkPassage?.fieldwork && rating.fieldworkPassage.minute > entered && rating.fieldworkPassage.minute <= last) {
      record({ playerId, type: "positioning", minute: rating.fieldworkPassage.minute, rolePassage: rating.fieldworkPassage });
    }
    const nextMinute = () => rng.nextInt(entered + 1, last);
    if (!sheet.openShots) {
      const openShots = (stats.shots ?? 0) - (stats.goals ?? 0);
      for (let i = 0; i < openShots; i++) record({ playerId, type: "shot", minute: nextMinute() });
    }
    for (const [stat, type] of Object.entries(optionalActions)) {
      if (sheet.openShots && type === "save") continue;
      const total = stats[stat as keyof typeof optionalActions] ?? 0;
      for (let i = 0; i < total; i++) record({ playerId, type, minute: nextMinute() }, false);
    }
  }
  return windows.map(({ required, other }) => [
    ...rng.shuffle(other).slice(0, 3), ...required,
  ].sort((a, b) => a.minute - b.minute));
}
