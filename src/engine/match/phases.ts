/**
 * Match Phase Generator
 *
 * Produces text-based observation experience. A match has 12-18 phases,
 * each containing 2-4 events that reveal specific player attributes.
 *
 * Commentary is now generated via the enhanced commentary engine, which
 * provides position-aware, form-aware, and scouting-relevant descriptions.
 */

import { samplePoisson, type RNG } from "@/engine/rng";
import {
  type Fixture,
  type Weather,
  type Player,
  type Club,
  type MatchPhase,
  type MatchPhaseType,
  type MatchEvent,
  type MatchEventType,
  type PlayerAttribute,
  type Position,
  type SetPieceVariant,
  type TacticalMatchup,
} from "@/engine/core/types";
import { generateCommentary } from "./recordedCommentary";
import { applyTacticalModifiers, getTacticalQualityModifier } from "./tactics";

import { generateCardEvents } from "./discipline";
import { getFieldworkProblem } from "../fieldwork/incidents";
import { trialRoutes } from "../reports/trialFootball";
import { describeOfficialEvent, officialPassages, type OfficialMatchSheet } from "./officialPassages";
import { playGoals, starter, type MatchAppearance } from "./simulatedEvents";

export interface MatchContext {
  official?: OfficialMatchSheet;
  homeBench?: Player[];
  awayBench?: Player[];
  fixture: Fixture;
  homePlayers: Player[];
  awayPlayers: Player[];
  weather: Weather;
  /** IDs of players the scout is specifically focusing on this match. */
  scoutedPlayerIds?: string[];
  /** Tactical matchup between home and away styles (from F5). */
  tacticalMatchup?: TacticalMatchup;
}

// ---------------------------------------------------------------------------
// Attribute mapping — which attributes each event type reveals
// ---------------------------------------------------------------------------

export const EVENT_REVEALED: Record<MatchEventType, PlayerAttribute[]> = {
  goal:         ["finishing", "composure"],
  assist:       ["passing", "vision"],
  shot:         ["shooting", "composure"],
  pass:         ["passing", "teamwork"],
  dribble:      ["dribbling", "balance"],
  tackle:       ["tackling", "anticipation"],
  header:       ["heading", "jumping"],
  save:         ["composure", "positioning"],
  foul:         ["composure", "pressing"],
  cross:        ["crossing", "vision"],
  sprint:       ["pace", "stamina"],
  positioning:  ["positioning", "anticipation"],
  error:        ["composure", "decisionMaking"],
  leadership:   ["leadership", "teamwork"],
  aerialDuel:   ["jumping", "heading", "strength"],
  interception: ["anticipation", "marking", "positioning"],
  throughBall:  ["vision", "passing", "decisionMaking"],
  holdUp:       ["balance", "strength", "firstTouch"],
  injury:       ["stamina", "strength"],
  substitution: [],
  card:         ["composure"],
};

const PHASE_EVENT_WEIGHTS: Record<MatchPhaseType, Partial<Record<MatchEventType, number>>> = {
  buildUp:          { pass: 5, positioning: 3, dribble: 2, cross: 2, throughBall: 2, assist: 1, save: 1, leadership: 1, holdUp: 1 },
  transition:       { sprint: 5, pass: 4, dribble: 3, tackle: 3, shot: 2, save: 2, error: 2, interception: 2, foul: 1, assist: 1 },
  setpiece:         { header: 4, aerialDuel: 4, shot: 4, cross: 3, save: 2, tackle: 2, foul: 1, goal: 1, assist: 1 },
  pressingSequence: { tackle: 5, interception: 4, sprint: 4, pass: 3, error: 3, positioning: 2, foul: 2, save: 1, leadership: 1 },
  counterAttack:    { sprint: 5, dribble: 4, pass: 3, shot: 3, goal: 2, save: 2, assist: 2, throughBall: 2, cross: 1 },
  possession:       { pass: 5, positioning: 5, throughBall: 3, dribble: 2, cross: 2, assist: 1, save: 1, holdUp: 1, leadership: 1 },
};

const WEATHER_NOISE: Record<Weather, number> = {
  clear: 0.8,
  cloudy: 1.0,
  rain: 1.2,
  heavyRain: 1.6,
  snow: 1.8,
  windy: 1.4,
};

// ---------------------------------------------------------------------------
// Position-weighted event distribution
// ---------------------------------------------------------------------------
// Each position defines relative weights for event types it favours.
// Unlisted event types receive a minimum floor (MIN_POSITION_WEIGHT) so every
// event type can still fire for any position — just at a much lower rate.

const MIN_POSITION_WEIGHT = 0.02;

