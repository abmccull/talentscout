import type { Player, PlayerAttribute, Position, HiddenAttribute } from "../core/types";
import { createRNG } from "../rng";

// Each route solves the same club exercise through a different football decision.
type Skill = Exclude<PlayerAttribute, HiddenAttribute>;
type Route = { skills: [Skill, Skill]; success: string; failure: string };
const route = (first: Skill, second: Skill, success: string, failure: string): Route =>
  ({ skills: [first, second], success, failure });
const backPost = [
  route("marking", "anticipation", "got goal-side before the cross and kept the runner off the ball", "picked up the far-post runner after the cross had passed overhead"),
  route("pace", "heading", "recovered across the runner and headed the far-post delivery clear", "chased the runner back but failed to reach the far-post delivery"),
] as const;
const wing = [
  route("firstTouch", "agility", "took the first touch across the defender and turned out before contact", "took the first touch into the defender’s reach and lost the turn"),
  route("strength", "dribbling", "held off the first challenge, rolled the defender and carried into space", "shielded the reception but lost the ball trying to roll the defender"),
] as const;
export const trialRoutes = {
  GK: [
    route("anticipation", "positioning", "stepped into the flight early and gathered the cross ahead of the runner", "started towards the delivery too late and let the runner reach it first"),
    route("jumping", "decisionMaking", "held position until the delivery cleared the crowd, then raised both hands to claim it", "waited for the delivery to clear the crowd and missed the moment to claim it"),
  ],
  CB: [
    route("defensiveAwareness", "positioning", "dropped off the stepping line and intercepted the through ball", "stepped with the line and left the runner clear behind it"),
    route("marking", "pace", "stayed with the runner’s shoulder and recovered before the runner could shoot", "followed the run but lost contact before the shot"),
  ],
  RB: backPost, LB: backPost,
  CDM: [
    route("positioning", "anticipation", "closed the central lane before the first pass after the turnover", "moved late to cover and allowed the first pass through the centre"),
    route("pressing", "tackling", "closed the ball carrier at the turnover and won the ball before the central pass", "pressed at the turnover but let the ball carrier play through the centre"),
  ],
  CM: [
    route("firstTouch", "passing", "took the ball on the back foot and released it beyond the press", "needed another touch and let the outlet close"),
    route("balance", "vision", "rolled away from contact and found the far-side outlet", "turned away from contact but lost sight of the outlet"),
  ],
  CAM: [
    route("vision", "passing", "found the spare runner between the lines with an early pass", "released the pass after the spare runner had been closed down"),
    route("dribbling", "decisionMaking", "drew the marker towards the ball before releasing the spare runner", "carried towards the marker until the runner’s passing lane closed"),
  ],
  RW: wing, LW: wing,
  ST: [
    route("offTheBall", "anticipation", "checked towards the ball and peeled away before the delivery", "started the second movement after the delivery had gone"),
    route("pace", "agility", "changed direction across the marker and reached the delivery first", "changed direction but let the marker contest the delivery"),
  ],
} as const satisfies Record<Position, readonly [Route, Route]>;

export interface TrialFootballVerdict { passed: boolean; detail: string }
function execution(player: Player, route: Route) {
  const [first, second] = route.skills.map(skill => player.attributes[skill]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return -Infinity;
  // Both parts of a move matter. One outstanding rating cannot complete both.
  return Math.min(first, second) * 0.65 + Math.max(first, second) * 0.35;
}

/** A dated club exercise. Its read-back describes only the session the coaches held. */
export function assessTrialFootball(
  seed: string | number, sessionId: string, position: Position, player: Player, incumbents: Player[], academy = false,
): TrialFootballVerdict {
  if (player.injured) return { passed: false, detail: "The player was unavailable for the reserved session." };
  const routes = trialRoutes[position];
  const best = (p: Player) => Math.max(...routes.map(path => execution(p, path)));
  if (!Number.isFinite(best(player))) return { passed: false, detail: "The coaches could not complete the role assessment during this session." };
  const standards = incumbents.map(best).filter(Number.isFinite);
  const standard = standards.length ? standards.reduce((sum, score) => sum + score, 0) / standards.length : academy ? 8 : 10;
  const chosen = execution(player, routes[0]) >= execution(player, routes[1]) ? routes[0] : routes[1];
  const sessionVariation = createRNG([seed, sessionId, player.id, "club-session"].join("/")).nextInt(-3, 3);
  const passed = execution(player, chosen) + sessionVariation >= standard - 2;
  const detail = "In the coaching exercise, " + player.firstName + " " + (passed ? chosen.success : chosen.failure) + ".";
  return { passed, detail };
}
