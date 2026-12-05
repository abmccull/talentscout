import type { TournamentEvent } from "../core/types";
import { createTournamentGroundAssignment } from "../world/observationGrounds";

export function bookTournamentEdition(event: Pick<TournamentEvent, "id" | "country" | "season" | "startWeek">, subRegionName?: string) {
  return createTournamentGroundAssignment({ country: event.country, setting: "tournament", seed: event.id,
    season: event.season, week: event.startWeek, subRegionName });
}
