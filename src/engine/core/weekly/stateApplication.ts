import {
  applySemanticPlayerDevelopment,
  hasSemanticImprovement,
} from "../../players/development";
import {
  appendPlayerDevelopmentHistory,
  createPlayerDevelopmentHistoryEntry,
} from "../../world/developmentEnvironment";
import type { GameState, Player } from "../types";
import type { TickResult } from "./types";

type Clamp = (value: number, min: number, max: number) => number;
type AddToInjuryHistory = (
  player: Player,
  injury: TickResult["injuries"][number]["injury"],
) => Player["injuryHistory"];

// Form, injuries and match ratings can all change the same player on one tick.
// Copy the player on its first edit and keep the prior week's record untouched.
class WeeklyPlayerDraft {
  constructor(
    private readonly source: Record<string, Player>,
    readonly players = { ...source },
  ) {}

  edit(id: string): Player {
    if (this.players[id] === this.source[id]) {
      this.players[id] = { ...this.players[id] };
    }
    return this.players[id];
  }
}

export function applyWeeklyPlayerProgression(
  state: GameState,
  tickResult: Pick<TickResult, "playerDevelopment" | "breakthroughs" | "injurySetbacks">,
  _clamp: Clamp,
): Record<string, Player> {
  const updatedPlayers = { ...state.players };

  for (const dev of tickResult.playerDevelopment) {
    const player = updatedPlayers[dev.playerId];
    if (!player) continue;

    const realized = applySemanticPlayerDevelopment(player, dev);
    if (Object.keys(realized.result.changes).length === 0) continue;

    updatedPlayers[dev.playerId] = {
      ...realized.player,
      developmentHistory: dev.environment
        ? appendPlayerDevelopmentHistory(
            player.id,
            player.developmentHistory,
            createPlayerDevelopmentHistoryEntry(
              player.id,
              state.currentSeason,
              state.currentWeek,
              realized.result.abilityChange > 0 || hasSemanticImprovement(realized.result.changes)
                ? "routine-growth"
                : "decline",
              dev.environment,
            ),
          )
        : player.developmentHistory,
    };
  }

  for (const bt of tickResult.breakthroughs) {
    const player = updatedPlayers[bt.playerId];
    if (!player) continue;

    const realized = applySemanticPlayerDevelopment(player, bt);
    if (Object.keys(realized.result.changes).length === 0) continue;

    updatedPlayers[bt.playerId] = {
      ...realized.player,
      developmentHistory: bt.environment
        ? appendPlayerDevelopmentHistory(
            player.id,
            player.developmentHistory,
            createPlayerDevelopmentHistoryEntry(
              player.id,
              state.currentSeason,
              state.currentWeek,
              "breakthrough",
              bt.environment,
            ),
          )
        : player.developmentHistory,
    };
  }

  for (const setback of tickResult.injurySetbacks) {
    const player = updatedPlayers[setback.playerId];
    if (!player) continue;

    // A lasting setback uses the same CA scale as a routine decline event.
    const realized = applySemanticPlayerDevelopment(player, {
      changes: setback.changes,
      abilityChange: -1,
    });
    if (Object.keys(realized.result.changes).length === 0) continue;

    updatedPlayers[setback.playerId] = {
      ...realized.player,
      developmentHistory: setback.environment
        ? appendPlayerDevelopmentHistory(
            player.id,
            player.developmentHistory,
            createPlayerDevelopmentHistoryEntry(
              player.id,
              state.currentSeason,
              state.currentWeek,
              "injury-setback",
              setback.environment,
            ),
          )
        : player.developmentHistory,
    };
  }

  return updatedPlayers;
}

export function applyWeeklyFormAndAvailability(
  updatedPlayers: Record<string, Player>,
  tickResult: Pick<TickResult, "formMomentumUpdates" | "injuries">,
  clamp: Clamp,
  addToInjuryHistory: AddToInjuryHistory,
) {
  const draft = new WeeklyPlayerDraft(updatedPlayers);
  const newlyInjuredPlayerIds = applyAvailability(draft, tickResult, clamp, addToInjuryHistory);
  return { updatedPlayers: draft.players, newlyInjuredPlayerIds };
}

