import type { Club, GameState, League, Scout } from "@/engine/core/types";
import { normalizeCountryKey } from "@/lib/country";

export type ClubEligibilityContext =
  | "job"
  | "retainer"
  | "marketplace"
  | "consulting";

export interface ClubReachabilityOptions {
  scout: Pick<Scout, "careerTier" | "homeCountry" | "nationality" | "currentCountry">;
  leagues?: Record<string, League>;
  regionalPresence?: GameState["regionalPresence"];
  context: ClubEligibilityContext;
}

const OVERSEAS_JOB_MIN_TIER = 3;
const OVERSEAS_PRESENCE_THRESHOLD = 40;
const OVERSEAS_MARKETPLACE_KNOWLEDGE_THRESHOLD = 25;

/**
 * True when the club competes in a live full-coverage simulated league
 * (e.g., the 4 simulated English divisions). When `leagues` is omitted
 * (minimal unit fixtures), defaults to true for backwards compatibility.
 */
export function isFullCoverageLeague(league: League | undefined): boolean {
  if (!league) return false;
  return league.coverageTier !== "abstract" && league.coverageTier !== "contactOnly";
}

export function isFullCoverageClub(
  club: Pick<Club, "leagueId">,
  leagues?: Record<string, League>,
): boolean {
  if (!leagues || Object.keys(leagues).length === 0) return true;
  return isFullCoverageLeague(leagues[club.leagueId]);
}

function getCountryPresenceScores(
  countryKey: string | undefined,
  regionalPresence?: GameState["regionalPresence"],
): { operationalPresence: number; regionalKnowledge: number } {
  if (!countryKey || !regionalPresence) {
    return { operationalPresence: 0, regionalKnowledge: 0 };
  }
  const entry = regionalPresence[countryKey];
  if (!entry) return { operationalPresence: 0, regionalKnowledge: 0 };
  return {
    operationalPresence: entry.operationalPresence ?? 0,
    regionalKnowledge: entry.regionalKnowledge ?? 0,
  };
}

/**
 * Determines whether a club is geographically and competitively reachable for
 * the scout's current tier and operational footprint.
 *
 * - Full-coverage simulated leagues are always reachable.
 * - Abstract / contact-only global talent pool clubs are blocked from Tier 1-2
 *   jobs, retainers, and marketplace demand so scouts are never stranded at
 *   non-simulated overseas clubs or inflated by 190 unreachable foreign buyers.
 * - At Tier 3+, overseas abstract leagues unlock once the scout builds real
 *   operational presence (jobs/retainers/consulting) or regional knowledge
 *   (marketplace) in that country. Contact-only pools never offer club jobs.
 */
export function isReachableClubForScout(
  club: Pick<Club, "leagueId">,
  options: ClubReachabilityOptions,
): boolean {
  const { scout, leagues, regionalPresence, context } = options;
  if (!leagues || Object.keys(leagues).length === 0) return true;

  const league = leagues[club.leagueId];
  if (!league) return false;
  if (isFullCoverageLeague(league)) return true;

  // Contact-only pools have no live club structure for employment/retainers.
  if (league.coverageTier === "contactOnly") return false;

  if (scout.careerTier < OVERSEAS_JOB_MIN_TIER) return false;

  const countryKey = normalizeCountryKey(league.country);
  const { operationalPresence, regionalKnowledge } = getCountryPresenceScores(
    countryKey,
    regionalPresence,
  );

  if (context === "marketplace") {
    return (
      operationalPresence >= OVERSEAS_MARKETPLACE_KNOWLEDGE_THRESHOLD
      || regionalKnowledge >= OVERSEAS_MARKETPLACE_KNOWLEDGE_THRESHOLD
    );
  }

  return operationalPresence >= OVERSEAS_PRESENCE_THRESHOLD;
}

/**
 * Filters candidate clubs to those reachable for the scout's current context.
 * Only returns clubs from full-coverage or earned overseas leagues when `leagues`
 * is provided.
 */
export function filterReachableClubs<T extends Pick<Club, "leagueId">>(
  clubs: readonly T[],
  options: ClubReachabilityOptions,
): T[] {
  if (!options.leagues || Object.keys(options.leagues).length === 0) {
    return [...clubs];
  }
  return clubs.filter((club) => isReachableClubForScout(club, options));
}
