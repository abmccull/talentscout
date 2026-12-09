import type { Player, Position, TacticalMatchup, Weather } from "../core/types";
import type { RNG } from "../rng";
import { chooseAssister, type MatchAppearance, type ScoringEvent } from "./simulatedEvents";

export const CAUSAL_FIXTURE_RULES = "causal.1";

export interface FixtureShotTotals {
  shots: number;
  saves: number;
  goalsConceded: number;
}

export interface NonScoringShot {
  minute: number;
  playerId: string;
  savedById?: string;
}

interface ChanceSide {
  active: Player[];
  shooters: Array<{ item: Player; weight: number }>;
  strength: number;
  creation: number;
  defending: number;
  keeper?: Player;
  keeping: number;
}

const SHOT_ROLE: Record<Position, number> = {
  GK: 0, CB: 0.15, LB: 0.3, RB: 0.3, CDM: 0.35, CM: 0.8,
  CAM: 1.55, LW: 2.1, RW: 2.1, ST: 4,
};
const WEATHER: Record<Weather, { tempo: number; advantage: number }> = {
  clear: { tempo: 1, advantage: 1 },
  cloudy: { tempo: 0.99, advantage: 1 },
  rain: { tempo: 0.96, advantage: 0.94 },
  heavyRain: { tempo: 0.90, advantage: 0.85 },
  snow: { tempo: 0.86, advantage: 0.74 },
  windy: { tempo: 0.93, advantage: 0.88 },
};

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

function firstMinuteOff(appearance: MatchAppearance): number {
  return appearance.left === 90 && !appearance.dismissed ? 91 : appearance.left;
}

/** Cache the side's football profile until a card or change alters who's playing. */
function timeline(team: readonly MatchAppearance[], positions: Readonly<Record<string, Position>>) {
  const transitions = new Set([1, 91]);
  for (const appearance of team) {
    transitions.add(Math.max(1, appearance.entered));
    transitions.add(firstMinuteOff(appearance));
  }
  const boundaries = [...transitions].sort((a, b) => a - b);
  let cursor = 0;
  let side: ChanceSide | undefined;
  return (minute: number): ChanceSide => {
    if (minute >= boundaries[cursor + 1]) {
      while (minute >= boundaries[cursor + 1]) cursor++;
      side = undefined;
    }
    if (side) return side;

    const active: Player[] = [];
    const shooters: ChanceSide["shooters"] = [];
    let strength = 0;
    let creation = 0;
    let defending = 0;
    let playerCount = 0;
    let keeper: Player | undefined;
    for (const appearance of team) {
      if (minute < appearance.entered || minute >= firstMinuteOff(appearance)) continue;
      const player = appearance.player;
      const position = positions[player.id] ?? player.position;
      const a = player.attributes;
      playerCount++;
      strength += player.currentAbility;
      if (position === "GK") {
        keeper ??= player;
        continue;
      }
      active.push(player);
      shooters.push({ item: player, weight: SHOT_ROLE[position] * (0.75 + (a?.offTheBall ?? 10) * 0.025) });
      creation += (a?.passing ?? 10) * 0.4 + (a?.vision ?? 10) * 0.35 + (a?.decisionMaking ?? 10) * 0.25;
      defending += (a?.defensiveAwareness ?? 10) * 0.45 + (a?.positioning ?? 10) * 0.35 + (a?.marking ?? 10) * 0.20;
    }
    const keep = keeper?.attributes;
    const outfieldCount = Math.max(1, active.length);
    side = {
      active, shooters, keeper,
      strength: playerCount ? strength / playerCount : 80,
      creation: active.length ? creation / outfieldCount : 10,
      defending: active.length ? defending / outfieldCount : 10,
      keeping: keeper
        ? (keep?.agility ?? 10) * 0.34 + (keep?.anticipation ?? 10) * 0.32
          + (keep?.positioning ?? 10) * 0.22 + (keep?.composure ?? 10) * 0.12
        : 2,
    };
    return side;
  };
}