function applyAvailability(
  draft: WeeklyPlayerDraft,
  tickResult: Pick<TickResult, "formMomentumUpdates" | "injuries">,
  clamp: Clamp,
  addToInjuryHistory: AddToInjuryHistory,
): Set<string> {
  const nextPlayers = draft.players;

  for (const fmUpdate of tickResult.formMomentumUpdates) {
    const player = nextPlayers[fmUpdate.playerId];
    if (!player) continue;
    const form = clamp(Math.round(fmUpdate.form * 10) / 10, -3, 3);
    if (player.form === form && player.formMomentum === fmUpdate.formMomentum
      && player.formTrend === fmUpdate.formTrend && player.formLockWeeks === fmUpdate.formLockWeeks) continue;
    const target = draft.edit(fmUpdate.playerId);
    target.form = form;
    target.formMomentum = fmUpdate.formMomentum;
    target.formTrend = fmUpdate.formTrend;
    target.formLockWeeks = fmUpdate.formLockWeeks;
  }

  for (const id of Object.keys(nextPlayers)) {
    const player = nextPlayers[id];
    if (player.injured && player.injuryWeeksRemaining > 0) {
      const newRemaining = player.injuryWeeksRemaining - 1;
      const justRecovered = newRemaining === 0;
      const updatedCurrentInjury = player.currentInjury
        ? { ...player.currentInjury, weeksRemaining: newRemaining }
        : undefined;
      const updatedHistory = justRecovered && player.injuryHistory
        ? { ...player.injuryHistory, reinjuryWindowWeeksLeft: 4 }
        : player.injuryHistory;

      const target = draft.edit(id);
      target.injuryWeeksRemaining = newRemaining;
      target.injured = !justRecovered;
      target.currentInjury = justRecovered ? undefined : updatedCurrentInjury;
      target.injuryHistory = updatedHistory;
    } else if (!player.injured && player.injuryHistory && player.injuryHistory.reinjuryWindowWeeksLeft > 0) {
      draft.edit(id).injuryHistory = {
        ...player.injuryHistory,
        reinjuryWindowWeeksLeft: player.injuryHistory.reinjuryWindowWeeksLeft - 1,
      };
    }
  }

  const newlyInjuredPlayerIds = new Set<string>();
  for (const injuryResult of tickResult.injuries) {
    const player = nextPlayers[injuryResult.playerId];
    if (!player) continue;
    newlyInjuredPlayerIds.add(injuryResult.playerId);
    const history = addToInjuryHistory(player, injuryResult.injury);
    const target = draft.edit(injuryResult.playerId);
    target.injured = true;
    target.injuryWeeksRemaining = injuryResult.weeksOut;
    target.currentInjury = injuryResult.injury;
    target.injuryHistory = history;
  }

  return newlyInjuredPlayerIds;
}

export function applyWeeklyFixtureRatings(
  state: GameState,
  updatedPlayers: Record<string, Player>,
  fixturesPlayed: TickResult["fixturesPlayed"],
) {
  const draft = new WeeklyPlayerDraft(updatedPlayers);
  const updatedMatchRatings = applyRatings(draft, state, fixturesPlayed);
  return { updatedPlayers: draft.players, updatedMatchRatings };
}

function applyRatings(
  draft: WeeklyPlayerDraft,
  state: GameState,
  fixturesPlayed: TickResult["fixturesPlayed"],
): GameState["matchRatings"] {
  let updatedMatchRatings = state.matchRatings;

  for (const played of fixturesPlayed) {
    if (!played.playerRatings) continue;
    if (updatedMatchRatings === state.matchRatings) updatedMatchRatings = { ...state.matchRatings };
    updatedMatchRatings[played.id] = played.playerRatings;

    for (const [playerId, rating] of Object.entries(played.playerRatings)) {
      const player = draft.players[playerId];
      if (!player) continue;

      const newEntry = {
        fixtureId: played.id,
        week: state.currentWeek,
        season: state.currentSeason,
        rating: rating.rating,
      };
      const recent = player.recentMatchRatings?.slice(-5) ?? [];
      recent.push(newEntry);
      draft.edit(playerId).recentMatchRatings = recent;
    }
  }

  return updatedMatchRatings;
}

export function applyWeeklyPlayerResults(
  state: GameState,
  tickResult: Pick<TickResult, "playerDevelopment" | "breakthroughs" | "injurySetbacks" | "formMomentumUpdates" | "injuries" | "fixturesPlayed">,
  clamp: Clamp,
  addToInjuryHistory: AddToInjuryHistory,
) {
  const players = applyWeeklyPlayerProgression(state, tickResult, clamp);
  const draft = new WeeklyPlayerDraft(state.players, players);
  const newlyInjuredPlayerIds = applyAvailability(draft, tickResult, clamp, addToInjuryHistory);
  const updatedMatchRatings = applyRatings(draft, state, tickResult.fixturesPlayed);
  return { players, newlyInjuredPlayerIds, updatedMatchRatings };
}