const POSITION_EVENT_WEIGHTS: Record<Position, Partial<Record<MatchEventType, number>>> = {
  GK: {
    save: 0.30, positioning: 0.25, pass: 0.15, error: 0.10,
    leadership: 0.10, header: 0.04, foul: 0.04,
  },
  CB: {
    tackle: 0.20, header: 0.18, positioning: 0.15, leadership: 0.12,
    pass: 0.10, error: 0.08, sprint: 0.05, foul: 0.05, cross: 0.03,
  },
  LB: {
    cross: 0.16, tackle: 0.15, sprint: 0.14, positioning: 0.12,
    pass: 0.10, dribble: 0.10, foul: 0.05, header: 0.05, error: 0.05,
  },
  RB: {
    cross: 0.16, tackle: 0.15, sprint: 0.14, positioning: 0.12,
    pass: 0.10, dribble: 0.10, foul: 0.05, header: 0.05, error: 0.05,
  },
  CDM: {
    tackle: 0.20, pass: 0.16, positioning: 0.14, header: 0.10,
    leadership: 0.10, sprint: 0.08, foul: 0.06, error: 0.06,
  },
  CM: {
    pass: 0.22, positioning: 0.12, tackle: 0.10, dribble: 0.10,
    shot: 0.10, sprint: 0.08, leadership: 0.08, cross: 0.06, error: 0.06,
  },
  CAM: {
    pass: 0.16, dribble: 0.14, shot: 0.14, assist: 0.12,
    positioning: 0.10, sprint: 0.08, cross: 0.06, goal: 0.06,
    error: 0.04, leadership: 0.04,
  },
  LW: {
    dribble: 0.18, sprint: 0.15, cross: 0.14, shot: 0.12,
    goal: 0.10, pass: 0.08, assist: 0.06, positioning: 0.05,
    foul: 0.04, error: 0.04,
  },
  RW: {
    dribble: 0.18, sprint: 0.15, cross: 0.14, shot: 0.12,
    goal: 0.10, pass: 0.08, assist: 0.06, positioning: 0.05,
    foul: 0.04, error: 0.04,
  },
  ST: {
    shot: 0.20, goal: 0.18, header: 0.12, dribble: 0.10,
    positioning: 0.10, sprint: 0.08, assist: 0.06, pass: 0.05,
    foul: 0.04, error: 0.04,
  },
};

/**
 * Return the position weight for a given event type, falling back to the
 * minimum floor for event types the position doesn't explicitly list.
 */
function getPositionWeight(position: Position, eventType: MatchEventType): number {
  return POSITION_EVENT_WEIGHTS[position]?.[eventType] ?? MIN_POSITION_WEIGHT;
}

// ---------------------------------------------------------------------------
// Position eligibility — which positions can realistically perform each event
// ---------------------------------------------------------------------------

const EVENT_ELIGIBLE_POSITIONS: Record<MatchEventType, readonly Position[]> = {
  goal:         ["ST", "LW", "RW", "CAM", "CM", "CDM", "CB", "LB", "RB"],
  assist:       ["CAM", "CM", "LW", "RW", "ST", "LB", "RB", "CDM", "CB"],
  shot:         ["ST", "LW", "RW", "CAM", "CM", "CDM", "CB", "LB", "RB"],
  pass:         ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"],
  dribble:      ["LW", "RW", "ST", "CAM", "CM", "LB", "RB"],
  tackle:       ["CB", "LB", "RB", "CDM", "CM"],
  header:       ["CB", "ST", "CDM", "CM", "CAM", "LB", "RB"],
  save:         ["GK"],
  foul:         ["CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"],
  cross:        ["LB", "RB", "LW", "RW", "CM"],
  sprint:       ["LW", "RW", "ST", "CAM", "CM", "CDM", "CB", "LB", "RB"],
  positioning:  ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"],
  error:        ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"],
  leadership:   ["GK", "CB", "CDM", "CM", "CAM", "ST"],
  aerialDuel:   ["CB", "ST", "CDM", "CM", "CAM", "LB", "RB", "LW", "RW"],
  interception: ["CB", "LB", "RB", "CDM", "CM", "CAM"],
  throughBall:  ["CAM", "CM", "CDM", "LW", "RW", "ST"],
  holdUp:       ["ST", "LW", "RW", "CAM"],
  injury:       ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"],
  substitution: ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"],
  card:         ["CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"],
};

