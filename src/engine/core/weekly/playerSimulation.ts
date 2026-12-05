import type { RNG } from "../../rng/index";
import {
  computeSemanticBreakthrough,
  computeSemanticPlayerDevelopment,
} from "../../players/development";
import { getDifficultyModifiers } from "../difficulty";
import { preparePlayerDevelopmentEnvironment } from "../../world/developmentEnvironment";
import type { DevelopmentEnvironmentIndex } from "../../world/developmentEnvironment";
import type {
  AttributeDeltas,
  GameState,
  InboxMessage,
  Injury,
  InjuryHistory,
  InjurySeverity,
  InjuryType,
  PhysicalAttribute,
  Player,
} from "../types";
import type {
  BreakthroughResult,
  FormMomentumUpdate,
  InjuryResult,
  InjurySetbackResult,
  PlayerDevelopmentResult,
  SimulatedFixture,
} from "./types";

const SERIOUS_INJURY_THRESHOLD = 4;
const BASE_INJURY_PROBABILITY = 0.0065;

/** Injury type distribution weights: muscle 40%, knock 25%, ligament 15%, fatigue 10%, fracture 7%, concussion 3%. */
const INJURY_TYPE_WEIGHTS: { item: InjuryType; weight: number }[] = [
  { item: "muscle", weight: 40 },
  { item: "knock", weight: 25 },
  { item: "ligament", weight: 15 },
  { item: "fatigue", weight: 10 },
  { item: "fracture", weight: 7 },
  { item: "concussion", weight: 3 },
];

/** Recovery time ranges (weeks) per injury type: [min, max]. */
const RECOVERY_RANGES: Record<InjuryType, [number, number]> = {
  knock: [1, 2],
  muscle: [2, 6],
  fatigue: [1, 3],
  ligament: [4, 12],
  fracture: [6, 16],
  concussion: [2, 4],
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function generateId(prefix: string, rng: RNG): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let index = 0; index < 12; index += 1) {
    id += chars[rng.nextInt(0, chars.length - 1)];
  }
  return `${prefix}_${id}`;
}

function computeFormMomentum(
  player: Player,
  currentRating: number | undefined,
): FormMomentumUpdate {
  const currentMomentum = player.formMomentum ?? 0;
  const currentTrend = player.formTrend ?? "stable";
  const currentLock = player.formLockWeeks ?? 0;

  if (currentRating === undefined || player.injured) {
    const decayedMomentum = Math.max(0, currentMomentum - 1);
    const decayedLock = Math.max(0, currentLock - 1);
    const trend: "rising" | "stable" | "falling" =
      decayedMomentum === 0 ? "stable" : currentTrend;

    return {
      playerId: player.id,
      formMomentum: decayedMomentum,
      formTrend: trend,
      formLockWeeks: decayedLock,
      form: player.form,
    };
  }

  const ratingTrend = currentRating >= 7 ? "rising" : currentRating < 5 ? "falling" : undefined;

  let newMomentum: number;
  let newTrend: "rising" | "stable" | "falling";
  let newLock: number;
  let newForm: number;

  if (ratingTrend && (currentTrend === ratingTrend || currentTrend === "stable")) {
    let streak = 1;
    const history = player.recentMatchRatings;
    for (let i = (history?.length ?? 0) - 1; i >= 0 && streak < 6; i--) {
      const prior = history[i].rating;
      if (!(ratingTrend === "rising" ? prior >= 7 : prior < 5)) break;
      streak++;
    }
    if (streak >= 4) {
      newMomentum = streak - 3;
      newTrend = ratingTrend;
      newLock = currentTrend === ratingTrend ? Math.max(0, currentLock - 1) : 2;
    } else {
      newMomentum = 0;
      newTrend = "stable";
      newLock = Math.max(0, currentLock - 1);
    }
  } else if (currentLock > 0) {
    newMomentum = currentMomentum;
    newTrend = currentTrend;
    newLock = currentLock - 1;
  } else {
    newMomentum = Math.max(0, currentMomentum - 1);
    newTrend = newMomentum > 0 ? currentTrend : "stable";
    newLock = 0;
  }

  const rawForm = ((currentRating - 5.5) / 4.5) * 3;

  if (newLock > 0 || currentLock > 0) {
    newForm = player.form;
  } else {
    newForm = Math.round((player.form * 0.4 + rawForm * 0.6) * 10) / 10;
    newForm = Math.min(3, Math.max(-3, newForm));
  }

  return {
    playerId: player.id,
    formMomentum: newMomentum,
    formTrend: newTrend,
    formLockWeeks: newLock,
    form: newForm,
  };
}

