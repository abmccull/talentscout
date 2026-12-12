import type {
  EvidenceClassificationId,
  Player,
  PlayerAttribute,
  Position,
} from "../core/types";
import { ATTRIBUTE_DOMAINS } from "../core/types";
import { createRNG } from "../rng";
import type { FieldVisitAccount, WitnessedFieldAccount } from "./account";
import { openingFieldArea, type FieldArea } from "./areas";
import type { FieldworkPhase, FieldworkProblem } from "./footballTypes";
import { getFieldworkProblem } from "./incidents";

export type PitchAnimationType =
  | "throughBall"
  | "cross"
  | "dribble1v1"
  | "finish"
  | "defendDuel"
  | "recoverySprint"
  | "firstTouchTurn"
  | "keeperAction";

export type ScoutableSkillDomain = "Technical" | "Physical" | "Mental" | "Tactical";

export interface ScoutableSkillDef {
  attribute: PlayerAttribute;
  label: string;
  shortLabel: string;
  domain: ScoutableSkillDomain;
  classification: Exclude<EvidenceClassificationId, "noConclusion" | "anomaly">;
}

export const SCOUTABLE_SKILLS: readonly ScoutableSkillDef[] = [
  // Technical
  { attribute: "passing", label: "Passing", shortLabel: "Passing", domain: "Technical", classification: "technicalExecution" },
  { attribute: "crossing", label: "Crossing", shortLabel: "Crossing", domain: "Technical", classification: "technicalExecution" },
  { attribute: "firstTouch", label: "First Touch", shortLabel: "First Touch", domain: "Technical", classification: "technicalExecution" },
  { attribute: "dribbling", label: "Dribbling", shortLabel: "Dribbling", domain: "Technical", classification: "technicalExecution" },
  { attribute: "finishing", label: "Finishing", shortLabel: "Finishing", domain: "Technical", classification: "technicalExecution" },
  { attribute: "shooting", label: "Shooting", shortLabel: "Shooting", domain: "Technical", classification: "technicalExecution" },
  { attribute: "heading", label: "Aerial / Heading", shortLabel: "Heading", domain: "Technical", classification: "technicalExecution" },
  { attribute: "tackling", label: "Tackling", shortLabel: "Tackling", domain: "Technical", classification: "technicalExecution" },
  // Physical
  { attribute: "pace", label: "Pace", shortLabel: "Pace", domain: "Physical", classification: "physicalExecution" },
  { attribute: "agility", label: "Agility", shortLabel: "Agility", domain: "Physical", classification: "physicalExecution" },
  { attribute: "strength", label: "Strength", shortLabel: "Strength", domain: "Physical", classification: "physicalExecution" },
  { attribute: "stamina", label: "Stamina", shortLabel: "Stamina", domain: "Physical", classification: "physicalRepeatability" },
  { attribute: "jumping", label: "Jumping", shortLabel: "Jumping", domain: "Physical", classification: "physicalExecution" },
  { attribute: "balance", label: "Balance", shortLabel: "Balance", domain: "Physical", classification: "physicalExecution" },
  // Mental
  { attribute: "composure", label: "Composure", shortLabel: "Composure", domain: "Mental", classification: "pressureResponse" },
  { attribute: "decisionMaking", label: "Decision Making", shortLabel: "Decisions", domain: "Mental", classification: "decisionMaking" },
  { attribute: "anticipation", label: "Anticipation", shortLabel: "Anticipation", domain: "Mental", classification: "preReceiveDecision" },
  { attribute: "positioning", label: "Positioning", shortLabel: "Positioning", domain: "Mental", classification: "offBallMovement" },
  { attribute: "workRate", label: "Work Rate", shortLabel: "Work Rate", domain: "Mental", classification: "physicalRepeatability" },
  // Tactical
  { attribute: "vision", label: "Vision", shortLabel: "Vision", domain: "Tactical", classification: "decisionMaking" },
  { attribute: "offTheBall", label: "Off-Ball Movement", shortLabel: "Movement", domain: "Tactical", classification: "offBallMovement" },
  { attribute: "marking", label: "Marking", shortLabel: "Marking", domain: "Tactical", classification: "offBallMovement" },
  { attribute: "pressing", label: "Pressing", shortLabel: "Pressing", domain: "Tactical", classification: "pressureResponse" },
  { attribute: "defensiveAwareness", label: "Defensive Reading", shortLabel: "Def. Read", domain: "Tactical", classification: "offBallMovement" },
  { attribute: "teamwork", label: "Teamwork", shortLabel: "Teamwork", domain: "Tactical", classification: "decisionMaking" },
] as const;