const PHASE_DESCRIPTIONS: Record<MatchPhaseType, string[]> = {
  buildUp: [
    "Patient build-up play from the back. The ball is recycled carefully through midfield.",
    "Slow, deliberate possession — probing for an opening in the defensive block.",
    "Short passing triangles through the thirds as the side craft something in tight spaces.",
  ],
  transition: [
    "The ball turns over and both sides are fully committed in transition.",
    "A rapid switch from defence to attack catches the opposition disorganised.",
    "Counter-pressing in midfield leads to a breathless exchange of possession.",
  ],
  setpiece: [
    "A foul on the edge of the box. The wall forms. Every player jockeys for position.",
    "Corner kick. Both penalty areas are packed.",
    "Free kick from a dangerous position — players flood into the box.",
  ],
  pressingSequence: [
    "Relentless high press. The back line is under immense pressure.",
    "A co-ordinated pressing trap — every player hunts in pairs to win the ball high.",
    "Suffocating press. The passing options are cut off one by one.",
  ],
  counterAttack: [
    "The ball is won and the attacking line is set in motion — a counter!",
    "Numbers up on the break. Three attackers against two defenders.",
    "Fast, direct football. The transition takes six seconds.",
  ],
  possession: [
    "Comfortable possession. The side moves the opposition from side to side.",
    "Patient dominance. The ball barely leaves the ground.",
    "Controlled without being incisive. Probing systematically for gaps.",
  ],
};

// ---------------------------------------------------------------------------
// Fatigue system -- players with low stamina degrade over 90 minutes
// ---------------------------------------------------------------------------

const FATIGUE_COMMENTARY: ((name: string, minute: number) => string)[] = [
  (n, m) => `${m}' -- ${n} is visibly tiring, his pace has dropped noticeably.`,
  (n, m) => `${m}' -- ${n} is blowing hard, hands on knees at every stoppage.`,
  (n, m) => `${m}' -- ${n} looks leggy now, struggling to close down space.`,
  (n, m) => `${m}' -- The tank is running empty for ${n} -- movement has become laboured.`,
  (n, m) => `${m}' -- ${n} can barely muster a jog back into position.`,
];

const SUBSTITUTION_COMMENTARY: ((name: string, minute: number) => string)[] = [
  (n, m) => `${m}' -- Substitution. ${n} trudges off to a round of applause, clearly spent.`,
  (n, m) => `${m}' -- ${n} is replaced -- he's given everything today but has nothing left.`,
  (n, m) => `${m}' -- The manager signals the change. ${n} makes way, legs heavy.`,
];

/**
 * Compute the base fatigue penalty for a given phase position in the match.
 * Returns 0-0.15 representing the maximum penalty for a player with stamina 0.
 */
function computeFatiguePenalty(phaseIndex: number, phaseCount: number): number {
  const normalizedPosition = phaseIndex / Math.max(1, phaseCount - 1);
  const approxMinute = normalizedPosition * 90;

  if (approxMinute <= 45) return 0;
  if (approxMinute <= 60) return 0.05;
  if (approxMinute <= 75) return 0.10;
  return 0.15;
}

/**
 * Get the effective fatigue multiplier for a player at a given phase.
 * Returns 0.85-1.0 that is multiplied into event quality.
 * Stamina 20 = immune, stamina 0 = full penalty.
 */
function getFatigueMultiplier(player: Player, phaseIndex: number, phaseCount: number): number {
  const basePenalty = computeFatiguePenalty(phaseIndex, phaseCount);
  if (basePenalty === 0) return 1;

  const stamina = player.attributes.stamina ?? 10;
  const effectivePenalty = basePenalty * (1 - stamina / 20);
  return 1 - effectivePenalty;
}

// ---------------------------------------------------------------------------
// 4c. Set piece variants
// ---------------------------------------------------------------------------

const SET_PIECE_VARIANT_POOL: SetPieceVariant[] = [
  "corner", "corner", "corner",
  "freeKick", "freeKick", "freeKick",
  "penalty",
  "throwIn", "throwIn",
];

const SET_PIECE_DESCRIPTIONS: Record<SetPieceVariant, string[]> = {
  corner: [
    "Corner kick. The box fills with bodies \u2014 every set piece is a chance.",
    "In-swinging corner from the right. Six players attack the near post.",
    "Short corner routine \u2014 a rehearsed move from the training ground.",
  ],
  freeKick: [
    "Free kick from 25 yards. The wall lines up nervously.",
    "A dead-ball specialist stands over this one. The crowd holds its breath.",
    "Free kick in a dangerous position \u2014 just outside the box, central.",
  ],
  penalty: [
    "PENALTY! The referee points to the spot. A huge moment in this match.",
    "A penalty kick \u2014 the defender's challenge was reckless and the decision looks correct.",
    "Penalty awarded. The taker places the ball on the spot. Silence falls.",
  ],
  throwIn: [
    "Long throw into the danger area \u2014 this side have made this a weapon.",
    "A long throw from deep. The goalkeeper looks uncertain about coming for it.",
    "Throw-in close to the corner flag \u2014 practically a set piece.",
  ],
};