export function isFormMomentumUpdateNoOp(
  player: Player,
  update: FormMomentumUpdate,
): boolean {
  const appliedForm = clamp(Math.round(update.form * 10) / 10, -3, 3);
  return player.form === appliedForm
    && player.formMomentum === update.formMomentum
    && player.formTrend === update.formTrend
    && player.formLockWeeks === update.formLockWeeks;
}

interface WeeklyPlayerSimulationInputs {
  players: readonly Player[];
  ratingsByPlayerId: ReadonlyMap<string, number>;
  participants: ReadonlySet<string>;
}

function indexWeeklyFixturePlayers(
  weekFixtures: readonly SimulatedFixture[],
  ratingsByPlayerId?: Map<string, number>,
  participants?: Set<string>,
): void {
  for (const fixture of weekFixtures) {
    const ratings = fixture.playerRatings;
    if (!ratings) continue;
    for (const playerId of Object.keys(ratings)) {
      const rating = ratings[playerId];
      if (ratingsByPlayerId && !ratingsByPlayerId.has(playerId)) {
        ratingsByPlayerId.set(playerId, rating.rating);
      }
      if (participants && (rating.minutesPlayed ?? (rating.started ? 90 : 0)) > 0) {
        participants.add(rating.playerId);
      }
    }
  }
}

export function createWeeklyPlayerRatingIndex(weekFixtures: readonly SimulatedFixture[]): ReadonlyMap<string, number> {
  const ratingsByPlayerId = new Map<string, number>();
  indexWeeklyFixturePlayers(weekFixtures, ratingsByPlayerId);
  return ratingsByPlayerId;
}

export function createWeeklyPlayerSimulationInputs(
  roster: GameState["players"],
  fixtures: readonly SimulatedFixture[],
): WeeklyPlayerSimulationInputs {
  const ratingsByPlayerId = new Map<string, number>();
  const participants = new Set<string>();
  indexWeeklyFixturePlayers(fixtures, ratingsByPlayerId, participants);
  // Save encoders may change record key order. Keep player draws attached to the same players.
  const players = Object.values(roster).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { players, ratingsByPlayerId, participants };
}

export function processFormMomentum(
  state: GameState,
  weekFixtures: SimulatedFixture[],
  inputs?: WeeklyPlayerSimulationInputs,
): FormMomentumUpdate[] {
  const results: FormMomentumUpdate[] = [];
  const ratingsByPlayerId = inputs?.ratingsByPlayerId ?? createWeeklyPlayerRatingIndex(weekFixtures);

  for (const player of inputs?.players ?? Object.values(state.players)) {
    const update = computeFormMomentum(
      player,
      ratingsByPlayerId.get(player.id),
    );
    if (!isFormMomentumUpdateNoOp(player, update)) {
      results.push(update);
    }
  }

  return results;
}

export function computeInjurySetback(
  player: Player,
  originalDuration: number,
  rng: RNG,
): InjurySetbackResult | null {
  if (originalDuration <= SERIOUS_INJURY_THRESHOLD) return null;

  const changes: AttributeDeltas = {};
  const physicalCandidates: PhysicalAttribute[] = ["pace", "stamina", "agility"];
  const shuffled = rng.shuffle(physicalCandidates);
  const count = rng.nextInt(1, 2);
  const selected = shuffled.slice(0, count);

  for (const attr of selected) {
    if (player.attributes[attr] > 1) {
      changes[attr] = -1;
    }
  }

  if (Object.keys(changes).length === 0) return null;

  return { playerId: player.id, changes };
}

