import type { AgencyEmployeeRole, GameDate, GameState } from "../core/types";
import { createRNG } from "../rng";
import { getCountryDisplayName, normalizeCountryKey } from "@/lib/country";
import { getClubGroundHome } from "../world/observationClubGrounds";

const exercises = [
  ["The winger kept the ball twice. I would go back to see how often that happens.",
    "The winger escaped twice. I would check whether the first touch still works with a defender closer.",
    "The winger escaped twice. On the first touch the defender was already beaten. I would watch again against tighter pressure."],
  ["The keeper collected two crosses. I would like a second look.",
    "The keeper collected both crosses without a challenge. I would watch the next crowded corner.",
    "Both crosses dropped inside the six-yard box and the striker held back. I would watch the keeper’s first step under a moving screen."],
  ["The midfielder completed three forward passes. I would watch again.",
    "Two of the passes went to an unmarked runner. I would check the next pass under pressure.",
    "The first two outlets were open before the ball arrived. On the third the midfielder checked behind and changed the angle. I would test that under a press."],
];

/** Applicants in the same window read the same anonymous passage so the owner can compare their judgment. */
export function applicationSample(role: AgencyEmployeeRole, accuracy: number, date: GameDate) {
  switch (role) {
    case "administrator": return "Two receipts cover the same journey. I would reconcile the dates before reimbursing it.";
    case "relationshipManager": return "The director needs cover in January. I would confirm the trial date before promising an introduction.";
    case "analyst": return accuracy >= 11
      ? "Both clips show the same reception. I would count one source and check the next game for a repeat."
      : "The report needs another source before we can send it to a club.";
    default: return exercises[(date.season - 1 + Math.floor((date.week - 1) / 4)) % exercises.length][accuracy >= 11 ? 2 : accuracy >= 8 ? 1 : 0];
  }
}

/** Bound to a real club in the original country database, independently of the weekly draw. */
export function applicantConnection(state: GameState, country: string | undefined, identity: string) {
  const key = normalizeCountryKey(country);
  if (!key) return { description: "No regional reference supplied." };
  const clubs = Object.values(state.clubs ?? {}).filter(club =>
    normalizeCountryKey(state.leagues?.[club.leagueId]?.country) === key).sort((a, b) => a.id.localeCompare(b.id));
  if (!clubs.length) return { description: `Independent touchline contacts in ${getCountryDisplayName(key)}.` };
  const club = createRNG(`${identity}/local-reference`).pick(clubs);
  return { clubId: club.id, district: getClubGroundHome(club.id)?.district,
    description: `Youth coaching contact at ${club.name}.` };
}
