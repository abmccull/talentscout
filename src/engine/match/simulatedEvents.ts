import type { CardEvent, Player, Position } from "../core/types";
import type { RNG } from "../rng";

export interface MatchAppearance {
  player: Player;
  started: boolean;
  entered: number;
  left: number;
  dismissed?: boolean;
  replaces?: string;
}

export function recordedSubstitutions(home: MatchAppearance[], away: MatchAppearance[]) {
  return [...home, ...away].flatMap(p => p.replaces ? [{
    playerOutId: p.replaces, playerInId: p.player.id, minute: p.entered,
  }] : []);
}

export interface ScoringEvent {
  playerId: string;
  minute: number;
  assistId?: string;
}

type PositionGroup = "gk" | "def" | "mid" | "att";

export function positionGroup(position: Player["position"]): PositionGroup {
  switch (position) {
    case "GK":
      return "gk";
    case "CB":
    case "LB":
    case "RB":
      return "def";
    case "CDM":
    case "CM":
    case "CAM":
      return "mid";
    case "LW":
    case "RW":
    case "ST":
    default:
      return "att";
  }
}

export function starter(player: Player): MatchAppearance {
  return { player, started: true, entered: 0, left: 90 };
}

/** The lineup is selected by the competition; this only plans bench changes. */
export function planAppearances(starters: Player[], bench: Player[], rng: RNG): MatchAppearance[] {
  const lineup = starters.map(starter);
  if (!bench.length) return lineup;
  const substitutes = rng.nextInt(1, Math.min(3, bench.length));
  for (const player of bench.slice(0, substitutes)) {
    const available = lineup.filter((p) => p.started && p.left === 90);
    const sameGroup = available.filter((p) => positionGroup(p.player.position) === positionGroup(player.position));
    const options = sameGroup.length ? sameGroup : available.filter((p) => p.player.position !== "GK" && player.position !== "GK");
    if (!options.length) continue;
    const outgoing = options.reduce((weakest, p) => p.player.currentAbility < weakest.player.currentAbility ? p : weakest);
    outgoing.left = rng.nextInt(58, 82);
    lineup.push({ player, started: false, entered: outgoing.left, left: 90, replaces: outgoing.player.id });
  }
  return lineup;
}

type SimCardReason = "recklessTackle" | "professionalFoul" | "dissent" | "timewasting" | "handball" | "violentConduct";

const SIM_YELLOW_REASONS: Array<{ item: SimCardReason; weight: number }> = [
  { item: "recklessTackle", weight: 40 },
  { item: "professionalFoul", weight: 25 },
  { item: "dissent", weight: 15 },
  { item: "timewasting", weight: 10 },
  { item: "handball", weight: 10 },
];

const SIM_RED_REASONS: Array<{ item: SimCardReason; weight: number }> = [
  { item: "violentConduct", weight: 30 },
  { item: "recklessTackle", weight: 30 },
  { item: "professionalFoul", weight: 25 },
  { item: "handball", weight: 10 },
  { item: "dissent", weight: 5 },
];

