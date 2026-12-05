import type { GameState, Player } from "../core/types";
import type { SeniorIntroduction } from "../core/types/seniorIntroduction";
import { assessTrialFootball } from "./trialFootball";

type ClubSession = Pick<NonNullable<SeniorIntroduction["vacancyTrial"]>, "position" | "incumbentIds" | "callId">;

/** Both permanent and temporary recommendations face the same dated coaching task. */
export function seniorTrialFootball(state: GameState, trial: ClubSession, player: Player) {
  const incumbents = trial.incumbentIds.map(id => state.players[id]).filter(p => !!p && p.id !== player.id);
  return assessTrialFootball(state.seed, trial.callId, trial.position, player, incumbents);
}