const SKILL_BY_ATTRIBUTE = new Map<PlayerAttribute, ScoutableSkillDef>(
  SCOUTABLE_SKILLS.map((skill) => [skill.attribute, skill]),
);

export function getScoutableSkill(attr?: PlayerAttribute): ScoutableSkillDef | undefined {
  return attr ? SKILL_BY_ATTRIBUTE.get(attr) : undefined;
}

export function skillLabel(attr?: PlayerAttribute): string {
  if (!attr) return "General Read";
  return SKILL_BY_ATTRIBUTE.get(attr)?.label ?? attr;
}

export function classificationForSkill(
  attr?: PlayerAttribute,
): Exclude<EvidenceClassificationId, "noConclusion" | "anomaly"> {
  if (!attr) return "decisionMaking";
  const found = SKILL_BY_ATTRIBUTE.get(attr);
  if (found) return found.classification;
  const domain = ATTRIBUTE_DOMAINS[attr];
  if (domain === "technical") return "technicalExecution";
  if (domain === "physical") return "physicalExecution";
  if (domain === "tactical") return "offBallMovement";
  return "decisionMaking";
}

export interface PositionScoutBrief {
  label: string;
  coreFocus: string;
  coreAttributes: readonly PlayerAttribute[];
}

export const POSITION_SCOUT_BRIEFS: Record<Position, PositionScoutBrief> = {
  GK: {
    label: "Goalkeeper",
    coreFocus: "Shot stopping, command of area, anticipation & calm distribution",
    coreAttributes: ["positioning", "anticipation", "composure", "jumping", "passing"],
  },
  CB: {
    label: "Centre-Back",
    coreFocus: "Defensive positioning, tackling, aerial duels & composure on the ball",
    coreAttributes: ["positioning", "tackling", "marking", "defensiveAwareness", "heading", "strength", "pace", "composure"],
  },
  LB: {
    label: "Left-Back",
    coreFocus: "1v1 defending, recovery pace, positioning & flank crossing",
    coreAttributes: ["positioning", "tackling", "pace", "crossing", "stamina", "marking", "anticipation"],
  },
  RB: {
    label: "Right-Back",
    coreFocus: "1v1 defending, recovery pace, positioning & flank crossing",
    coreAttributes: ["positioning", "tackling", "pace", "crossing", "stamina", "marking", "anticipation"],
  },
  CDM: {
    label: "Holding Mid",
    coreFocus: "Screening lanes, tackling, anticipation & press-resistant passing",
    coreAttributes: ["positioning", "tackling", "anticipation", "passing", "composure", "defensiveAwareness", "workRate"],
  },
  CM: {
    label: "Central Mid",
    coreFocus: "Passing range, first touch, vision, work rate & decision making",
    coreAttributes: ["passing", "firstTouch", "vision", "decisionMaking", "stamina", "workRate", "composure"],
  },
  CAM: {
    label: "Attacking Mid",
    coreFocus: "Vision, final pass, first touch on the half-turn & composure",
    coreAttributes: ["vision", "passing", "firstTouch", "dribbling", "decisionMaking", "composure", "finishing"],
  },
  LW: {
    label: "Left Winger",
    coreFocus: "1v1 dribbling, pace, crossing, off-ball runs & final ball",
    coreAttributes: ["dribbling", "pace", "crossing", "agility", "firstTouch", "offTheBall", "finishing"],
  },
  RW: {
    label: "Right Winger",
    coreFocus: "1v1 dribbling, pace, crossing, off-ball runs & final ball",
    coreAttributes: ["dribbling", "pace", "crossing", "agility", "firstTouch", "offTheBall", "finishing"],
  },
  ST: {
    label: "Striker",
    coreFocus: "Finishing, box movement, first touch, composure & aerial hold-up",
    coreAttributes: ["finishing", "shooting", "offTheBall", "firstTouch", "composure", "heading", "pace", "strength"],
  },
};

export function isCoreAttributeForPosition(
  position: Position | undefined,
  attribute: PlayerAttribute,
): boolean {
  if (!position) return false;
  return POSITION_SCOUT_BRIEFS[position].coreAttributes.includes(attribute);
}

interface ShowcaseScenario {
  id: string;
  positions: readonly Position[];
  phase: FieldworkPhase;
  area: FieldArea;
  testedAttribute: PlayerAttribute;
  animationType: PitchAnimationType;
  teammatePositions: readonly [Position, Position];
  opponentPositions: readonly [Position, Position];
  contextSkills: readonly PlayerAttribute[];
  setup: string;
  outcomes: readonly [
    { action: string; outcome: string },
    { action: string; outcome: string },
  ];
}