/** Full and abstract fixtures share these chances. Only observations and tactical detail differ. */
export function simulateFixtureChances(
  rng: RNG,
  home: readonly MatchAppearance[],
  away: readonly MatchAppearance[],
  weather: Weather,
  positions: Readonly<Record<string, Position>> = {},
  tactics?: Pick<TacticalMatchup, "homeModifier" | "awayModifier">,
  recordOpenShot?: (shot: NonScoringShot) => void,
) {
  const homeScorers: ScoringEvent[] = [];
  const awayScorers: ScoringEvent[] = [];
  const playerTotals = new Map<string, FixtureShotTotals>();
  const totals = (player: Player): FixtureShotTotals => {
    let result = playerTotals.get(player.id);
    if (!result) {
      result = { shots: 0, saves: 0, goalsConceded: 0 };
      playerTotals.set(player.id, result);
    }
    return result;
  };
  const homeAt = timeline(home, positions);
  const awayAt = timeline(away, positions);
  const conditions = WEATHER[weather];
  const minutes = rng.fork("minutes");
  const homeChances = rng.fork("home-opportunities");
  const awayChances = rng.fork("away-opportunities");
  const homeFinish = rng.fork("home-conversion");
  const awayFinish = rng.fork("away-conversion");
  const homeShooter = rng.fork("home-shooter");
  const awayShooter = rng.fork("away-shooter");
  const homeAssists = rng.fork("home-assists");
  const awayAssists = rng.fork("away-assists");

  function chance(
    minute: number,
    attack: ChanceSide,
    opponent: ChanceSide,
    opportunity: number,
    finish: number,
    shooterRng: RNG,
    assistRng: RNG,
    scorers: ScoringEvent[],
    homeAdvantage: number,
    tacticalEdge: number,
  ) {
    const strengthEdge = clamp((attack.strength - opponent.strength) / 105, -0.75, 0.75);
    const creationEdge = clamp((attack.creation - opponent.defending) / 22, -0.3, 0.3);
    const outfieldEdge = clamp((attack.active.length - opponent.active.length) * 0.16, -0.65, 0.48);
    const odds = 0.375 * conditions.tempo * (1 + homeAdvantage
      + (strengthEdge * 0.40 + creationEdge * 0.48 + tacticalEdge) * conditions.advantage
      + outfieldEdge);
    if (!attack.shooters.length || opportunity >= clamp(odds, 0.06, 0.72)) return;
    const shooter = shooterRng.pickWeighted(attack.shooters);
    totals(shooter).shots++;
    const a = shooter.attributes;
    const technique = (a?.finishing ?? 10) * 0.65 + (a?.shooting ?? 10) * 0.25 + (a?.composure ?? 10) * 0.10;
    const look = strengthEdge * 0.035 + outfieldEdge * 0.09 + creationEdge * 0.04;
    const goalChance = clamp(0.106 + (technique - 10) * 0.006
      + (10 - opponent.keeping) * 0.005 + look, 0.025, 0.34);
    const onTargetChance = Math.max(goalChance, clamp(0.39 + ((a?.shooting ?? 10) - 10) * 0.008 + look, 0.18, 0.64));
    if (finish < goalChance) {
      const assistId = chooseAssister(assistRng, attack.active, shooter.id);
      scorers.push({ playerId: shooter.id, minute, ...(assistId && { assistId }) });
      if (opponent.keeper) totals(opponent.keeper).goalsConceded++;
    } else {
      const savingKeeper = finish < onTargetChance ? opponent.keeper : undefined;
      if (savingKeeper) totals(savingKeeper).saves++;
      recordOpenShot?.({ minute, playerId: shooter.id, savedById: savingKeeper?.id });
    }
  }

  // Both teams get one opportunity draw in each three-minute window. Fixed
  // chance and conversion draws let a skill or dismissal change that matchup,
  // without resampling the rest of the fixture.
  for (let window = 1; window <= 90; window += 3) {
    const minute = minutes.nextInt(window, window + 2);
    const homeSide = homeAt(minute);
    const awaySide = awayAt(minute);
    chance(minute, homeSide, awaySide, homeChances.next(), homeFinish.next(), homeShooter, homeAssists,
      homeScorers, 0.09, (tactics?.homeModifier ?? 0) * 0.45);
    chance(minute, awaySide, homeSide, awayChances.next(), awayFinish.next(), awayShooter, awayAssists,
      awayScorers, -0.025, (tactics?.awayModifier ?? 0) * 0.45);
  }
  return { homeScorers, awayScorers, playerTotals };
}
