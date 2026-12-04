import type { GameState, Player } from "../core/types";
import type { SeniorIntroduction } from "../core/types/seniorIntroduction";
import { vacancyBrief } from "../finance/seniorVacancy";
import { createRNG } from "../rng";

type ClubSession = Pick<NonNullable<SeniorIntroduction["vacancyTrial"]>, "position" | "incumbentIds" | "callId">;

/** Both permanent and temporary recommendations face the same dated coaching task. */
export function seniorTrialFootballReason(state: GameState, trial: ClubSession, player: Player): string | undefined {
  if (player.injured) return "The player was unavailable for the reserved session.";
  const brief = vacancyBrief[trial.position];
  const incumbents = trial.incumbentIds.map(id => state.players[id]?.attributes[brief.skill]).filter(Number.isFinite);
  const benchmark = incumbents.length ? incumbents.reduce((sum, skill) => sum + skill, 0) / incumbents.length : 10;
  const performance = player.attributes[brief.skill] + createRNG([state.seed, trial.callId, player.id, "club-session"].join("/")).nextInt(-3, 3);
  if (!Number.isFinite(performance) || performance < benchmark - 2) {
    return "The coaching staff wanted more when they asked the player to " + brief.request + ".";
  }
}