/**
 * High-clarity football showcase scenarios filling in missing concrete skills
 * (Crossing, Finishing, Shooting, First Touch, Heading, Composure, Agility, Pace, Tackling, Passing).
 * Outcomes are strictly neutral prose — no spoiler labels — so the scout reads the play and judges.
 */
const SHOWCASE_SCENARIOS: readonly ShowcaseScenario[] = [
  {
    id: "showcase-whipped-cross",
    positions: ["LW", "RW", "LB", "RB"],
    phase: "box",
    area: "byline",
    testedAttribute: "crossing",
    animationType: "cross",
    teammatePositions: ["ST", "CM"],
    opponentPositions: ["LB", "CB"],
    contextSkills: ["crossing", "vision", "pace", "offTheBall", "decisionMaking"],
    setup: "Space opens along the flank as the striker and midfielder attack the penalty box.",
    outcomes: [
      {
        action: "{actor} opens their body and whips a curling early cross between the keeper and back line.",
        outcome: "The striker meets the delivery cleanly on the stride six yards out.",
      },
      {
        action: "{actor} swings a hurried cross off their back foot without lifting their head.",
        outcome: "The ball sails high over the far post and drops behind the goal line.",
      },
    ],
  },
  {
    id: "showcase-cutback-delivery",
    positions: ["LW", "RW", "LB", "RB", "CAM"],
    phase: "box",
    area: "byline",
    testedAttribute: "crossing",
    animationType: "cross",
    teammatePositions: ["CAM", "ST"],
    opponentPositions: ["RB", "CB"],
    contextSkills: ["crossing", "passing", "composure", "dribbling", "vision"],
    setup: "A diagonal switch releases {actor} near the byline with a late runner arriving at the edge of the box.",
    outcomes: [
      {
        action: "{actor} holds for half a beat, spots the late arrival, and rolls a weighted cutback into their path.",
        outcome: "The midfielder strikes first time with the entire penalty area opened up.",
      },
      {
        action: "{actor} drills a flat cross straight across the near post without checking the cutback lane.",
        outcome: "The first centre-back clears easily while the free runner throws up their hands.",
      },
    ],
  },
  {
    id: "showcase-1v1-finish",
    positions: ["ST", "LW", "RW", "CAM"],
    phase: "box",
    area: "box",
    testedAttribute: "finishing",
    animationType: "finish",
    teammatePositions: ["CAM", "RW"],
    opponentPositions: ["GK", "CB"],
    contextSkills: ["finishing", "composure", "firstTouch", "offTheBall", "shooting"],
    setup: "A slide-rule pass slips {actor} clear on goal as the opposing goalkeeper narrows the angle.",
    outcomes: [
      {
        action: "{actor} lets the ball roll across their stride and opens their instep smoothly toward the far corner.",
        outcome: "The low finish beats the keeper's outstretched boot and nestles inside the post.",
      },
      {
        action: "{actor} rushes the swing while leaning back under the keeper's advance.",
        outcome: "The hurried effort clips the keeper's shins and balloons harmlessly wide.",
      },
    ],
  },
  {
    id: "showcase-edge-strike",
    positions: ["ST", "CAM", "LW", "RW", "CM"],
    phase: "box",
    area: "central",
    testedAttribute: "shooting",
    animationType: "finish",
    teammatePositions: ["ST", "CM"],
    opponentPositions: ["GK", "CDM"],
    contextSkills: ["shooting", "finishing", "balance", "firstTouch", "composure"],
    setup: "A cleared corner drops loose on the edge of the area with defenders scrambling out.",
    outcomes: [
      {
        action: "{actor} sets their standing foot quickly and drives a clean half-volley through traffic.",
        outcome: "The dipping strike forces the goalkeeper into a desperate fingertip save at the top corner.",
      },
      {
        action: "{actor} swings wildly across the bouncing ball while off balance.",
        outcome: "The shanked shot slices wide of the corner flag as teammates reset.",
      },
    ],
  },
  {
    id: "showcase-silky-touch",
    positions: ["CM", "CAM", "CDM", "LW", "RW", "ST"],
    phase: "progression",
    area: "central",
    testedAttribute: "firstTouch",
    animationType: "firstTouchTurn",
    teammatePositions: ["CB", "ST"],
    opponentPositions: ["CDM", "CM"],
    contextSkills: ["firstTouch", "composure", "agility", "balance", "passing"],
    setup: "A fizzed 30-yard diagonal drops toward {actor} with an opposing midfielder closing rapidly at their back.",
    outcomes: [
      {
        action: "{actor} cushions the ball dead on the outside of their boot and glides away on the half-turn.",
        outcome: "The pressing marker slides past thin air as {actor} drives into open midfield.",
      },
      {
        action: "{actor} stabs at the arriving pass with a stiff ankle.",
        outcome: "The heavy touch ricochets four yards away straight into the opponent's counter-press.",
      },
    ],
  },
  {
    id: "showcase-through-ball",
    positions: ["CM", "CAM", "CDM", "LB", "RB", "CB"],
    phase: "progression",
    area: "central",
    testedAttribute: "passing",
    animationType: "throughBall",
    teammatePositions: ["ST", "CM"],
    opponentPositions: ["CB", "CDM"],
    contextSkills: ["passing", "vision", "decisionMaking", "composure", "firstTouch"],
    setup: "Two centre-backs hold a narrow line while a teammate curves a sprint into the right channel.",
    outcomes: [
      {
        action: "{actor} disguises the pass with their hips and threads a weighted reverse ball between both defenders.",
        outcome: "The runner collects in full stride without breaking rhythm.",
      },
      {
        action: "{actor} telegraphs the lane and underhits the pass along the grass.",
        outcome: "The near centre-back steps across easily to intercept and launch a counter.",
      },
    ],
  },
  {
    id: "showcase-wing-1v1-dribble",
    positions: ["LW", "RW", "CAM", "ST"],
    phase: "progression",
    area: "wide",
    testedAttribute: "dribbling",
    animationType: "dribble1v1",
    teammatePositions: ["ST", "LB"],
    opponentPositions: ["RB", "CB"],
    contextSkills: ["dribbling", "agility", "pace", "balance", "firstTouch"],
    setup: "{actor} isolates the opposing fullback one-on-one near the touchline with no cover behind.",
    outcomes: [
      {
        action: "{actor} drops a sharp shoulder feint inside, then bursts past on the outside at full speed.",
        outcome: "The fullback is left grasping at shirts as {actor} storms into the penalty box.",
      },
      {
        action: "{actor} pushes the ball too far ahead on a predictable straight line.",
        outcome: "The defender reads the touch easily and shepherds the ball out for a goal kick.",
      },
    ],
  },
  {
    id: "showcase-aerial-duel",
    positions: ["CB", "ST", "CDM", "LB", "RB"],
    phase: "restart",
    area: "box",
    testedAttribute: "heading",
    animationType: "cross",
    teammatePositions: ["GK", "CB"],
    opponentPositions: ["ST", "RW"],
    contextSkills: ["heading", "jumping", "strength", "positioning", "anticipation"],
    setup: "A high floated delivery hangs above the six-yard line with an opposing jumper contesting the flight.",
    outcomes: [
      {
        action: "{actor} times the leap early, holds their frame in the air, and directs a firm downward header.",
        outcome: "The duel is won decisively, steering the ball cleanly out of danger.",
      },
      {
        action: "{actor} misjudges the flight and jumps a fraction too early beneath the ball.",
        outcome: "The opponent towers over them unchallenged to win a clean header.",
      },
    ],
  },
  {
    id: "showcase-recovery-pace",
    positions: ["CB", "LB", "RB", "CDM", "CM"],
    phase: "recovery",
    area: "wide",
    testedAttribute: "pace",
    animationType: "recoverySprint",
    teammatePositions: ["CB", "GK"],
    opponentPositions: ["LW", "ST"],
    contextSkills: ["pace", "stamina", "positioning", "tackling", "workRate"],
    setup: "A sudden turnover sends a rapid opposing winger sprinting into forty yards of open grass.",
    outcomes: [
      {
        action: "{actor} opens their stride immediately, eats up the head start, and slides cleanly across the runner's path.",
        outcome: "The counterattack dies before the winger can even lift their head for a cross.",
      },
      {
        action: "{actor} strains on heavy legs trying to close the gap from five yards back.",
        outcome: "The attacker pulls clear by three lengths and reaches the penalty area unchecked.",
      },
    ],
  },
  {
    id: "showcase-defensive-tackle",
    positions: ["CB", "LB", "RB", "CDM", "CM"],
    phase: "recovery",
    area: "central",
    testedAttribute: "tackling",
    animationType: "defendDuel",
    teammatePositions: ["CB", "CDM"],
    opponentPositions: ["CAM", "ST"],
    contextSkills: ["tackling", "positioning", "anticipation", "strength", "marking"],
    setup: "An opposing playmaker drives directly at the back line looking to shift past into shooting range.",
    outcomes: [
      {
        action: "{actor} stays patient on the toes, waits for the slightly loose touch, and snaps in a crisp standing tackle.",
        outcome: "Possession is won cleanly without conceding a foul and play restarts forward.",
      },
      {
        action: "{actor} dives in too early off their front foot.",
        outcome: "The carrier shifts the ball a yard sideways, leaving {actor} on the turf with the goal exposed.",
      },
    ],
  },
  {
    id: "showcase-back-post-marking",
    positions: ["CB", "LB", "RB", "CDM"],
    phase: "recovery",
    area: "box",
    testedAttribute: "positioning",
    animationType: "defendDuel",
    teammatePositions: ["CB", "GK"],
    opponentPositions: ["RW", "ST"],
    contextSkills: ["positioning", "marking", "defensiveAwareness", "anticipation", "tackling"],
    setup: "Play switches rapidly to the opposite flank while an opposing attacker peels off {actor}'s blind shoulder.",
    outcomes: [
      {
        action: "{actor} checks both shoulders early, tucks inside goalside, and shuts off the back-post lane before the pass arrives.",
        outcome: "The wide carrier has nowhere to cross and is forced to recycle backward.",
      },
      {
        action: "{actor} gets caught ball-watching as the attacker ghosts into the blind side.",
        outcome: "The clipped diagonal finds the runner completely unmarked inside the box.",
      },
    ],
  },
  {
    id: "showcase-press-composure",
    positions: ["CB", "CDM", "CM", "GK", "LB", "RB"],
    phase: "buildup",
    area: "central",
    testedAttribute: "composure",
    animationType: "firstTouchTurn",
    teammatePositions: ["CM", "LB"],
    opponentPositions: ["ST", "CAM"],
    contextSkills: ["composure", "passing", "decisionMaking", "firstTouch", "vision"],
    setup: "Two opposing forwards sprint full-tilt to trap {actor} near the edge of their own penalty area.",
    outcomes: [
      {
        action: "{actor} keeps calm, invites the nearest presser in, and clips a poised pass over them to the free midfielder.",
        outcome: "The entire opposing press is bypassed in a single calm movement.",
      },
      {
        action: "{actor} panics as footsteps close and slices a rushed clearance straight down the middle.",
        outcome: "The ball lands directly at an opposing midfielder's feet twenty yards from goal.",
      },
    ],
  },
  {
    id: "showcase-keeper-claim",
    positions: ["GK"],
    phase: "box",
    area: "box",
    testedAttribute: "positioning",
    animationType: "keeperAction",
    teammatePositions: ["CB", "RB"],
    opponentPositions: ["ST", "LW"],
    contextSkills: ["positioning", "anticipation", "jumping", "composure", "passing"],
    setup: "A whipped inswinging free kick bends dangerously into a crowded six-yard box.",
    outcomes: [
      {
        action: "{actor} reads the flight instantly, charges decisively through traffic, and claims the ball at the highest point.",
        outcome: "The pressure vanishes immediately as {actor} looks up to spark a quick counter.",
      },
      {
        action: "{actor} hesitates on the goal line, takes two half-steps out, and tries to punch off-balance.",
        outcome: "The weak parry drops straight into a scramble six yards from an open net.",
      },
    ],
  },
];

