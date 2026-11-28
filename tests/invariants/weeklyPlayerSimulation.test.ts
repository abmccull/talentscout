import { describe, expect, expectTypeOf, it } from "vitest";

import * as gameLoop from "@/engine/core/gameLoop";
import type {
  BoardDirectiveEvaluationResult as GameLoopBoardDirectiveEvaluationResult,
  BreakthroughResult as GameLoopBreakthroughResult,
  FormMomentumUpdate as GameLoopFormMomentumUpdate,
  HistoricalWorldMatchState as GameLoopHistoricalWorldMatchState,
  InjuryResult as GameLoopInjuryResult,
  InjurySetbackResult as GameLoopInjurySetbackResult,
  NPCScoutWeekResult as GameLoopNPCScoutWeekResult,
  PlayerDevelopmentResult as GameLoopPlayerDevelopmentResult,
  SimulatedFixture as GameLoopSimulatedFixture,
  TickResult as GameLoopTickResult,
  Transfer as GameLoopTransfer,
} from "@/engine/core/gameLoop";
import type { Club, GameState, League, Player } from "@/engine/core/types";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import { createDevelopmentEnvironmentIndex } from "@/engine/world/developmentEnvironment";
import {
  createWeeklyPlayerRatingIndex,
  createWeeklyPlayerSimulationInputs,
  isFormMomentumUpdateNoOp,
  processFormMomentum,
  processInjuries,
  processPlayerDevelopment,
} from "@/engine/core/weekly/playerSimulation";
import type {
  BoardDirectiveEvaluationResult as WeeklyBoardDirectiveEvaluationResult,
  BreakthroughResult as WeeklyBreakthroughResult,
  FormMomentumUpdate as WeeklyFormMomentumUpdate,
  HistoricalWorldMatchState as WeeklyHistoricalWorldMatchState,
  InjuryResult as WeeklyInjuryResult,
  InjurySetbackResult as WeeklyInjurySetbackResult,
  NPCScoutWeekResult as WeeklyNPCScoutWeekResult,
  PlayerDevelopmentResult as WeeklyPlayerDevelopmentResult,
  SimulatedFixture as WeeklySimulatedFixture,
  TickResult as WeeklyTickResult,
  Transfer as WeeklyTransfer,
} from "@/engine/core/weekly/types";

function makeState(player: Player): GameState {
  const club = {
    id: "club",
    name: "Club",
    shortName: "CLB",
    leagueId: "league",
    reputation: 60,
    budget: 1_000_000,
    weeklyWageBudget: 100_000,
    scoutingBudget: 250_000,
    playerIds: [player.id],
    academyPlayerIds: [],
    youthAcademyRating: 12,
    scoutingPhilosophy: "academyFirst",
  } as unknown as Club;
  const league = {
    id: "league",
    name: "League",
    countryId: "england",
    level: 1,
    reputation: 60,
    clubIds: [club.id],
  } as unknown as League;

  return {
    currentSeason: 2,
    currentWeek: 8,
    difficulty: "normal",
    players: { [player.id]: player },
    unsignedYouth: {},
    clubs: { [club.id]: club },
    leagues: { [league.id]: league },
    fixtures: {},
    managerProfiles: {},
    matchRatings: {},
    activeLoans: [],
    worldConditionState: undefined,
  } as unknown as GameState;
}

