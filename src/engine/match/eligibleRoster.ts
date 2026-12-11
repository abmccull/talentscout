import type { Club, DisciplinaryRecord, Player } from "@/engine/core/types";

/** Competitive XI floor used by football-health preflight and attrition guards. */
export const COMPETITIVE_REGISTERED_FLOOR = 11;

/**
 * Senior squad floor (11 starters + 3 senior cover) so academy depth cannot
 * mask severe senior-squad erosion across multi-season simulations.
 */
export const COMPETITIVE_SENIOR_FLOOR = 14;

/**
 * Minimum registered goalkeepers per club so a single injury cannot leave a
 * club with zero available keepers.
 */
export const COMPETITIVE_KEEPER_FLOOR = 2;

/**
 * Outflow guard keeps a small buffer above the XI floor so clubs cannot drip
 * from 12 → 11 → 10 through ordinary sales and mid-season terminations.
 */
export const COMPETITIVE_ROSTER_OUTFLOW_FLOOR = COMPETITIVE_REGISTERED_FLOOR + 3;

function collectClubPlayers(
  clubId: string,
  players: Record<string, Player>,
  primary: readonly string[],
  secondary?: readonly string[],
  tertiary?: readonly string[],
): Player[] {
  const result: Player[] = [];
  const seen = new Set<string>();
  const append = (ids: readonly string[] | undefined) => {
    if (!ids || ids.length === 0) return;
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      if (seen.has(id)) continue;
      seen.add(id);
      const player = players[id];
      if (player && player.clubId === clubId) {
        result.push(player);
      }
    }
  };
  append(primary);
  append(secondary);
  append(tertiary);
  return result;
}

/** Senior bodies registered at a club (first-team contracts + loaned-in, excluding academy). */
export function listSeniorsAtClub(
  club: Club,
  players: Record<string, Player>,
): Player[] {
  return collectClubPlayers(club.id, players, club.playerIds, club.loanedInPlayerIds);
}

/** Jointly registered bodies at a club (seniors, academy, and loaned-in with matching clubId). */
export function listRegisteredAtClub(
  club: Club,
  players: Record<string, Player>,
): Player[] {
  return collectClubPlayers(
    club.id,
    players,
    club.playerIds,
    club.academyPlayerIds,
    club.loanedInPlayerIds,
  );
}

export function countRegisteredAtClub(
  club: Club,
  players: Record<string, Player>,
): number {
  return listRegisteredAtClub(club, players).length;
}

export function countRegisteredKeepers(
  club: Club,
  players: Record<string, Player>,
): number {
  return listRegisteredAtClub(club, players)
    .filter((player) => player.position === "GK").length;
}

/**
 * True when removing this player would leave the club below a competitive
 * registered XI or without a registered goalkeeper.
 */
export function wouldBreachCompetitiveRosterFloor(
  club: Club,
  players: Record<string, Player>,
  removingPlayerId: string,
  minimumRegistered: number = COMPETITIVE_REGISTERED_FLOOR,
): boolean {
  const registered = listRegisteredAtClub(club, players);
  const remaining = registered.filter((player) => player.id !== removingPlayerId);
  if (remaining.length < minimumRegistered) return true;
  const keepers = remaining.filter((player) => player.position === "GK").length;
  return keepers === 0 && registered.some((player) => player.id === removingPlayerId && player.position === "GK");
}

/** Seller / mid-season outflow guard with buffer above the hard XI floor. */
export function wouldBreachCompetitiveOutflowGuard(
  club: Club,
  players: Record<string, Player>,
  removingPlayerId: string,
): boolean {
  return wouldBreachCompetitiveRosterFloor(
    club,
    players,
    removingPlayerId,
    COMPETITIVE_ROSTER_OUTFLOW_FLOOR,
  );
}

/** Registered academy cover fills unavailable senior places; injury never grants eligibility. */
export function getEligibleMatchRoster(
  club: Club,
  players: Record<string, Player>,
  discipline: Readonly<Record<string, DisciplinaryRecord>> = {},
  internationalCallUpFraction = 0,
): Player[] {
  const eligible = (ids: readonly string[]) => [...new Set(ids)]
    .map((id) => players[id])
    .filter((player): player is Player => Boolean(player)
      && player.clubId === club.id && !player.injured
      && (discipline[player.id]?.suspensionWeeksRemaining ?? 0) <= 0);
  let seniors = eligible([...club.playerIds, ...(club.loanedInPlayerIds ?? [])]);

  // During active international-break weeks, high-ability senior internationals
  // are called up on national duty (never stripping a club below 11 or 0 GKs),
  // naturally opening matchday rotation slots for younger squad/academy players.
  if (internationalCallUpFraction > 0 && seniors.length > COMPETITIVE_REGISTERED_FLOOR) {
    const callUpBudget = Math.min(
      Math.floor(seniors.length * Math.min(0.25, internationalCallUpFraction)),
      seniors.length - COMPETITIVE_REGISTERED_FLOOR,
    );
    if (callUpBudget > 0) {
      const keeperCount = seniors.filter((player) => player.position === "GK").length;
      let calledKeepers = 0;
      const calledIds = new Set<string>();
      const internationalCandidates = [...seniors]
        .filter((player) => player.age >= 19 && player.currentAbility >= 115)
        .sort((left, right) => right.currentAbility - left.currentAbility || left.id.localeCompare(right.id));
      for (const candidate of internationalCandidates) {
        if (calledIds.size >= callUpBudget) break;
        if (candidate.position === "GK" && keeperCount - calledKeepers <= 1) continue;
        calledIds.add(candidate.id);
        if (candidate.position === "GK") calledKeepers += 1;
      }
      if (calledIds.size > 0) {
        seniors = seniors.filter((player) => !calledIds.has(player.id));
      }
    }
  }

  const needsOutfield = seniors.filter(player => player.position !== "GK").length < COMPETITIVE_REGISTERED_FLOOR - 1;
  const needsKeeper = !seniors.some((player) => player.position === "GK");
  if (!needsOutfield && !needsKeeper) return seniors;
  const selected = new Set(seniors.map((player) => player.id));
  const academy = eligible(club.academyPlayerIds ?? []).filter((player) =>
    !selected.has(player.id) && (player.position === "GK" ? needsKeeper || seniors.length < COMPETITIVE_REGISTERED_FLOOR : needsOutfield));
  return [...seniors, ...academy];
}