const CONTEXT_BY_SKILL: Partial<Record<PlayerAttribute, readonly PlayerAttribute[]>> = {
  passing: ["passing", "vision", "decisionMaking", "firstTouch", "composure"],
  crossing: ["crossing", "vision", "passing", "offTheBall", "decisionMaking"],
  firstTouch: ["firstTouch", "composure", "agility", "balance", "dribbling"],
  dribbling: ["dribbling", "agility", "pace", "firstTouch", "balance"],
  finishing: ["finishing", "composure", "shooting", "offTheBall", "firstTouch"],
  shooting: ["shooting", "finishing", "balance", "composure", "firstTouch"],
  heading: ["heading", "jumping", "strength", "positioning", "anticipation"],
  tackling: ["tackling", "positioning", "anticipation", "strength", "marking"],
  pace: ["pace", "stamina", "agility", "workRate", "positioning"],
  agility: ["agility", "dribbling", "balance", "pace", "firstTouch"],
  strength: ["strength", "balance", "tackling", "heading", "stamina"],
  stamina: ["stamina", "workRate", "pace", "pressing", "positioning"],
  composure: ["composure", "decisionMaking", "firstTouch", "passing", "vision"],
  positioning: ["positioning", "defensiveAwareness", "anticipation", "marking", "decisionMaking"],
  decisionMaking: ["decisionMaking", "vision", "composure", "passing", "offTheBall"],
  anticipation: ["anticipation", "positioning", "defensiveAwareness", "tackling", "pace"],
  workRate: ["workRate", "stamina", "pressing", "pace", "teamwork"],
  vision: ["vision", "passing", "decisionMaking", "composure", "offTheBall"],
  offTheBall: ["offTheBall", "anticipation", "pace", "decisionMaking", "finishing"],
  marking: ["marking", "positioning", "defensiveAwareness", "tackling", "strength"],
  pressing: ["pressing", "workRate", "anticipation", "pace", "tackling"],
  defensiveAwareness: ["defensiveAwareness", "positioning", "marking", "anticipation", "tackling"],
  teamwork: ["teamwork", "passing", "offTheBall", "workRate", "decisionMaking"],
};

