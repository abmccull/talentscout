import type { Player, PlayerAttribute, UnsignedYouth } from "../core/types";
import { createRNG } from "../rng";

type CoachNote = NonNullable<UnsignedYouth["localCoachNote"]>;

const actions: Record<CoachNote["action"], [PlayerAttribute, PlayerAttribute]> = {
  recover: ["positioning", "agility"],
  intercept: ["anticipation", "marking"],
  receive: ["firstTouch", "composure"],
  finish: ["finishing", "offTheBall"],
};

/** Simulate one drill independently of the intake draw so it stays the same for every scout. */
export function generateLocalCoachNote(player: Player, season: number, week: number): CoachNote {
  const action = player.position === "GK" ? "recover"
    : ["CB", "LB", "RB", "CDM"].includes(player.position) ? "intercept"
    : player.position === "ST" ? "finish" : "receive";
  const [first, second] = actions[action];
  const rng = createRNG(`local-drill:${player.id}:${season}:${week}`);
  const probability = 0.18 + (player.attributes[first] + player.attributes[second]) / 60;
  const attempts = rng.nextInt(3, 5);
  let succeeded = 0;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (rng.chance(probability)) succeeded++;
  }
  return { season, week, action, attempts, succeeded };
}
