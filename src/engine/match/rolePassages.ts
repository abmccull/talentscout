import type { MatchRolePassage, PlayerAttribute, Position } from "../core/types";
import type { RNG } from "../rng";
import { describeFieldworkIncident, getFieldworkProblem, isFieldworkIncident } from "../fieldwork/incidents";
import type { MatchAppearance } from "./simulatedEvents";
import { trialRoutes } from "../reports/trialFootball";

type PassageText = readonly [completed: string, brokenDown: string];
type Alternatives = readonly [PassageText, PassageText];

const backPost: Alternatives = [
  ["got between the far-post runner and the cross. The ball ran out beyond the runner", "watched the cross and let the far-post runner get goalside"],
  ["recovered inside the far-post runner before the delivery arrived", "turned after the far-post runner had already crossed the defender's path"],
];
const wing: Alternatives = [
  ["received with a marker closing, took the ball across the body and escaped into space", "received with the marker closing and took the first touch back towards the challenge"],
  ["rolled the marker on the first touch and opened a cutback to an unmarked teammate in shooting space", "tried to turn under pressure. The marker shut off the cutback to the free teammate"],
];
const actions: Record<Position, Alternatives> = {
  GK: [
    ["stepped out behind the crowd and gathered the cross before the runner arrived", "started out for the cross, stopped and left the runner first to the delivery"],
    ["waited for the cross to clear the near crowd and held it on the far side", "waited under the cross and let the delivery travel past both gloves"],
  ],
  CB: [
    ["dropped with the runner as the line stepped out. The passer turned back", "stepped out with the line and lost the runner in behind"],
    ["tracked the runner across the stepping line until the passing lane closed", "turned towards the ball as the line stepped out and the runner got free"],
  ],
  LB: backPost, RB: backPost,
  CDM: [
    ["covered the central lane at the turnover and forced play towards the touchline", "chased the ball at the turnover and left a route straight through the centre"],
    ["angled the press after losing possession and shut off the forward pass", "pressed square after the turnover and let the ball carrier play through the middle"],
  ],
  CM: [
    ["received on the back foot under pressure and turned towards the open outlet", "needed a second touch to turn under pressure. The outlet was covered by then"],
    ["turned away from the press and released the spare runner into shooting space", "turned into pressure and missed the free runner before the shooting lane closed"],
  ],
  CAM: [
    ["spotted the spare runner between the lines and released the pass into shooting space", "looked up after the spare runner between the lines had lost the shooting angle"],
    ["drew the defender out and found the spare runner between the lines facing goal", "carried towards the marker until the passing lane to the spare runner closed"],
  ],
  LW: wing, RW: wing,
  ST: [
    ["checked short, then pulled clear of the marker before the delivery", "made the second run after the delivery and stayed on the marker's shoulder"],
    ["ran across the marker before the delivery and laid the ball into a teammate's shooting lane", "stayed behind the marker for the delivery and missed the layoff to the free teammate"],
  ],
};

export function isMatchRolePassage(value: unknown): value is MatchRolePassage {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<MatchRolePassage>;
  return typeof row.position === "string" && Object.hasOwn(actions, row.position)
    && typeof row.minute === "number" && Number.isInteger(row.minute) && row.minute >= 1 && row.minute <= 90
    && (row.route === 0 || row.route === 1) && typeof row.completed === "boolean"
    && (row.fieldwork === undefined || (isFieldworkIncident(row.fieldwork)
      && getFieldworkProblem(row.fieldwork.problemId)?.position === row.position && row.completed === (row.fieldwork.resolution === 0)));
}

const matchups: Record<Position, readonly Position[]> = {
  GK: ["ST","CAM","LW","RW"], CB: ["ST","CAM"], LB: ["RW","RB"], RB: ["LW","LB"],
  CDM: ["CAM","CM"], CM: ["CDM","CM"], CAM: ["CDM","CB"], LW: ["RB"], RW: ["LB"], ST: ["CB"],
};

/** The world plays the contest once. A return booking, attendance and scout's ability never enter this roll. */
export function playRolePassage(rng: RNG, appearance: MatchAppearance, position: Position, opposing: MatchAppearance[],
  matchPositions?: Readonly<Record<string, Position>>): MatchRolePassage | undefined {
  const { entered, left, dismissed, player } = appearance;
  const last = left === 90 && !dismissed ? 90 : left - 1;
  if (last <= entered || !rng.chance(0.55 * (last - entered) / 90)) return;
  const minute = rng.nextInt(entered + 1, last);
  const opposition = opposing.filter(a => a.player.position !== "GK" && a.entered < minute &&
    (minute < a.left || (minute === 90 && a.left === 90 && !a.dismissed)));
  if (!opposition.length) return;
  const nearby = opposition.filter(a => matchups[position].includes(matchPositions?.[a.player.id] ?? a.player.position));
  const opponent = rng.pick(nearby.length ? nearby : opposition).player;
  const route = rng.chance(0.5) ? 0 : 1;
  const [first, second] = trialRoutes[position][route].skills;
  const opponentSkill: PlayerAttribute = ["GK","CB","LB","RB","CDM"].includes(position) ? "offTheBall" : "marking";
  const execution = (player.attributes[first] + player.attributes[second]) / 2;
  const resistance = (opponent.attributes[opponentSkill] + opponent.attributes.anticipation) / 2;
  if (!Number.isFinite(execution) || !Number.isFinite(resistance)) return;
  const probability = Math.max(0.20, Math.min(0.80, 0.5 + (execution - resistance) / 25));
  return { minute, position, route, completed: rng.chance(probability) };
}

export function describeRolePassage(action: MatchRolePassage): string {
  if (action.fieldwork) return "was observed in this passage. " + describeFieldworkIncident(action.fieldwork, "actor").replace(/\.$/, "");
  return actions[action.position][action.route][action.completed ? 0 : 1];
}

/** A cross and a shot are different handling questions. A cleared passing lane need not create a shooting opportunity. */
export function rolePassageAnswers(passage: MatchRolePassage, question: string): boolean {
  if (passage.fieldwork) {
    const problem = getFieldworkProblem(passage.fieldwork.problemId);
    return problem !== undefined && (question === problem.briefId || problem.questions.includes(question));
  }
  const { position, route } = passage;
  if (question === "trial-" + position) return true;
  if ((position === "LB" || position === "RB") && (question === "trial-LB" || question === "trial-RB")) return true;
  if ((position === "LW" || position === "RW") && (question === "trial-LW" || question === "trial-RW")) return true;
  if (question === "defensiveIntervention") return ["CB", "LB", "RB", "CDM"].includes(position);
  if (question === "receivingPressure" || question === "firstTouch") return ["LW", "RW", "CM"].includes(position);
  return question === "chanceCreation" && (position === "CAM" || (route === 1 && ["LW","RW","ST","CM"].includes(position)));
}