function inferAnimationType(problem: FieldworkProblem): PitchAnimationType {
  if (problem.position === "GK") return "keeperAction";
  if (problem.skill === "crossing" || problem.skill === "heading") return "cross";
  if (problem.skill === "finishing" || problem.skill === "shooting") return "finish";
  if (problem.skill === "dribbling" || problem.skill === "agility") return "dribble1v1";
  if (problem.skill === "firstTouch" || problem.skill === "composure") return "firstTouchTurn";
  if (problem.skill === "tackling" || problem.skill === "marking" || problem.skill === "defensiveAwareness") {
    return "defendDuel";
  }
  if (problem.phase === "recovery" || problem.skill === "pace" || problem.skill === "workRate" || problem.skill === "stamina") {
    return "recoverySprint";
  }
  if (problem.phase === "box" && ["ST", "LW", "RW", "CAM"].includes(problem.position)) {
    return problem.skill === "offTheBall" ? "finish" : "cross";
  }
  if (problem.phase === "press" || problem.skill === "pressing" || problem.skill === "positioning") {
    return "defendDuel";
  }
  return "throughBall";
}

const SMALL_SIDED_SAFE_SHOWCASE_IDS = new Set([
  "showcase-1v1-finish",
  "showcase-wing-1v1-dribble",
  "showcase-defensive-tackle",
  "showcase-through-ball",
  "showcase-press-composure",
]);