const SET_PIECE_EVENT_WEIGHTS: Record<SetPieceVariant, Partial<Record<MatchEventType, number>>> = {
  corner:  { header: 7, shot: 3, cross: 2, goal: 2, tackle: 1 },
  freeKick: { shot: 7, cross: 3, goal: 2, header: 2, save: 1 },
  penalty: { goal: 7, save: 3 },
  throwIn: { header: 5, tackle: 3, positioning: 3, cross: 2, shot: 1 },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pickEventType(
  rng: RNG,
  phaseType: MatchPhaseType,
  position: Position,
): MatchEventType {
  const phaseWeights = PHASE_EVENT_WEIGHTS[phaseType];
  // Combine phase weights with position weights multiplicatively.
  // The phase defines which event types are plausible in this game state;
  // the position biases which of those the player is most likely to perform.
  const items = (Object.entries(phaseWeights) as [MatchEventType, number][])
    .filter(([, w]) => w > 0)
    .map(([type, phaseW]) => ({
      item: type,
      weight: phaseW * getPositionWeight(position, type),
    }));
  return rng.pickWeighted(items);
}

function computeEventQuality(
  rng: RNG,
  player: Player,
  revealed: PlayerAttribute[],
  weather: Weather,
  fatigueMultiplier = 1,
): number {
  const vals = revealed.map((attr) => player.attributes[attr] ?? 10);
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  let base = (avg / 20) * 10;

  // Form momentum subtly shifts event quality:
  //   Rising momentum (hot streak):  +0.3 to base quality
  //   Falling momentum (cold streak): -0.2 to base quality
  const momentum = player.formMomentum ?? 0;
  const trend = player.formTrend ?? "stable";
  if (trend === "rising" && momentum > 0) {
    base += 0.3;
  } else if (trend === "falling" && momentum > 0) {
    base -= 0.2;
  }

  // Apply fatigue: reduces the base quality before noise is added
  const fatigued = base * fatigueMultiplier;
  const noisy = rng.gaussian(fatigued, 0.8 * WEATHER_NOISE[weather]);
  return Math.min(10, Math.max(1, Math.round(noisy)));
}

function selectInvolvedPlayers(
  rng: RNG,
  homePlayers: Player[],
  awayPlayers: Player[],
): string[] {
  const count = rng.nextInt(3, 6);
  const all = [...homePlayers, ...awayPlayers];
  const selected = new Set<string>();

  // Weight GKs much lower — they're rarely the focus of general play
  const pool = all.map((p) => ({
    item: p,
    weight: p.position === "GK" ? 1 : 10,
  }));

  for (let i = 0; i < count && selected.size < all.length; i++) {
    const remaining = pool.filter((w) => !selected.has(w.item.id));
    if (remaining.length === 0) break;
    const pick = rng.pickWeighted(remaining);
    selected.add(pick.id);
  }

  return [...selected];
}

/**
 * Select a player whose position is eligible for the given event type.
 * Tries involved players first, then falls back to any eligible player.
 */
function pickEligiblePlayer(
  rng: RNG,
  eventType: MatchEventType,
  involved: Player[],
  allPlayers: Map<string, Player>,
): Player {
  const eligible = new Set(EVENT_ELIGIBLE_POSITIONS[eventType]);

  // Try involved players whose position fits
  const eligibleInvolved = involved.filter((p) => eligible.has(p.position));
  if (eligibleInvolved.length > 0) return rng.pick(eligibleInvolved);

  // Fall back to any eligible player in the match
  const allEligible = [...allPlayers.values()].filter((p) => eligible.has(p.position));
  if (allEligible.length > 0) return rng.pick(allEligible);

  // Last resort: any involved player
  return involved.length > 0 ? rng.pick(involved) : rng.pick([...allPlayers.values()]);
}

// Collect observable attributes for a phase from its events
function collectObservableAttributes(events: MatchEvent[]): PlayerAttribute[] {
  const set = new Set<PlayerAttribute>();
  for (const e of events) {
    for (const a of e.attributesRevealed) set.add(a);
  }
  return Array.from(set);
}

function recentMomentum(qualities: number[]): number {
  const recent = qualities.slice(-8);
  return recent.length ? Math.round(10 * recent.reduce((sum, value) => sum + value, 0) / recent.length) : 50;
}

// ---------------------------------------------------------------------------
// Tactical phase pool — bias phase types based on matchup styles
// ---------------------------------------------------------------------------

/**
 * Build a phase type pool biased by the tactical matchup.
 * Without a matchup, returns the default balanced pool.
 *
 * Tactical biases:
 *  - highPress increases pressingSequence and transition phases
 *  - possessionBased increases possession and buildUp phases
 *  - counterAttacking increases counterAttack and transition phases
 *  - directPlay increases setpiece and transition phases
 *  - wingPlay increases buildUp and counterAttack phases
 */
function buildTacticalPhasePool(matchup?: TacticalMatchup): MatchPhaseType[] {
  // Default pool with no tactical bias
  const defaultPool: MatchPhaseType[] = [
    "buildUp", "buildUp", "buildUp",
    "transition", "transition",
    "setpiece", "setpiece",
    "pressingSequence", "pressingSequence",
    "counterAttack", "counterAttack",
    "possession", "possession", "possession",
  ];

  if (!matchup) return defaultPool;

  // Start with the default pool, then add extra entries based on styles
  const pool = [...defaultPool];

  const addPhases = (style: string) => {
    switch (style) {
      case "highPress":
        pool.push("pressingSequence", "pressingSequence", "transition");
        break;
      case "possessionBased":
        pool.push("possession", "possession", "buildUp");
        break;
      case "counterAttacking":
        pool.push("counterAttack", "counterAttack", "transition");
        break;
      case "directPlay":
        pool.push("setpiece", "transition", "counterAttack");
        break;
      case "wingPlay":
        pool.push("buildUp", "counterAttack", "transition");
        break;
      // balanced adds nothing extra
    }
  };

  addPhases(matchup.homeStyle);
  addPhases(matchup.awayStyle);

  return pool;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function generateMatchPhases(rng: RNG, context: MatchContext): MatchPhase[] {
  if (context.official) return observeOfficialMatch(rng, context, context.official);
  const { fixture, homePlayers, awayPlayers, weather, scoutedPlayerIds, tacticalMatchup } = context;
  const home = homePlayers.map(starter);
  const away = awayPlayers.map(starter);
  const homeBench = [...(context.homeBench ?? [])];
  const awayBench = [...(context.awayBench ?? [])];
  const yellows = new Set<string>();
  const phaseCount = rng.nextInt(12, 18);

  const scoutedSet = new Set(scoutedPlayerIds ?? []);

  // Build home player ID set for tactical modifier lookups
  const homePlayerIds = new Set(homePlayers.map((p) => p.id));

  const step = Math.floor(90 / phaseCount);
  const startMinutes: number[] = [];
  for (let i = 0; i < phaseCount; i++) {
    const base = i * step + 1;
    const jitter = rng.nextInt(0, Math.max(1, step - 2));
    startMinutes.push(Math.min(89, base + jitter));
  }
  startMinutes.sort((a, b) => a - b);

  const allPlayers = new Map<string, Player>();
  for (const p of [...homePlayers, ...awayPlayers]) {
    allPlayers.set(p.id, p);
  }

  // Build tactical phase type pool — tactical styles bias which phases appear
  const phaseTypePool: MatchPhaseType[] = buildTacticalPhasePool(tacticalMatchup);

  const phases: MatchPhase[] = [];

  // Track recent event qualities per team for momentum computation
  const recentHomeQualities: number[] = [];
  const recentAwayQualities: number[] = [];

  // Fatigue tracking: players who received fatigue commentary (once per player)
  const fatigueMentioned = new Set<string>();
  // Players who have been substituted (removed from future phases)
  const substituted = new Set<string>();

  for (let i = 0; i < phaseCount; i++) {
    const minute = startMinutes[i];
    const endMinute = i < phaseCount - 1 ? startMinutes[i + 1] - 1 : 90;
    const phaseType = rng.pick(phaseTypePool);

    // Filter out substituted players from being selected
    const activeHomePlayers = home.filter((p) => !substituted.has(p.player.id)).map((p) => p.player);
    const activeAwayPlayers = away.filter((p) => !substituted.has(p.player.id)).map((p) => p.player);
    const activePlayers = new Map([...activeHomePlayers, ...activeAwayPlayers].map((p) => [p.id, p]));
    const involvedPlayerIds = selectInvolvedPlayers(rng, activeHomePlayers, activeAwayPlayers);

    // Set piece variant selection
    let setPieceVariant: SetPieceVariant | undefined;
    if (phaseType === "setpiece") {
      setPieceVariant = rng.pick(SET_PIECE_VARIANT_POOL);
    }

    // Use variant-specific event weights for set pieces, then apply tactical modifiers
    const baseWeights = setPieceVariant
      ? SET_PIECE_EVENT_WEIGHTS[setPieceVariant]
      : PHASE_EVENT_WEIGHTS[phaseType];

    // Apply tactical modifiers if matchup exists and not a set piece (set pieces are style-neutral)
    const effectiveWeights = (tacticalMatchup && !setPieceVariant)
      ? applyTacticalModifiers(baseWeights, tacticalMatchup, "home")
      : baseWeights;

    // Penalties have fewer events
    const eventCount = setPieceVariant === "penalty" ? 1 : rng.nextInt(2, 4);
    const events: MatchEvent[] = [];

    for (let e = 0; e < eventCount; e++) {
      // Select the primary player FIRST so their position can influence the
      // event type distribution -- this is what makes GKs, CBs, and STs feel
      // distinct during a match.
      const involved = involvedPlayerIds
        .map((id) => allPlayers.get(id))
        .filter((p): p is Player => !!p && !substituted.has(p.id));

      const allActive = [...activePlayers.values()];
      if (!allActive.length) break;
      const primaryForPick = involved.length > 0
        ? rng.pick(involved)
        : rng.pick(allActive);

      // Combine phase weights with position weights multiplicatively
      const weightItems = (Object.entries(effectiveWeights) as [MatchEventType, number][])
        .filter(([, w]) => w > 0)
        .map(([type, phaseW]) => ({
          item: type,
          weight: phaseW * getPositionWeight(primaryForPick.position, type),
        }));
      const drawn = rng.pickWeighted(weightItems);
      // Scoring plays are added below from the full-match goal ledger.
      const eventType = drawn === "goal" ? "shot" : drawn === "assist" ? "throughBall" : drawn;
      const revealed = EVENT_REVEALED[eventType];

      const primary = pickEligiblePlayer(rng, eventType, involved, activePlayers);
      const secondary = involved.find((p) => p.id !== primary.id);

      const phaseWidth = Math.max(1, endMinute - minute);
      const eventMinute = minute + Math.floor((phaseWidth / eventCount) * e);

      // Compute base quality with fatigue, then apply tactical matchup modifier
      const fatigueMultiplier = getFatigueMultiplier(primary, i, phaseCount);
      let quality = computeEventQuality(rng, primary, revealed, weather, fatigueMultiplier);
      if (tacticalMatchup) {
        const tacticalBonus = getTacticalQualityModifier(
          tacticalMatchup,
          primary.id,
          homePlayerIds,
        );
        quality = Math.min(10, Math.max(1, Math.round(quality + tacticalBonus)));
      }
      if (homePlayerIds.has(primary.id)) {
        recentHomeQualities.push(quality);
      } else {
        recentAwayQualities.push(quality);
      }

      // Generate position-aware, form-aware, scouting-relevant commentary
      const primaryName = `${primary.firstName} ${primary.lastName}`;
      let description = generateCommentary({
        eventType,
        minute: eventMinute,
        playerName: primaryName,
        position: primary.position,
        form: primary.form,
        isScoutingTarget: scoutedSet.has(primary.id),
        secondaryName: secondary
          ? `${secondary.firstName} ${secondary.lastName}`
          : undefined,
      });

      // Append fatigue commentary when penalty is significant (>10%)
      const fatiguePenalty = 1 - fatigueMultiplier;
      if (fatiguePenalty >= 0.10 && !fatigueMentioned.has(primary.id)) {
        fatigueMentioned.add(primary.id);
        const fatigueTemplate = rng.pick(FATIGUE_COMMENTARY);
        description += " " + fatigueTemplate(primaryName, eventMinute);
      }

      events.push({
        type: eventType,
        playerId: primary.id,
        attributesRevealed: revealed,
        quality,
        description,
        minute: eventMinute,
      });

      // Match injury check: sprint and tackle events can cause injuries (~3% per event)
      const INJURY_TRIGGER_EVENTS: MatchEventType[] = ["sprint", "tackle", "aerialDuel", "foul"];
      if (INJURY_TRIGGER_EVENTS.includes(eventType) && rng.chance(0.03)) {
        const injuredPlayer = primary;
        const injMinute = Math.min(endMinute, eventMinute + 1);
        const injName = `${injuredPlayer.firstName} ${injuredPlayer.lastName}`;

        const injDescription = generateCommentary({
          eventType: "injury",
          minute: injMinute,
          playerName: injName,
          position: injuredPlayer.position,
          form: injuredPlayer.form,
          isScoutingTarget: scoutedSet.has(injuredPlayer.id),
        });

        events.push({
          type: "injury",
          playerId: injuredPlayer.id,
          attributesRevealed: EVENT_REVEALED.injury,
          quality: 1,
          description: injDescription,
          minute: injMinute,
        });

        // Follow up with substitution event
        const subMinute = Math.min(endMinute, injMinute + 1);
        const subDescription = generateCommentary({
          eventType: "substitution",
          minute: subMinute,
          playerName: injName,
          position: injuredPlayer.position,
          form: injuredPlayer.form,
          isScoutingTarget: scoutedSet.has(injuredPlayer.id),
        });

        events.push({
          type: "substitution",
          playerId: injuredPlayer.id,
          attributesRevealed: [],
          quality: 1,
          description: subDescription,
          minute: subMinute,
        });
      }
    }

    // Fatigue-based substitutions: in later phases, check if any involved
    // player's effective quality has dropped significantly
    if (i >= Math.floor(phaseCount * 0.65)) {
      for (const pid of involvedPlayerIds) {
        if (substituted.has(pid)) continue;
        const player = allPlayers.get(pid);
        if (!player) continue;

        const isHome = homePlayerIds.has(pid);
        const team = isHome ? home : away;
        const bench = isHome ? homeBench : awayBench;
        const pendingChanges = events.filter((event) =>
          event.type === "substitution" && homePlayerIds.has(event.playerId) === isHome);
        const changes = team.filter((entry) => !entry.started).length + pendingChanges.length;
        const needsKeeper = player.position === "GK";
        const available = bench.filter((p) => (p.position === "GK") === needsKeeper).length;
        const reserved = pendingChanges.filter((event) =>
          (allPlayers.get(event.playerId)?.position === "GK") === needsKeeper).length;
        if (changes >= 5 || available <= reserved || pendingChanges.some((event) => event.playerId === pid)) continue;

        const fm = getFatigueMultiplier(player, i, phaseCount);
        const penalty = 1 - fm;
        // Substitute if penalty > 15% and RNG agrees (60% chance)
        if (penalty > 0.15 && rng.chance(0.6)) {
          const playerName = `${player.firstName} ${player.lastName}`;
          const subMinute = endMinute > minute ? minute + Math.floor((endMinute - minute) * 0.8) : minute;
          const subTemplate = rng.pick(SUBSTITUTION_COMMENTARY);
          events.push({
            type: "substitution" as MatchEventType,
            playerId: pid,
            attributesRevealed: EVENT_REVEALED.substitution,
            quality: Math.max(1, Math.round(fm * 5)),
            description: subTemplate(playerName, subMinute),
            minute: subMinute,
          });
          // Only one substitution per phase
          break;
        }
      }
    }

    // Compute per-team momentum from recent event qualities (last ~8 per team)
    const momentum = {
      home: recentMomentum(recentHomeQualities),
      away: recentMomentum(recentAwayQualities),
    };

    // Use variant-specific description for set pieces
    const phaseDescription = setPieceVariant
      ? rng.pick(SET_PIECE_DESCRIPTIONS[setPieceVariant])
      : rng.pick(PHASE_DESCRIPTIONS[phaseType]);

    const phase: MatchPhase = {
      minute,
      type: phaseType,
      description: phaseDescription,
      involvedPlayerIds,
      events,
      observableAttributes: collectObservableAttributes(events),
      momentum,
      setPieceVariant,
    };
    const adjudicated = generateCardEvents(rng, [phase], activePlayers, fixture.id, substituted, yellows).updatedPhases[0];
    for (const event of adjudicated.events) {
      if (event.type !== "substitution" && event.card?.type !== "red") continue;
      const isHome = homePlayerIds.has(event.playerId);
      const team = isHome ? home : away;
      const appearance = team.find((p) => p.player.id === event.playerId)!;
      appearance.left = event.minute;
      if (event.card?.type === "red") {
        appearance.dismissed = true;
        continue;
      }
      const bench = isHome ? homeBench : awayBench;
      // A team may use up to five replacements. Never use a goalkeeper as a
      // replacement outfielder while a fit outfield player is available.
      if (team.filter((p) => !p.started).length >= 5 || event.minute >= 90) continue;
      let index = bench.findIndex((p) => p.position === appearance.player.position);
      if (index < 0) index = bench.findIndex((p) => (p.position === "GK") === (appearance.player.position === "GK"));
      if (index < 0) continue;
      const [replacement] = bench.splice(index, 1);
      event.substituteId = replacement.id;
      team.push({ player: replacement, started: false, entered: event.minute, left: 90 });
      if (isHome) homePlayerIds.add(replacement.id);
      allPlayers.set(replacement.id, replacement);
    }
    phases.push(adjudicated);
  }

  const goals = attendedScoring(rng, home, away);
  for (const goal of goals) {
    const phase = phases.slice().reverse().find((p) => p.minute <= goal.minute) ?? phases[0];
    // The first passage can begin after an early goal. Include its true time.
    phase.minute = Math.min(phase.minute, goal.minute);
    for (const [eventType, id] of [["assist", goal.assistId], ["goal", goal.playerId]] as const) {
      if (!id) continue;
      const p = allPlayers.get(id)!;
      phase.events.push({
        playerId: id, minute: goal.minute, type: eventType, quality: rng.nextInt(7, 10),
        ...(eventType === "goal" && goal.assistId ? { assistId: goal.assistId } : {}),
        attributesRevealed: EVENT_REVEALED[eventType],
        description: generateCommentary({ eventType, minute: goal.minute, playerName: p.firstName + " " + p.lastName,
          position: p.position, form: p.form, isScoutingTarget: scoutedSet.has(id) }),
      });
    }
  }
  for (const phase of phases) {
    phase.events.sort((a, b) => a.minute - b.minute);
    phase.involvedPlayerIds = [...new Set([...phase.involvedPlayerIds, ...phase.events.map((e) => e.playerId)])];
    phase.observableAttributes = collectObservableAttributes(phase.events);
  }
  return phases;
}

function observeOfficialMatch(rng: RNG, context: MatchContext, sheet: OfficialMatchSheet): MatchPhase[] {
  const players = new Map([...context.homePlayers, ...context.awayPlayers,
    ...(context.homeBench ?? []), ...(context.awayBench ?? [])].map(p => [p.id, p]));
  const homeIds = new Set([...context.homePlayers, ...(context.homeBench ?? [])].map(p => p.id));
  const playerName = (id: string) => {
    const p = players.get(id);
    return p && `${p.firstName} ${p.lastName}`;
  };
  const passages = officialPassages(sheet, rng, rng.nextInt(6, 9) * 2);
  const homeQualities: number[] = [];
  const awayQualities: number[] = [];
  const score = { home: 0, away: 0 };
  return passages.map((passage, index) => {
    const minute = 1 + Math.floor(index * 90 / passages.length);
    const endMinute = Math.floor((index + 1) * 90 / passages.length);
    const type = passage.some(e => e.type === "tackle" || e.type === "interception") ? "transition" : "possession";
    const active = [...players.values()].filter(player => {
      const rating = sheet.ratings[player.id];
      if (!rating) return false;
      const entered = rating.enteredMinute ?? 0;
      return minute > entered && minute <= entered + (rating.minutesPlayed ?? 90);
    });
    // Quiet spells still show where players offer support. A positional observation adds no official statistic.
    if (!passage.length && active.length) passage.push({ minute, type: "positioning", playerId: rng.pick(active).id });
    const events: MatchEvent[] = passage.map(event => {
      const player = players.get(event.playerId);
      const role = event.rolePassage;
      const skill = role?.fieldwork && getFieldworkProblem(role.fieldwork.problemId)?.skill;
      const attributesRevealed = role?.fieldwork ? (skill ? [skill] : [])
        : role ? [...trialRoutes[role.position][role.route].skills] : player && !event.card ? EVENT_REVEALED[event.type] : [];
      const fixtureSide = sheet.ratings[event.playerId]?.fixtureSide ?? (player && (homeIds.has(player.id) ? "home" : "away"));
      let description = describeOfficialEvent(event, playerName);
      if (fixtureSide && event.type === "goal") {
        score[fixtureSide]++;
        description += ` ${score.home}–${score.away}.`;
      }
      let quality = player && attributesRevealed.length
        ? computeEventQuality(rng, player, attributesRevealed, context.weather, getFatigueMultiplier(player, index, passages.length))
        : 5;
      if (player && context.tacticalMatchup && attributesRevealed.length) {
        const bonus = getTacticalQualityModifier(context.tacticalMatchup, player.id, homeIds);
        quality = Math.min(10, Math.max(1, Math.round(quality + bonus)));
      }
      if (!role && player && attributesRevealed.length) (homeIds.has(player.id) ? homeQualities : awayQualities).push(quality);
      return { ...event, fixtureSide, description, attributesRevealed, quality: role ? 5 : quality };
    });
    const nearby = selectInvolvedPlayers(rng, active.filter(p => homeIds.has(p.id)), active.filter(p => !homeIds.has(p.id)));
    const participants = events.flatMap(e => {
      const incident = e.rolePassage?.fieldwork;
      if (incident) return [e.playerId, incident.partnerId, incident.opponentId];
      return e.substituteId ? [e.playerId, e.substituteId] : [e.playerId];
    });
    const involvedPlayerIds = [...new Set([...nearby, ...participants.filter(id => players.has(id))])];
    const names = [...new Set(events.flatMap(e => playerName(e.playerId) ?? []))];
    const description = names.length ? `Involved in this passage: ${names.join(", ")}.` : "No identifiable action in this passage.";
    return { minute, endMinute, type, description, involvedPlayerIds, events,
      observableAttributes: collectObservableAttributes(events),
      momentum: { home: recentMomentum(homeQualities), away: recentMomentum(awayQualities) } };
  });
}

function attendedScoring(rng: RNG, home: MatchAppearance[], away: MatchAppearance[]) {
  const strength = (team: MatchAppearance[]) => {
    const starters = team.filter((p) => p.started);
    return starters.reduce((sum, p) => sum + p.player.currentAbility, 0) / Math.max(1, starters.length);
  };
  const homeStrength = strength(home) * 1.08;
  const share = homeStrength / Math.max(1, homeStrength + strength(away));
  return [
    ...playGoals(rng, home, samplePoisson(2.45 * share, rng)),
    ...playGoals(rng, away, samplePoisson(2.45 * (1 - share), rng)),
  ].sort((a, b) => a.minute - b.minute);
}

/** Standalone result for callers without a watched event stream. */
export function simulateMatchResult(rng: RNG, _home: Club, _away: Club, homePlayers: Player[], awayPlayers: Player[]) {
  const scorers = attendedScoring(rng, homePlayers.map(starter), awayPlayers.map(starter));
  const homeIds = new Set(homePlayers.map((p) => p.id));
  const homeGoals = scorers.filter((g) => homeIds.has(g.playerId)).length;
  return { homeGoals, awayGoals: scorers.length - homeGoals, scorers };
}