/** Apply cards inside actual appearances. A dismissed starter cannot be replaced. */
export function playDiscipline(rng: RNG, fixtureId: string, lineup: MatchAppearance[], cards: CardEvent[]): MatchAppearance[] {
  const sentOff = new Set<string>();
  const played: MatchAppearance[] = [];
  // Starters precede their scheduled replacements in planAppearances.
  for (const appearance of lineup) {
    if (appearance.replaces && sentOff.has(appearance.replaces)) continue;
    played.push(appearance);
    const player = appearance.player;
    // Base probability: ~3 yellows per match across ~22 players = ~14% per player
    let yellowProb = 0.14;
    let redProb = 0.002; // Per full appearance, before individual modifiers.

    // Temperament modifier
    const isTemperamental = player.personalityTraits?.includes("temperamental") ?? false;
    if (isTemperamental) {
      yellowProb *= 1.8;
      redProb *= 2.0;
    }

    // Defensive awareness: lower awareness = slightly higher card risk
    const defAwareness = player.attributes?.defensiveAwareness ?? 10;
    if (defAwareness < 8) {
      yellowProb *= 1 + (8 - defAwareness) * 0.05;
    }

    // Defensive positions get cards more often
    if (positionGroup(player.position) === "def" || player.position === "CDM") {
      yellowProb *= 1.3;
    }

    const exposure = (appearance.left - appearance.entered) / 90;
    const roll = rng.nextFloat(0, 1);
    if (roll >= (yellowProb + redProb) * exposure) continue;
    const minute = rng.nextInt(appearance.entered + 1, appearance.left);
    if (roll < redProb * exposure) {
      sentOff.add(player.id);
      appearance.left = minute;
      appearance.dismissed = true;
      cards.push({ type: "red", playerId: player.id, fixtureId, minute, reason: rng.pickWeighted(SIM_RED_REASONS) });
    } else {
      cards.push({ type: "yellow", playerId: player.id, fixtureId, minute, reason: rng.pickWeighted(SIM_YELLOW_REASONS) });
    }
  }
  return played;
}

export function onPitch(appearance: MatchAppearance, minute: number): boolean {
  return minute > appearance.entered && (minute < appearance.left || (minute === 90 && appearance.left === 90 && !appearance.dismissed));
}

/** Additional shot attempts count only during the player's actual spell on the pitch. */
export function recordedShots(rng: RNG, appearance: MatchAppearance, goals: number, otherAttempts: number): number {
  if (appearance.entered === 0 && appearance.left === 90 && !appearance.dismissed) return goals + otherAttempts;
  let shots = goals;
  for (let i = 0; i < otherAttempts; i++) {
    if (onPitch(appearance, rng.nextInt(1, 90))) shots++;
  }
  return shots;
}

const scoringWeight: Record<Position, number> = {
  ST: 4, LW: 2.2, RW: 2.2, CAM: 2.2, CM: 0.9, CDM: 0.35, LB: 0.35, RB: 0.35, CB: 0.22, GK: 0.05,
};
const assistWeight: Record<Position, number> = {
  GK: 0, CB: 0.25, LB: 1.3, RB: 1.3, CDM: 0.7, CM: 1.3, CAM: 2, LW: 2, RW: 2, ST: 0.9,
};

export function chooseAssister(rng: RNG, players: Player[], scorerId: string): string | undefined {
  const teammates = players.filter((p) => p.id !== scorerId && p.position !== "GK");
  if (!teammates.length || !rng.chance(0.75)) return undefined;
  return rng.pickWeighted(teammates.map((p) => ({
    item: p.id,
    weight: ((p.attributes?.passing ?? 10) * 0.45 + (p.attributes?.vision ?? 10) * 0.35
      + (p.attributes?.crossing ?? 10) * 0.20) * assistWeight[p.position],
  })));
}

export function playGoals(rng: RNG, team: MatchAppearance[], chances: number): ScoringEvent[] {
  const goals: ScoringEvent[] = [];
  const used = new Set<number>();
  for (let i = 0; i < chances && used.size < 90; i++) {
    let minute = rng.nextInt(1, 90);
    while (used.has(minute)) minute = minute % 90 + 1;
    used.add(minute);
    const available = team.filter((p) => onPitch(p, minute)).map((p) => p.player);
    if (!available.length) continue;
    const outfield = available.filter((p) => p.position !== "GK");
    const playerId = rng.pickWeighted((outfield.length ? outfield : available).map((p) => ({
      item: p.id,
      weight: ((p.attributes?.shooting ?? 10) * 0.4 + (p.attributes?.finishing ?? 10) * 0.6) * scoringWeight[p.position],
    })));
    const assistId = chooseAssister(rng, available, playerId);
    goals.push(assistId ? { playerId, minute, assistId } : { playerId, minute });
  }
  return goals.sort((a, b) => a.minute - b.minute);
}