function bindActorName(
  sentence: string,
  actorTag: string,
  allowRoleLeadSubstitution = false,
): string {
  const cleaned = sentence.trim();
  if (!cleaned) return "";
  if (cleaned.includes("{actor}")) {
    return cleaned.replaceAll("{actor}", actorTag);
  }
  if (!allowRoleLeadSubstitution) {
    return cleaned;
  }
  const roleLead =
    /^(?:The|A|An) (?:holder|winger|wide player|wide forward|keeper|goalkeeper|fullback|full-back|right back|right-back|left back|left-back|centre-back|centre back|center back|centre half|defender|midfielder|playmaker|forward|attacker|centre-forward|striker|carrier|receiver|passer|runner|covering player|recovering player|pivot|number six|number eight|number nine|number ten|ten|six|eight)\b/i;
  if (roleLead.test(cleaned)) {
    return cleaned.replace(roleLead, actorTag);
  }
  return cleaned;
}

export interface ResolveTacticalClipOptions {
  /** True on 5v5 / street / futsal grounds to omit 11v11 big-pitch showcase prose. */
  smallSided?: boolean;
}

export interface ResolvedTacticalClip {
  clipKey: string;
  actorName: string;
  actorShortName: string;
  actorShirt: string;
  /** The player's natural position on their profile (e.g. RB). */
  actorPosition?: Position;
  /** The tactical role/position they are executing in THIS match passage (e.g. RB or out-of-position LB). */
  playingRole: Position;
  /** True when the player is executing a passage outside their natural profile position. */
  outOfPosition: boolean;
  /** Human-readable core scouting expectations for this position (e.g. defender vs striker). */
  positionRoleLabel: string;
  positionCoreFocus: string;
  /** Positions of the two visible teammates and two visible opponents in this clip. */
  teammatePositions: readonly [Position, Position];
  opponentPositions: readonly [Position, Position];
  actorSide: "Home" | "Away";
  phase: FieldworkPhase;
  area: FieldArea;
  animationType: PitchAnimationType;
  setup: string;
  action: string;
  outcome: string;
  /** Real football skills relevant to THIS exact play (shuffled deterministically, no spoiler order). */
  contextSkills: PlayerAttribute[];
  /** Hidden ground truth for Hindsight / Tape Review — NEVER shown live on touchline! */
  testedAttribute: PlayerAttribute;
  actualResolution: 0 | 1;
  isShowcase: boolean;
}

function pickTwoPositions(list: readonly Position[] | undefined, fallback: readonly [Position, Position]): readonly [Position, Position] {
  if (!list || list.length === 0) return fallback;
  return [list[0]!, list[1] ?? fallback[1]];
}