function generateBreakthroughMessage(
  player: Player,
  breakthrough: BreakthroughResult,
  state: GameState,
): InboxMessage {
  const attrNames = breakthrough.improvedAttributes
    .map((attribute) => attribute.replace(/([A-Z])/g, " $1").toLowerCase().trim())
    .join(" and ");

  return {
    id: `breakthrough_${state.currentSeason}_${state.currentWeek}_${player.id}`,
    week: state.currentWeek,
    season: state.currentSeason,
    type: "news",
    title: `Development Breakthrough: ${player.firstName} ${player.lastName}`,
    body: `${player.firstName} ${player.lastName} has shown remarkable improvement! Their ${attrNames} ${breakthrough.improvedAttributes.length > 1 ? "have" : "has"} significantly improved.`,
    read: false,
    actionRequired: false,
    relatedId: player.id,
  };
}

function weeklyDevelopmentEnvironment(state: GameState, player: Player, index: DevelopmentEnvironmentIndex) {
  let prepared: ReturnType<typeof preparePlayerDevelopmentEnvironment> | undefined;
  return () => prepared ??= preparePlayerDevelopmentEnvironment(state, player, { index });
}

export function processPlayerDevelopment(
  state: GameState,
  rng: RNG,
  environmentIndex: DevelopmentEnvironmentIndex,
  players: readonly Player[] = Object.values(state.players),
): {
  development: PlayerDevelopmentResult[];
  unsignedYouthDevelopment: PlayerDevelopmentResult[];
  breakthroughs: BreakthroughResult[];
  breakthroughMessages: InboxMessage[];
} {
  const development: PlayerDevelopmentResult[] = [];
  const unsignedYouthDevelopment: PlayerDevelopmentResult[] = [];
  const breakthroughs: BreakthroughResult[] = [];
  const breakthroughMessages: InboxMessage[] = [];
  const followed = new Set([
    ...(state.watchlist ?? []),
    ...Object.values(state.observations ?? {}).map((observation) => observation.playerId),
    ...Object.values(state.reports ?? {}).map((report) => report.playerId),
    ...(state.alumniRecords ?? []).map((alumnus) => alumnus.playerId),
  ]);
  const devRateMod = getDifficultyModifiers(state.difficulty).developmentRate;

  for (const player of players) {
    if (player.injured || player.injuryWeeksRemaining > 0) continue;

    const getEnvironment = weeklyDevelopmentEnvironment(state, player, environmentIndex);
    const result = computeSemanticPlayerDevelopment(
      player, rng, devRateMod, () => getEnvironment().mechanics,
    );

    const hasChanges =
      Object.keys(result.changes).length > 0 || result.abilityChange !== 0;

    const projection = hasChanges ? getEnvironment().project() : undefined;
    if (projection) development.push({ ...result, environment: projection });

    const semanticBreakthrough = computeSemanticBreakthrough(
      player,
      rng,
      () => getEnvironment().mechanics.breakthroughMultiplier,
      hasChanges ? result : undefined,
    );
    if (semanticBreakthrough) {
      const breakthrough: BreakthroughResult = {
        ...semanticBreakthrough,
        environment: projection ?? getEnvironment().project(),
      };
      breakthroughs.push(breakthrough);
      if (breakthroughMessages.length < 3 && (followed.has(player.id) || player.clubId === state.scout.currentClubId)) {
        breakthroughMessages.push(generateBreakthroughMessage(player, breakthrough, state));
      }
    }
  }

  for (const youth of Object.values(state.unsignedYouth)) {
    if (youth.placed || youth.retired) continue;
    if (youth.player.injured || youth.player.injuryWeeksRemaining > 0) continue;
    const getEnvironment = weeklyDevelopmentEnvironment(state, youth.player, environmentIndex);
    const result = computeSemanticPlayerDevelopment(
      youth.player, rng, devRateMod * 0.75, () => getEnvironment().mechanics,
    );
    if (Object.keys(result.changes).length > 0 || result.abilityChange !== 0) {
      unsignedYouthDevelopment.push({ ...result, environment: getEnvironment().project() });
    }
  }

  return {
    development,
    unsignedYouthDevelopment,
    breakthroughs,
    breakthroughMessages,
  };
}

