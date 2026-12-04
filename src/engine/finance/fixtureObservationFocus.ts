import type { GameState, MatchPlayerStats, PlayerAttribute, Position } from "../core/types";
import { createRNG } from "../rng";
import { vacancyBrief } from "../observation/trialRoleQuestions";

// A question for the next scout. The estimate never establishes a particular action or its cause.
const questions = {
  defensiveAwareness: ["Defensive awareness", "Watch who goes with the runner when the defensive line steps forward."],
  positioning: ["Positioning", "Watch the starting position when a second cross comes in."],
  firstTouch: ["First touch", "Watch which foot takes the ball when the defender closes from the other side."],
  agility: ["Agility", "Watch how quickly the keeper resets if the ball changes direction."],
  passing: ["Passing", "Check the weight of the outlet when the nearest option is marked."],
  marking: ["Marking", "Track the distance to a runner when the ball moves to the far side."],
  tackling: ["Tackling", "Watch the choice between stepping in and delaying the attacker."],
  heading: ["Heading", "Compare the direction of the header with the options available at take-off."],
  anticipation: ["Anticipation", "Look for the first movement before a passing lane opens."],
  crossing: ["Crossing", "Check the delivery against the positions of the runners in the box."],
  dribbling: ["Dribbling", "See whether the player can change direction when the defender holds position."],
  vision: ["Vision", "Watch for recognition of a runner outside the nearest passing lane."],
  offTheBall: ["Movement off the ball", "Follow the timing of the run relative to the defender’s last step."],
  finishing: ["Finishing", "Compare the choice of finish with the angle and the keeper’s position."],
} as const satisfies Partial<Record<PlayerAttribute, readonly [string, string]>>;
type Focus = keyof typeof questions;

const wideDefender: readonly Focus[] = ["marking", "crossing", "tackling"];
const wideForward: readonly Focus[] = ["firstTouch", "crossing", "dribbling", "offTheBall"];
const roles: Record<Position, readonly Focus[]> = {
  GK: ["positioning", "agility", "passing"], CB: ["marking", "tackling", "heading"],
  LB: wideDefender, RB: wideDefender, CDM: ["anticipation", "passing", "tackling"],
  CM: ["passing", "vision", "firstTouch"], CAM: ["vision", "offTheBall", "firstTouch"],
  LW: wideForward, RW: wideForward, ST: ["finishing", "offTheBall", "heading", "firstTouch"],
};
const recordedActions: ReadonlyArray<readonly [keyof MatchPlayerStats, Focus]> = [
  ["saves", "agility"], ["shots", "finishing"], ["goals", "finishing"], ["crosses", "crossing"],
  ["tackles", "tackling"], ["dribbles", "dribbling"], ["keyPasses", "vision"],
  ["assists", "passing"], ["interceptions", "anticipation"], ["aerialDuelsWon", "heading"],
];

export interface OrdinaryObservationContext {
  requestedRole?: Position;
  requestedFirstTouch?: boolean;
  fixturePosition?: Position;
  stats?: MatchPlayerStats;
  recheck: boolean;
}

export function coverageObservationFocus(state: GameState, visitId: string, playerId: string, position: Position,
  authorId: string, context?: OrdinaryObservationContext) {
  let attribute: Focus = position === "GK" ? "positioning" : "firstTouch";
  if (context) {
    const options = roles[context.fixturePosition ?? position];
    const previous = context.recheck && (state.finances?.staffWorkProducts ?? []).findLast(work =>
      work.playerId === playerId && work.employeeId !== authorId && options.some(a => a === work.fixtureVisit?.attribute));
    let prior = previous ? options.find(a => a === previous.fixtureVisit?.attribute) : undefined;
    if (context.recheck && !prior) {
      const watched = Object.values(state.observations ?? {}).findLast(o => o.playerId === playerId && o.scoutId === state.scout.id
        && o.attributeReadings.some(reading => options.some(a => a === reading.attribute)));
      prior = options.find(a => watched?.attributeReadings.some(reading => reading.attribute === a));
    }
    const evidenced = new Set(recordedActions.filter(([key]) => Number(context.stats?.[key] ?? 0) > 0).map(([, a]) => a));
    const available = options.filter(a => evidenced.has(a));
    attribute = prior || createRNG([state.seed, visitId, playerId, "observation-focus"].join("/")).pick(available.length ? available : options);
  }
  if (context?.requestedFirstTouch) attribute = "firstTouch";
  if (context?.requestedRole) attribute = vacancyBrief[context.requestedRole].skill;
  const [label, followUp] = questions[attribute];
  return { attribute, label, followUp };
}