function resolveShowcaseIdForFact(
  visit: FieldVisitAccount,
  fact: WitnessedFieldAccount,
  players: Record<string, Player> | undefined,
  options: ResolveTacticalClipOptions | undefined,
  excludeShowcaseIds: ReadonlySet<string>,
): ShowcaseScenario | null {
  if (!fact.subject) return null;
  if (fact.vantage !== "wide" && fact.vantage !== "actor") return null;
  const player = fact.subject.playerId ? players?.[fact.subject.playerId] : undefined;
  const problem = fact.problemId ? getFieldworkProblem(fact.problemId) : undefined;
  const effectivePosition: Position = player?.position ?? problem?.position ?? "CM";
  const matchingShowcases = SHOWCASE_SCENARIOS.filter(
    (s) =>
      s.positions.includes(effectivePosition)
      && !excludeShowcaseIds.has(s.id)
      && (!options?.smallSided || SMALL_SIDED_SAFE_SHOWCASE_IDS.has(s.id)),
  );
  if (matchingShowcases.length === 0) return null;
  const clipRng = createRNG(`tactical-clip:v1:${fact.factId}`);
  // Keep showcase overrides at ~18% so the 86-problem authored football catalogue drives most plays.
  if (!clipRng.chance(0.18)) return null;
  return clipRng.pick(matchingShowcases);
}

/**
 * Resolves a witnessed fieldwork fact into a crystal-clear, named 3-beat tactical clip
 * with positional role context (in-position vs out-of-position, core job, teammate/opponent positions),
 * context-matched football skills, and animated pitch choreography.
 */
