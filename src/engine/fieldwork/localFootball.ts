import type { FieldworkFormat, FieldworkProblem } from "./footballTypes";
import type { Position } from "../core/types";

const outfield: Position[] = ["CB", "LB", "RB", "CDM", "CM", "CAM", "LW", "RW", "ST"];
type LocalProblem = Pick<FieldworkProblem, "opening" | "partner" | "opponent" | "resolutions"> & {
  id: string; format: FieldworkFormat; phase: FieldworkProblem["phase"]; shape?: string;
  roles: Position[]; partners: Position[]; opponents: Position[]; next: string;
};

const situations: LocalProblem[] = [
  {
    id: "futsal-flank-trap", format: "futsal", phase: "press",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "A pass reaches the touchline with the receiver facing their own end.",
    partner: "The trailing runner offers a return from just inside the court.",
    opponent: "The defender steps between the receiver and that runner.",
    resolutions: [
      { decision: "The receiver uses the sole to roll the ball past the defender's front foot.", consequence: "The runner can take the return facing the far goal." },
      { decision: "The receiver pushes down the line as the defender turns.", consequence: "The defender shepherds the ball out for a kick-in." },
    ], next: "See what the receiver does when the defender leaves the inside return open.",
  },
  {
    id: "futsal-centre-exchange", format: "futsal", phase: "progression",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "Two players cross in the central channel as a defender steps up.",
    partner: "The supporting player passes behind the receiver and keeps running.",
    opponent: "The defender leaves their partner to close the player on the ball.",
    resolutions: [
      { decision: "The receiver holds the ball under their sole until the runner clears the defender.", consequence: "The runner receives on the other side of pressure." },
      { decision: "The receiver plays the return while the runner is still crossing.", consequence: "The defender reaches the ball first." },
    ], next: "Look for the same exchange against a defender who holds the centre.",
  },
  {
    id: "local-wide-recovery", format: "informal", phase: "recovery",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "A loose ball rolls wide with the two nearest players racing towards it.",
    partner: "A teammate stops inside to leave space for the recovery run.",
    opponent: "The other runner gets a shoulder in front before the ball slows.",
    resolutions: [
      { decision: "The recovering player checks the sprint and blocks the route back inside.", consequence: "The opponent keeps the ball and has to go back." },
      { decision: "The recovering player runs past the opponent towards the loose ball.", consequence: "The opponent cuts inside behind them." },
    ], next: "Watch the same player when they start goalside of the loose ball.",
  },
  {
    id: "local-centre-bounce", format: "informal", phase: "progression",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "A bouncing pass arrives in the middle of the playing area.",
    partner: "The passer follows the ball and offers a short option behind the receiver.",
    opponent: "An opponent closes as the ball hits the ground.",
    resolutions: [
      { decision: "The receiver lets the bounce cross their body and lays it back first time.", consequence: "The passer takes the return outside the opponent's reach." },
      { decision: "The receiver turns into the bounce with the opponent already close.", consequence: "The ball breaks loose between them." },
    ], next: "Watch how the receiver handles the same pressure with a pass along the ground.",
  },
  {
    id: "futsal-keeper-release", format: "futsal", phase: "transition",
    roles: ["GK"], partners: outfield, opponents: outfield,
    opening: "The keeper has the ball with a short outlet and a runner further up the court.",
    partner: "A teammate pulls away from the nearest marker along the sideline.",
    opponent: "The first defender steps across the short central release.",
    resolutions: [
      { decision: "The keeper releases wide before the defending pair can move across.", consequence: "The receiver can turn up the court." },
      { decision: "The keeper waits for the central lane after the wide runner breaks.", consequence: "The wide receiver has to check back to the ball." },
    ], next: "Watch the keeper with opponents who leave the short release open.",
  },
  {
    id: "futsal-pivot", format: "futsal", shape: "3-1", phase: "progression",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "One outfield player stays high while three offer below the ball.",
    partner: "The player who feeds the pivot runs past on the outside.",
    opponent: "The last defender stands tight behind the pivot.",
    resolutions: [
      { decision: "The pivot shields the pass and sets it across the defender.", consequence: "The runner takes the ball facing goal." },
      { decision: "The pivot turns towards the defender while the runner goes past.", consequence: "The outside run goes unused." },
    ], next: "Watch who can offer an outlet when the defender goes around the pivot.",
  },
  {
    id: "futsal-rotation", format: "futsal", shape: "4-0", phase: "progression",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "All four outfield players rotate away from the front of goal.",
    partner: "A teammate checks out to meet the first pass.",
    opponent: "The nearest marker follows the player checking towards the ball.",
    resolutions: [
      { decision: "The passer cuts behind the marker the instant the ball leaves.", consequence: "The return pass reaches a runner beyond pressure." },
      { decision: "The passer follows the first pass towards the receiver.", consequence: "The defenders keep all four options in front." },
    ], next: "Look for a run that still opens space against defenders who hand over their markers.",
  },
  {
    id: "futsal-isolation", format: "futsal", shape: "2-2", phase: "box",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "Two players hold the back lanes while the higher pair separate.",
    partner: "The high teammate clears the near lane to leave the receiver one against one.",
    opponent: "The marker stands side-on to take away the near route to goal.",
    resolutions: [
      { decision: "The receiver feints outside and takes the return lane inside.", consequence: "The ball crosses the defender's line." },
      { decision: "The receiver takes the first touch towards the closed side.", consequence: "The ball is pinned near the edge of the court." },
    ], next: "Revisit against an opponent who leaves the other side open.",
  },
  {
    id: "local-cover", format: "informal", phase: "recovery",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "The ball changes hands and the last two players are drawn towards it.",
    partner: "A teammate goes towards the new carrier.",
    opponent: "A second attacker starts a run away from the ball.",
    resolutions: [
      { decision: "The covering player checks the runner before stepping across.", consequence: "The next pass has to go around the cover." },
      { decision: "The covering player follows their teammate to the ball.", consequence: "The away runner receives clear of both players." },
    ], next: "Look for the same response next time someone else has to cover.",
  },
  {
    id: "local-tight-return", format: "informal", phase: "progression",
    roles: outfield, partners: outfield, opponents: outfield,
    opening: "A short pass arrives in a crowded part of the playing area.",
    partner: "The passer takes two steps sideways to offer a return.",
    opponent: "The closest defender closes the receiver's inside foot.",
    resolutions: [
      { decision: "The receiver returns the ball across the defender before moving beyond.", consequence: "The next pass escapes the crowd." },
      { decision: "The receiver takes the ball towards the closed foot.", consequence: "The opening for the return disappears." },
    ], next: "Watch whether the receiver notices the same option from the other side.",
  },
  {
    id: "local-keeper-release", format: "informal", phase: "buildup",
    roles: ["GK"], partners: outfield, opponents: outfield,
    opening: "The keeper has the ball while the nearest exit is marked.",
    partner: "A teammate moves away from the first presser to offer a short exit.",
    opponent: "The presser starts towards the keeper as the outlet changes sides.",
    resolutions: [
      { decision: "The keeper waits for the presser to shift before releasing.", consequence: "The teammate receives beyond the pressure." },
      { decision: "The keeper releases before the presser changes sides.", consequence: "The receiver has to send the ball back." },
    ], next: "Check whether the keeper can spot a late outlet after the first option closes.",
  },
];

export const localSystems = new Map(situations.filter(s => s.shape).map(s => [s.id, s.shape!]));
export const localFieldworkProblems: FieldworkProblem[] = situations.flatMap(s => s.roles.map(position => ({
  id: s.id + "-" + position.toLowerCase(), briefId: s.id, brief: s.opening, position,
  skill: s.phase === "recovery" ? "positioning" : "decisionMaking", roles: [], trait: "bringsOthersIntoPlay",
  nextTest: s.next, phase: s.phase, questions: [], partners: s.partners, opponents: s.opponents,
  formats: [s.format], opening: s.opening, partner: s.partner, opponent: s.opponent, resolutions: s.resolutions,
})));
