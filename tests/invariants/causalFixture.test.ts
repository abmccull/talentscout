import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { resolveOfficialFixture } from "@/engine/core/gameLoop";
import type { Club, Fixture, GameState, League, Player, Position, Weather } from "@/engine/core/types";
import { CAUSAL_FIXTURE_RULES, simulateFixtureChances } from "@/engine/match/causalFixture";
import { starter } from "@/engine/match/simulatedEvents";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import { simulateAbstractCompetitionWeek } from "@/engine/world/abstractCompetition";
import { useGameStore } from "@/stores/gameStore";
import { packRatingState, unpackRatingState } from "../../electron/save-rating-codec";

function player(id: string, position: Position, clubId: string): Player {
  return {
    ...generatePlayer(new RNG(id), { ageRange: [25, 25], abilityRange: [120, 120], nationality: "English", position, clubId }),
    id,
  };
}

const positions = ["GK", "LB", "CB", "CB", "RB", "CDM", "CM", "CAM", "LW", "ST", "RW"] as const;
const home = positions.map((position, i) => player("home-" + i, position, "home"));
const away = positions.map((position, i) => player("away-" + i, position, "away"));

const suiteFixture: Fixture = {
  id: "causal-fixture", leagueId: "division", season: 1, week: 1, homeClubId: "home", awayClubId: "away",
  weather: "clear", played: false,
};

const clubs = Object.fromEntries([home, away].map((team) => {
  const id = team[0].clubId;
  return [id, { id, leagueId: "division", name: id, shortName: id, reputation: 55, playerIds: team.map(p => p.id) } as Club];
}));
const players = Object.fromEntries([...home, ...away].map(p => [p.id, p]));
const league: League = {
  id: "division", name: "Test Division", shortName: "Division", country: "England", tier: 1,
  clubIds: ["home", "away"], season: 1, coverageTier: "abstract",
};

function withSkills(p: Player, skills: Partial<Player["attributes"]>): Player {
  return { ...p, attributes: { ...p.attributes, ...skills } };
}

function match(rng: RNG, homeLineup = home.map(starter), awayLineup = away.map(starter), weather: Weather = "clear") {
  return simulateFixtureChances(rng, homeLineup, awayLineup, weather);
}