describe("weekly player simulation extraction", () => {
  it("keeps gameLoop type exports identical to weekly type authority", () => {
    expectTypeOf<GameLoopTransfer>().toEqualTypeOf<WeeklyTransfer>();
    expectTypeOf<GameLoopPlayerDevelopmentResult>().toEqualTypeOf<WeeklyPlayerDevelopmentResult>();
    expectTypeOf<GameLoopInjuryResult>().toEqualTypeOf<WeeklyInjuryResult>();
    expectTypeOf<GameLoopBreakthroughResult>().toEqualTypeOf<WeeklyBreakthroughResult>();
    expectTypeOf<GameLoopInjurySetbackResult>().toEqualTypeOf<WeeklyInjurySetbackResult>();
    expectTypeOf<GameLoopSimulatedFixture>().toEqualTypeOf<WeeklySimulatedFixture>();
    expectTypeOf<GameLoopHistoricalWorldMatchState>().toEqualTypeOf<WeeklyHistoricalWorldMatchState>();
    expectTypeOf<GameLoopNPCScoutWeekResult>().toEqualTypeOf<WeeklyNPCScoutWeekResult>();
    expectTypeOf<GameLoopBoardDirectiveEvaluationResult>().toEqualTypeOf<WeeklyBoardDirectiveEvaluationResult>();
    expectTypeOf<GameLoopFormMomentumUpdate>().toEqualTypeOf<WeeklyFormMomentumUpdate>();
    expectTypeOf<GameLoopTickResult>().toEqualTypeOf<WeeklyTickResult>();
  });

  it("re-exports public helper functions from gameLoop without changing identity", () => {
    expect(gameLoop.createWeeklyPlayerRatingIndex).toBe(createWeeklyPlayerRatingIndex);
    expect(gameLoop.isFormMomentumUpdateNoOp).toBe(isFormMomentumUpdateNoOp);
  });

  it("shares roster order, first fixture ratings and actual participation across weekly passes", () => {
    const player = generatePlayer(new RNG("shared-weekly-inputs"), {
      position: "CM", ageRange: [19, 19], abilityRange: [108, 108], nationality: "English", clubId: "club",
    });
    const state = makeState(player);
    const fixtures = [
      { playerRatings: {
        alias: { playerId: player.id, rating: 7.1, started: true, minutesPlayed: 0 },
        starter: { playerId: "starter", rating: 6, started: true },
      } },
      { playerRatings: { alias: { playerId: "sub", rating: 4.8, started: false, minutesPlayed: 12 } } },
    ] as unknown as WeeklySimulatedFixture[];
    const inputs = createWeeklyPlayerSimulationInputs(state.players, fixtures);
    expect(inputs.players).toEqual(Object.values(state.players));
    expect(inputs.ratingsByPlayerId).toEqual(new Map([["alias", 7.1], ["starter", 6]]));
    expect(inputs.participants).toEqual(new Set(["starter", "sub"]));
    const a = new RNG("shared-injury-draws");
    const b = new RNG("shared-injury-draws");
    expect(processInjuries(state, a, fixtures, inputs)).toEqual(processInjuries(state, b, fixtures));
    expect(a.next()).toBe(b.next());
  });

  it.each([
    { prior: [6, 7, 7], current: 7, expected: "stable", momentum: 0 },
    { prior: [5, 7, 7, 7], current: 7, expected: "rising", momentum: 1 },
    { prior: [8, 8, 8, 8, 8, 8, 8], current: 8, expected: "rising", momentum: 3 },
    { prior: [4, 4, 5, 4, 4], current: 4.9, expected: "stable", momentum: 0 },
    { prior: [5, 4, 4, 4], current: 4.9, expected: "falling", momentum: 1 },
  ])("counts only the trailing six results for a $expected streak", ({ prior, current, expected, momentum }) => {
    const player = generatePlayer(new RNG("weekly-form-streaks"), {
      position: "CM", ageRange: [19, 19], abilityRange: [108, 108], nationality: "English", clubId: "club",
    });
    player.form = 0;
    player.formTrend = "stable";
    player.formMomentum = 0;
    player.formLockWeeks = 0;
    player.recentMatchRatings = prior.map((rating, week) => ({ fixtureId: String(week), week, season: 1, rating }));
    const state = makeState(player);
    const fixtures = [{ playerRatings: { [player.id]: { playerId: player.id, rating: current } } }] as unknown as WeeklySimulatedFixture[];
    const inputs = createWeeklyPlayerSimulationInputs(state.players, fixtures);
    const updates = processFormMomentum(state, fixtures, inputs);
    expect(updates).toEqual(processFormMomentum(state, fixtures));
    expect(updates[0]).toMatchObject({ formTrend: expected, formMomentum: momentum, formLockWeeks: momentum ? 2 : 0 });
  });

  it("keeps extracted RNG-driven development and injury phases deterministic", () => {
    const player = {
      ...generatePlayer(new RNG("weekly-player-simulation"), {
        position: "CM",
        ageRange: [19, 19],
        abilityRange: [108, 108],
        nationality: "English",
        clubId: "club",
      }),
      form: 1.2,
      morale: 8,
      injuryWeeksRemaining: 0,
      injured: false,
      attributes: {
        ...generatePlayer(new RNG("weekly-player-simulation-attrs"), {
          position: "CM",
          ageRange: [19, 19],
          abilityRange: [108, 108],
          nationality: "English",
          clubId: "club",
        }).attributes,
        injuryProneness: 18,
        professionalism: 16,
      },
    } as Player;
    const state = makeState(player);
    const environmentIndex = createDevelopmentEnvironmentIndex(state);

    const firstDevelopment = processPlayerDevelopment(
      state,
      new RNG("weekly-player-development"),
      environmentIndex,
    );
    const secondDevelopment = processPlayerDevelopment(
      state,
      new RNG("weekly-player-development"),
      environmentIndex,
    );
    const firstInjuries = processInjuries(
      state,
      new RNG("weekly-player-injuries"),
    );
    const secondInjuries = processInjuries(
      state,
      new RNG("weekly-player-injuries"),
    );

    expect(secondDevelopment).toEqual(firstDevelopment);
    expect(secondInjuries).toEqual(firstInjuries);
  });
});