function deriveSeverity(recoveryWeeks: number): InjurySeverity {
  if (recoveryWeeks <= 2) return "minor";
  if (recoveryWeeks <= 5) return "moderate";
  if (recoveryWeeks <= 10) return "serious";
  return "career-threatening";
}

function computeInjuryProbability(player: Player, playedMinutes: boolean): number {
  if (player.injured || player.injuryWeeksRemaining > 0) return 0;

  const proneness = player.attributes.injuryProneness ?? 10;
  const pronenessMultiplier = 0.5 + proneness / 20;
  const historyProneness = player.injuryHistory?.injuryProneness ?? 0;
  const historyMultiplier = 1 + historyProneness;
  const reinjuryWindow = player.injuryHistory?.reinjuryWindowWeeksLeft ?? 0;
  const recentInjury = player.injuryHistory?.injuries.at(-1);
  const reinjuryMultiplier = reinjuryWindow > 0 ? 1 + (recentInjury?.reinjuryRisk ?? 0) : 1;
  const exposure = playedMinutes ? 1.6 : 0.45;
  const vulnerability = player.personalityTraits?.includes("injuryProne") ? 1.25 : 1;

  return BASE_INJURY_PROBABILITY * pronenessMultiplier * historyMultiplier * reinjuryMultiplier * exposure * vulnerability;
}

function generateInjuryObject(
  rng: RNG,
  player: Player,
  state: GameState,
): Injury {
  const injuryType = rng.pickWeighted(INJURY_TYPE_WEIGHTS);
  const [minWeeks, maxWeeks] = RECOVERY_RANGES[injuryType];
  const recoveryWeeks = rng.nextInt(minWeeks, maxWeeks);
  const severity = deriveSeverity(recoveryWeeks);

  return {
    id: generateId("inj", rng),
    playerId: player.id,
    type: injuryType,
    severity,
    recoveryWeeks,
    weeksRemaining: recoveryWeeks,
    reinjuryRisk: Math.min(1, 0.12 + recoveryWeeks * 0.035 + (injuryType === "muscle" ? 0.18 : 0)),
    occurredWeek: state.currentWeek,
    occurredSeason: state.currentSeason,
  };
}

export function addToInjuryHistory(
  player: Player,
  injury: Injury,
): InjuryHistory {
  const existing: InjuryHistory = player.injuryHistory ?? {
    playerId: player.id,
    injuries: [],
    totalWeeksMissed: 0,
    injuryProneness: 0,
    reinjuryWindowWeeksLeft: 0,
  };

  const newProneness = Math.min(0.5, existing.injuryProneness + 0.03);

  return {
    ...existing,
    injuries: [...existing.injuries, injury],
    totalWeeksMissed: existing.totalWeeksMissed + injury.recoveryWeeks,
    injuryProneness: newProneness,
    reinjuryWindowWeeksLeft: 0,
  };
}

export function processInjuries(
  state: GameState,
  rng: RNG,
  fixtures: readonly SimulatedFixture[] = [],
  inputs?: WeeklyPlayerSimulationInputs,
): InjuryResult[] {
  const newInjuries: InjuryResult[] = [];
  let participants = inputs?.participants;
  if (!participants) {
    const played = new Set<string>();
    indexWeeklyFixturePlayers(fixtures, undefined, played);
    participants = played;
  }

  for (const player of inputs?.players ?? Object.values(state.players)) {
    const prob = computeInjuryProbability(player, participants.has(player.id));
    if (prob > 0 && rng.chance(prob)) {
      const injury = generateInjuryObject(rng, player, state);
      newInjuries.push({
        playerId: player.id,
        weeksOut: injury.recoveryWeeks,
        injury,
      });
    }
  }

  return newInjuries;
}