describe("shared causal fixture model", () => {
  it("changes goal conversion for a better finisher at fixed ability, football and opportunities", () => {
    const finisher = home[9];
    const team = (value: number) => home.map(p => starter(p.id === finisher.id
      ? withSkills(finisher, { shooting: value, finishing: value })
      : p));
    const weaker = team(1);
    const stronger = team(20);
    let goalsGained = 0;

    for (let index = 0; index < 192; index++) {
      const key = "finishing-" + index;
      const low = match(new RNG(key), weaker);
      const high = match(new RNG(key), stronger);
      expect(high.playerTotals.get(finisher.id)?.shots).toBe(low.playerTotals.get(finisher.id)?.shots);
      expect(high.awayScorers).toEqual(low.awayScorers);
      expect(high.homeScorers.length).toBeGreaterThanOrEqual(low.homeScorers.length);
      goalsGained += high.homeScorers.length - low.homeScorers.length;
    }
    expect(goalsGained).toBeGreaterThan(35);
  });

  it("turns some existing goals into saves when only the goalkeeper improves", () => {
    const keeper = away[0];
    const team = (value: number) => away.map(p => starter(p.id === keeper.id
      ? withSkills(keeper, { agility: value, anticipation: value, positioning: value, composure: value })
      : p));
    const weaker = team(1);
    const stronger = team(20);
    let avoided = 0;

    for (let index = 0; index < 192; index++) {
      const key = "keeper-" + index;
      const low = match(new RNG(key), undefined, weaker);
      const high = match(new RNG(key), undefined, stronger);
      const teamShots = (result: ReturnType<typeof match>) => home.reduce((sum, p) => sum + (result.playerTotals.get(p.id)?.shots ?? 0), 0);
      const lowSaves = low.playerTotals.get(keeper.id)?.saves ?? 0;
      const highSaves = high.playerTotals.get(keeper.id)?.saves ?? 0;
      expect(teamShots(high)).toBe(teamShots(low));
      expect(high.homeScorers.length).toBeLessThanOrEqual(low.homeScorers.length);
      expect(highSaves + high.homeScorers.length).toBe(lowSaves + low.homeScorers.length);
      avoided += low.homeScorers.length - high.homeScorers.length;
    }
    expect(avoided).toBeGreaterThan(90);
  });

  it("keeps the goal covered when an identical replacement enters", () => {
    const minute = 76;
    const keeper = away[0];
    const replacement = { ...keeper, id: "replacement-keeper" };
    const intact = away.map(starter);
    const withSubstitution = [
      { ...intact[0], left: minute }, ...intact.slice(1),
      { player: replacement, started: false, entered: minute, left: 90, replaces: keeper.id },
    ];

    for (let index = 0; index < 96; index++) {
      const seed = "keeper-substitution-" + index;
      const full = match(new RNG(seed), undefined, intact);
      const changed = match(new RNG(seed), undefined, withSubstitution);
      expect(changed.homeScorers).toEqual(full.homeScorers);
      expect(changed.awayScorers).toEqual(full.awayScorers);
      for (const stat of ["saves", "goalsConceded"] as const) {
        expect((changed.playerTotals.get(keeper.id)?.[stat] ?? 0) + (changed.playerTotals.get(replacement.id)?.[stat] ?? 0))
          .toBe(full.playerTotals.get(keeper.id)?.[stat] ?? 0);
      }
    }
  });

  it("applies a dismissal prospectively and never credits the dismissed player after the card", () => {
    const cardMinute = 30;
    const dismissal = away[5];
    const intact = away.map(starter);
    const shorter = intact.map(p => p.player.id === dismissal.id ? { ...p, left: cardMinute, dismissed: true } : p);
    let homeGain = 0;
    let awayLoss = 0;
    for (let index = 0; index < 192; index++) {
      const key = "dismissal-" + index;
      const full = match(new RNG(key), undefined, intact);
      const reduced = match(new RNG(key), undefined, shorter);
      expect(reduced.homeScorers.filter(g => g.minute < cardMinute)).toEqual(full.homeScorers.filter(g => g.minute < cardMinute));
      expect(reduced.awayScorers.filter(g => g.minute < cardMinute)).toEqual(full.awayScorers.filter(g => g.minute < cardMinute));
      expect(reduced.awayScorers.filter(g => g.minute >= cardMinute && (g.playerId === dismissal.id || g.assistId === dismissal.id))).toEqual([]);
      homeGain += reduced.homeScorers.length - full.homeScorers.length;
      awayLoss += full.awayScorers.length - reduced.awayScorers.length;
    }
    expect(homeGain).toBeGreaterThan(25);
    expect(awayLoss).toBeGreaterThan(25);
  });

  it("applies weather and records canonical shots in the abstract competition path", () => {
    const input = { season: 1, week: 1, clubs, players, leagues: { division: league } } as const;
    const base = simulateAbstractCompetitionWeek({ ...input, worldSeed: "schedule" }).fixturesPlayed[0];
    const fixture = { ...suiteFixture, homeClubId: base.homeClubId, awayClubId: base.awayClubId };
    let clearGoals = 0;
    let snowGoals = 0;
    for (let index = 0; index < 96; index++) {
      const play = (weather: Weather) => simulateAbstractCompetitionWeek({
        ...input, worldSeed: "abstract-weather-" + index, fixtures: { [fixture.id]: { ...fixture, weather } },
      }).fixturesPlayed[0];
      const clear = play("clear");
      const snow = play("snow");
      expect(snow.resolutionRules).toBe(CAUSAL_FIXTURE_RULES);
      expect(snow.playerRatings).toEqual(play("snow").playerRatings);
      for (const row of Object.values(snow.playerRatings)) {
        expect(row.stats.shots).toBeGreaterThanOrEqual(row.stats.goals ?? 0);
      }
      clearGoals += clear.homeGoals + clear.awayGoals;
      snowGoals += snow.homeGoals + snow.awayGoals;
    }
    expect(snowGoals).toBeLessThan(clearGoals);
  });

  it("retains an opened legacy sheet and uses the causal sheet through a modern watch resume", () => {
    const fixture = suiteFixture;
    const state = {
      seed: "compatible-watch", currentSeason: 1, currentWeek: 1, clubs, players,
      fixtures: { [fixture.id]: fixture }, leagues: { division: league }, managerProfiles: {},
      scout: { primarySpecialization: "firstTeam" },
      schedule: { activities: [] }, finances: undefined,
      playedFixtures: [], observations: {}, watchlist: [],
    } as unknown as GameState;

    const legacyState: GameState = {
      ...state, activeFixtureWatch: { fixtureId: fixture.id, currentPhase: 0, focusSelections: [], commentaryOnly: true },
    };
    const legacy = resolveOfficialFixture(legacyState, fixture);
    expect(legacy.resolutionRules).toBeUndefined();
    const modern = resolveOfficialFixture(state, fixture);
    expect(modern.resolutionRules).toBe(CAUSAL_FIXTURE_RULES);
    expect(legacy.scorers).not.toEqual(modern.scorers);

    const game = useGameStore;
    game.setState({ gameState: legacyState, activeMatch: null });
    game.getState().startMatch(fixture.id);
    expect(game.getState().activeMatch?.officialResult).toEqual(legacy);
    expect(game.getState().gameState?.activeFixtureWatch?.resolutionRules).toBeUndefined();

    game.setState({ gameState: state, activeMatch: null });
    game.getState().startMatch(fixture.id);
    expect(game.getState().activeMatch?.officialResult).toEqual(modern);
    const phases = game.getState().activeMatch?.phases;
    const saved = packRatingState(game.getState().gameState!);
    const persisted = unpackRatingState(JSON.parse(JSON.stringify(saved))) as GameState;
    expect(persisted.activeFixtureWatch?.resolutionRules).toBe(CAUSAL_FIXTURE_RULES);
    game.setState({ gameState: persisted, activeMatch: null });
    game.getState().startMatch(fixture.id);
    expect(game.getState().activeMatch?.officialResult).toEqual(modern);
    expect(game.getState().activeMatch?.phases).toEqual(phases);
  });
});