export function resolveTacticalClip(
  visit: FieldVisitAccount,
  fact: WitnessedFieldAccount,
  players?: Record<string, Player>,
  options?: ResolveTacticalClipOptions,
): ResolvedTacticalClip | null {
  if (!fact.subject) return null;

  const shirtRecord = visit.participants.find((p) => p.alias === fact.subject!.alias);
  const rawLabel = fact.subject.label;
  const baseName = rawLabel.split("·")[0]?.trim() || rawLabel;
  const shirtNum = String(shirtRecord?.shirt ?? fact.subject.alias);
  const side: "Home" | "Away" = shirtRecord?.side ?? "Home";
  const player = fact.subject.playerId ? players?.[fact.subject.playerId] : undefined;
  const naturalPosition = player?.position;
  const actorTag = fact.subject.playerId ? baseName : `${side} #${shirtNum}`;

  const spell = visit.spells[fact.phaseIndex];
  const incident = spell?.incidents.find(
    (item) =>
      item.problemId === fact.problemId
      && (String(fact.subject!.alias) === item.actorId
        || String(fact.subject!.alias) === item.partnerId
        || String(fact.subject!.alias) === item.opponentId),
  ) ?? spell?.incidents.find((item) => item.problemId === fact.problemId);

  const problem = fact.problemId ? getFieldworkProblem(fact.problemId) : undefined;
  const clipRng = createRNG(`tactical-clip:v1:${fact.factId}`);

  // Deterministically collect showcase IDs already shown in earlier passages of this visit
  // so no showcase template ever repeats within the same match.
  const usedShowcaseIds = new Set<string>();
  const earlierWitnessed = [...visit.witnessed]
    .filter((w) => w.phaseIndex < fact.phaseIndex)
    .sort((a, b) => a.phaseIndex - b.phaseIndex);
  for (const earlier of earlierWitnessed) {
    const earlierFact = earlier.facts[0];
    if (!earlierFact) continue;
    const earlierShowcase = resolveShowcaseIdForFact(
      visit,
      earlierFact,
      players,
      options,
      usedShowcaseIds,
    );
    if (earlierShowcase) usedShowcaseIds.add(earlierShowcase.id);
  }

  const effectivePosition: Position = naturalPosition ?? problem?.position ?? "CM";
  const showcaseScenario = resolveShowcaseIdForFact(
    visit,
    fact,
    players,
    options,
    usedShowcaseIds,
  );

  if (showcaseScenario) {
    const scenario = showcaseScenario;
    const attrValue = player?.attributes?.[scenario.testedAttribute] ?? 10;
    const successChance = Math.max(0.18, Math.min(0.84, 0.5 + (attrValue - 10) / 26));
    const resolution: 0 | 1 = clipRng.chance(successChance) ? 0 : 1;
    const branch = scenario.outcomes[resolution];
    const shuffledSkills = clipRng.shuffle([...scenario.contextSkills]);
    const roleBrief = POSITION_SCOUT_BRIEFS[effectivePosition];

    return {
      clipKey: `${fact.factId}:${scenario.id}:${resolution}`,
      actorName: baseName,
      actorShortName: baseName.split(" ").slice(-1)[0] ?? baseName,
      actorShirt: shirtNum,
      actorPosition: naturalPosition ?? effectivePosition,
      playingRole: effectivePosition,
      outOfPosition: false,
      positionRoleLabel: roleBrief.label,
      positionCoreFocus: roleBrief.coreFocus,
      teammatePositions: scenario.teammatePositions,
      opponentPositions: scenario.opponentPositions,
      actorSide: side,
      phase: scenario.phase,
      area: scenario.area,
      animationType: effectivePosition === "GK" ? "keeperAction" : scenario.animationType,
      setup: bindActorName(scenario.setup, actorTag, false),
      action: bindActorName(branch.action, actorTag, false),
      outcome: bindActorName(branch.outcome, actorTag, false),
      contextSkills: shuffledSkills,
      testedAttribute: scenario.testedAttribute,
      actualResolution: resolution,
      isShowcase: true,
    };
  }

  if (problem && incident) {
    const resolution = incident.resolution;
    const branch = problem.resolutions[resolution];
    const isOffBallVantage = fact.vantage === "partner" || fact.vantage === "opponent";
    const testedAttribute: PlayerAttribute = isOffBallVantage ? "offTheBall" : problem.skill;
    const baseContext = CONTEXT_BY_SKILL[testedAttribute] ?? [
      testedAttribute,
      "decisionMaking",
      "positioning",
      "passing",
      "composure",
    ];
    const uniqueSkills = Array.from(new Set<PlayerAttribute>([testedAttribute, ...baseContext])).slice(0, 5);
    const shuffledSkills = clipRng.shuffle(uniqueSkills);
    const playingRole: Position = isOffBallVantage
      ? (naturalPosition ?? problem.position)
      : problem.position;
    const outOfPosition = Boolean(!isOffBallVantage && naturalPosition && naturalPosition !== playingRole);
    const roleBrief = POSITION_SCOUT_BRIEFS[playingRole];

    const mainActorRecord = isOffBallVantage
      ? visit.participants.find((p) => String(p.alias) === incident.actorId)
      : undefined;
    const mainActorTag = mainActorRecord
      ? (mainActorRecord.playerId
          ? (mainActorRecord.label.split("·")[0]?.trim() || mainActorRecord.label)
          : `${mainActorRecord.side} #${mainActorRecord.shirt}`)
      : actorTag;

    const setup = isOffBallVantage
      ? bindActorName(problem.opening, mainActorTag, true)
      : bindActorName(problem.opening, actorTag, true);
    const action = isOffBallVantage
      ? fact.text
      : bindActorName(branch.decision, actorTag, true);
    const outcome = isOffBallVantage
      ? bindActorName(branch.consequence, mainActorTag, false)
      : bindActorName(branch.consequence, actorTag, false);

    return {
      clipKey: `${fact.factId}:${problem.id}:${resolution}`,
      actorName: baseName,
      actorShortName: baseName.split(" ").slice(-1)[0] ?? baseName,
      actorShirt: shirtNum,
      actorPosition: naturalPosition ?? playingRole,
      playingRole,
      outOfPosition,
      positionRoleLabel: roleBrief.label,
      positionCoreFocus: roleBrief.coreFocus,
      teammatePositions: pickTwoPositions(problem.partners, ["CM", "CB"]),
      opponentPositions: pickTwoPositions(problem.opponents, ["ST", "LW"]),
      actorSide: side,
      phase: problem.phase,
      area: openingFieldArea(problem.id) ?? "central",
      animationType: playingRole === "GK" ? "keeperAction" : inferAnimationType(problem),
      setup,
      action,
      outcome,
      contextSkills: shuffledSkills,
      testedAttribute,
      actualResolution: resolution,
      isShowcase: false,
    };
  }

  const fallbackPos: Position = naturalPosition ?? "CM";
  const fallbackBrief = POSITION_SCOUT_BRIEFS[fallbackPos];
  return {
    clipKey: fact.factId,
    actorName: baseName,
    actorShortName: baseName.split(" ").slice(-1)[0] ?? baseName,
    actorShirt: shirtNum,
    actorPosition: fallbackPos,
    playingRole: fallbackPos,
    outOfPosition: false,
    positionRoleLabel: fallbackBrief.label,
    positionCoreFocus: fallbackBrief.coreFocus,
    teammatePositions: ["CM", "ST"],
    opponentPositions: ["CB", "CDM"],
    actorSide: side,
    phase: "progression",
    area: "central",
    animationType: fallbackPos === "GK" ? "keeperAction" : "throughBall",
    setup: `${actorTag} is involved in live play.`,
    action: fact.text,
    outcome: "",
    contextSkills: ["passing", "firstTouch", "positioning", "composure", "pace"],
    testedAttribute: "decisionMaking",
    actualResolution: 0,
    isShowcase: false,
  };
}
