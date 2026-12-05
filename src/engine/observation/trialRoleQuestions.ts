import type { PlayerAttribute, Position, ScoutingQuestionId } from "../core/types";

const backPost = { request: "defend the back post when the ball comes from the opposite wing", skill: "marking", lens: "movement" } as const;
const wing = { request: "receive under pressure and get past the first defender", skill: "dribbling", lens: "pressure" } as const;
export const vacancyBrief = {
  GK: { request: "read a cross before committing to the catch", skill: "anticipation", lens: "decisions" },
  CB: { request: "track the runner when the line steps out", skill: "defensiveAwareness", lens: "movement" },
  RB: backPost, LB: backPost, RW: wing, LW: wing,
  CDM: { request: "protect the centre when a teammate loses possession", skill: "positioning", lens: "movement" },
  CM: { request: "receive on the turn and find an outlet under pressure", skill: "firstTouch", lens: "pressure" },
  CAM: { request: "spot the spare runner between the lines", skill: "vision", lens: "decisions" },
  ST: { request: "separate from a marker before the delivery", skill: "offTheBall", lens: "movement" },
} as const satisfies Record<Position, { request: string; skill: PlayerAttribute; lens: ScoutingQuestionId }>;

export type TrialRoleQuestion = `trial-${Position}`;
export function trialRoleQuestion(position: Position): TrialRoleQuestion { return `trial-${position}`; }
export function questionRole(question: string): Position | undefined {
  const position = question.slice(6);
  return question.startsWith("trial-") && Object.hasOwn(vacancyBrief, position) ? position as Position : undefined;
}
export const trialRoleLabels = Object.fromEntries(Object.entries(vacancyBrief).map(([p,b]) =>
  ["trial-" + p, "Can the player " + b.request + "?"])) as Record<TrialRoleQuestion,string>;
export const trialRoleLenses = Object.fromEntries(Object.entries(vacancyBrief).map(([p,b]) =>
  ["trial-" + p,b.lens])) as Record<TrialRoleQuestion,ScoutingQuestionId>;
