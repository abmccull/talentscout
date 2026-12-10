/**
 * Contract Expiry Processing — season-end engine that decides which players
 * are renewed, released (→ free agent pool), or retired.
 *
 * Pure function: no side effects, no mutation.
 * All randomness flows through the RNG instance.
 */

import type { RNG } from "@/engine/rng";
import type {
  GameState,
  Player,
  Club,
  FreeAgent,
  InboxMessage,
} from "@/engine/core/types";
import {
  assessClubAffordabilityFromContext,
  buildClubAffordabilityContext,
} from "@/engine/finance/clubEconomics";
import { formationPositions, parseFormation } from "@/engine/firstTeam/systemFit";
import { countryKeyFromNationality, normalizeCountryKey } from "@/lib/country";
import { getContractWageBaseline } from "@/engine/finance/wages";
import { getClubAbilityMidpoint } from "@/engine/players/clubAbility";
import {
  countRegisteredKeepers,
  listRegisteredAtClub,
  listSeniorsAtClub,
  COMPETITIVE_KEEPER_FLOOR,
  COMPETITIVE_REGISTERED_FLOOR,
  COMPETITIVE_SENIOR_FLOOR,
} from "@/engine/match/eligibleRoster";

// =============================================================================
// CONSTANTS
// =============================================================================

/** Minimum wage for an emergency wage-capped floor retention offer. */
const EMERGENCY_FLOOR_MIN_WAGE = 200;

/** Sporting value relative to the club's generated senior ability range. */
const RENEWAL_CHANCE_HIGH = 0.70;    // At or above the club's level
const RENEWAL_CHANCE_MID = 0.50;     // Within 20 CA below the club's level
const RENEWAL_CHANCE_LOW = 0.30;     // Further below the club's level

/** Senior contracts above this depth are allowed to expire by ability order. */
export const SENIOR_SQUAD_RENEWAL_CAP = 32;

/** Pool duration tiers by CA (max weeks before dropout). */
const POOL_DURATION_ELITE = 4;      // CA 150+
const POOL_DURATION_QUALITY = 8;    // CA 120-149
const POOL_DURATION_DEPTH = 16;     // CA 90-119
const POOL_DURATION_JOURNEYMAN = 20; // CA < 90

// =============================================================================
// ID GENERATION
// =============================================================================

function makeMessageId(prefix: string, rng: RNG): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 8; i++) {
    id += chars[rng.nextInt(0, chars.length - 1)];
  }
  return `${prefix}_${id}`;
}

// =============================================================================
// PUBLIC API
// =============================================================================

export interface ContractExpiryResult {
  /** Players who were released and should be added to the free agent pool. */
  releasedPlayers: FreeAgent[];
  /** Player IDs whose contracts were renewed (club extended them). */
  renewedPlayerIds: string[];
  /** Atomic renewal decisions for the player lifecycle resolver. */
  renewals: Array<{
    playerId: string;
    clubId: string;
    contractLength: number;
    wage: number;
  }>;
  /** Inbox messages about notable releases. */
  messages: InboxMessage[];
}

/**
 * Process all expiring contracts at the end of a season.
 *
 * For each player whose contractExpiry <= currentSeason:
 *   1. Roll for renewal (based on relative ability, role, usage and form)
 *   2. If not renewed and old + low CA: roll for retirement
 *   3. Otherwise: release to free agent pool
 */
export function processContractExpiries(
  state: GameState,
  rng: RNG,
): ContractExpiryResult {
  const releasedPlayers: FreeAgent[] = [];
  const renewedPlayerIds: string[] = [];
  const renewals: ContractExpiryResult["renewals"] = [];
  const messages: InboxMessage[] = [];
  const affordabilityContext = buildClubAffordabilityContext(
    state.clubs,
    state.players,
    { currentWeek: state.currentWeek, currentSeason: state.currentSeason },
  );
  const renewalPriorityByClub = new Map<string, Set<string>>();
  for (const club of Object.values(state.clubs)) {
    const ranked = (club.playerIds ?? [])
      .map((playerId) => state.players[playerId])
      .filter((player): player is Player => Boolean(player))
      .sort(
        (a, b) =>
          b.currentAbility - a.currentAbility
          || b.potentialAbility - a.potentialAbility
          || a.age - b.age
          || a.id.localeCompare(b.id),
      )
      .slice(0, SENIOR_SQUAD_RENEWAL_CAP)
      .map((player) => player.id);
    renewalPriorityByClub.set(club.id, new Set(ranked));
  }
  const pendingReleasesByClub = new Map<string, Set<string>>();
  let ratingsByClub: ReturnType<typeof indexSeasonRatingsByClub> | undefined;

  for (const [playerId, player] of Object.entries(state.players)) {
    const ownerClubId = player.contractClubId ?? player.loanParentClubId ?? player.clubId;
    // Skip players without a contract owner (already unsigned/youth)
    if (!ownerClubId) continue;
    // Skip players whose contract hasn't expired
    if (player.contractExpiry > state.currentSeason) continue;

    const club = state.clubs[ownerClubId];
    if (!club) continue;
    const overCapacity = (club.playerIds?.length ?? 0) > SENIOR_SQUAD_RENEWAL_CAP;
    const retainedForSquadDepth = renewalPriorityByClub.get(ownerClubId)?.has(playerId) ?? false;

    ratingsByClub ??= indexSeasonRatingsByClub(state);
    const appearances = countContractAppearances(player.id, ratingsByClub.get(club.id) ?? []);
    const renewalChance = calculateContractRenewalChance(player, club, state, appearances);
    const rolledOffer = (!overCapacity || retainedForSquadDepth) && rng.chance(renewalChance);
    const pendingReleases = pendingReleasesByClub.get(ownerClubId) ?? new Set<string>();
    const remainingAfterRelease = listRegisteredAtClub(club, state.players)
      .filter((member) => !pendingReleases.has(member.id) && member.id !== playerId);
    const isSeniorSquadMember = club.playerIds.includes(playerId);
    const remainingSeniorsAfterRelease = isSeniorSquadMember
      ? listSeniorsAtClub(club, state.players)
        .filter((member) => !pendingReleases.has(member.id) && member.id !== playerId)
      : null;
    const pendingKeeperReleases = [...pendingReleases]
      .filter((id) => state.players[id]?.position === "GK").length;
    const remainingKeepersAfterRelease = countRegisteredKeepers(club, state.players)
      - pendingKeeperReleases
      - (player.position === "GK" ? 1 : 0);
    const wouldBreachFloor = remainingAfterRelease.length < COMPETITIVE_REGISTERED_FLOOR
      || (remainingSeniorsAfterRelease !== null
        && remainingSeniorsAfterRelease.length < COMPETITIVE_SENIOR_FLOOR)
      || (player.position === "GK" && remainingKeepersAfterRelease < COMPETITIVE_KEEPER_FLOOR);
    const clubOffersRenewal = rolledOffer || wouldBreachFloor;

    if (clubOffersRenewal) {
      const extension = preferredRenewalLength(player, appearances, player.morale ?? 5);
      const renewedWage = renewalWageExpectation(
        player,
        club.reputation,
        extension,
        appearances,
        player.morale ?? 5,
      );
      const playerAcceptance = playerRenewalAcceptanceChance(player, club, state, appearances);
      const clubAffordability = affordabilityContext[ownerClubId];
      const releasedWeeklyCommitment = Math.max(0, player.wage);
      let effectiveWage = renewedWage;
      let effectiveExtension = extension;
      let affordability = clubAffordability && assessClubAffordabilityFromContext(
        clubAffordability,
        {
          weeklyWageCommitment: effectiveWage,
          releasedWeeklyCommitment,
        },
      );
      // When releasing a player would breach the senior or 2-keeper floor, try
      // a 1-year wage-capped floor retention deal within remaining approved
      // weekly headroom so funded clubs do not shed their XI or backup GK.
      if (wouldBreachFloor && clubAffordability && !affordability?.affordable) {
        const weeklyBudget = clubAffordability.club.weeklyWageBudget ?? 0;
        const otherCommitments = Math.max(
          0,
          clubAffordability.currentWeeklyCommitment - releasedWeeklyCommitment,
        );
        const maxAffordableWage = Math.floor(weeklyBudget - otherCommitments);
        if (maxAffordableWage >= EMERGENCY_FLOOR_MIN_WAGE) {
          effectiveWage = Math.min(renewedWage, maxAffordableWage);
          effectiveExtension = 1;
          affordability = assessClubAffordabilityFromContext(clubAffordability, {
            weeklyWageCommitment: effectiveWage,
            releasedWeeklyCommitment,
          });
        }
      }
      if (!affordability?.affordable) {
        // Fall through to release when the club cannot carry even a capped deal.
      } else {
        // Depth/GK floor offers still require affordability. Player refusal cannot
        // dissolve the competitive senior squad or drop below two keepers.
        const playerRoll = rng.chance(playerAcceptance);
        if (!(wouldBreachFloor || playerRoll)) {
          // Fall through when the player declines an ordinary offer.
        } else {
          renewals.push({
            playerId,
            clubId: ownerClubId,
            contractLength: effectiveExtension,
            wage: effectiveWage,
          });
          renewedPlayerIds.push(playerId);
          clubAffordability.currentWeeklyCommitment = Math.max(
            0,
            clubAffordability.currentWeeklyCommitment + effectiveWage - releasedWeeklyCommitment,
          );
          continue;
        }
      }
    }

    // Release to free agent pool
    pendingReleases.add(playerId);
    pendingReleasesByClub.set(ownerClubId, pendingReleases);
    const releasedEntry = affordabilityContext[ownerClubId];
    if (releasedEntry) {
      releasedEntry.currentWeeklyCommitment = Math.max(
        0,
        releasedEntry.currentWeeklyCommitment - Math.max(0, player.wage),
      );
    }
    const countryKey =
      normalizeCountryKey(state.leagues[club.leagueId]?.country)
      ?? countryKeyFromNationality(player.nationality)
      ?? "england";
    const freeAgent = createFreeAgentFromPlayer(
      player,
      club,
      state.currentSeason,
      countryKey,
    );
    releasedPlayers.push(freeAgent);

    // Reserve global release news for established senior players.
    if (player.currentAbility >= 135 || state.watchlist?.includes(player.id)) {
      messages.push({
        id: makeMessageId("fa_release", rng),
        week: state.currentWeek,
        season: state.currentSeason,
        type: "event",
        title: `${player.firstName} ${player.lastName} Released`,
        body: `${player.firstName} ${player.lastName} (${player.age}, ${player.position}) has been released by ${club.name} and is available as a free agent.`,
        read: false,
        actionRequired: false,
      });
    }
  }

  return {
    releasedPlayers,
    renewedPlayerIds,
    renewals,
    messages,
  };
}

// =============================================================================
// HELPERS
// =============================================================================

function getRenewalChance(ca: number, clubReputation: number): number {
  const abilityAboveClubLevel = ca - getClubAbilityMidpoint(clubReputation);
  if (abilityAboveClubLevel >= 0) return RENEWAL_CHANCE_HIGH;
  if (abilityAboveClubLevel >= -20) return RENEWAL_CHANCE_MID;
  return RENEWAL_CHANCE_LOW;
}

type ContractRatingState = Pick<GameState, "fixtures" | "matchRatings" | "currentSeason">;
type FixtureRatings = GameState["matchRatings"][string];

function indexSeasonRatingsByClub(state: ContractRatingState): Map<string, FixtureRatings[]> {
  const byClub = new Map<string, FixtureRatings[]>();
  function add(clubId: string, ratings: FixtureRatings) {
    const fixtures = byClub.get(clubId);
    if (fixtures) fixtures.push(ratings);
    else byClub.set(clubId, [ratings]);
  }
  for (const [fixtureId, ratings] of Object.entries(state.matchRatings ?? {})) {
    const fixture = state.fixtures[fixtureId];
    if (!fixture?.played || fixture.season !== state.currentSeason) continue;
    add(fixture.homeClubId, ratings);
    if (fixture.awayClubId !== fixture.homeClubId) add(fixture.awayClubId, ratings);
  }
  return byClub;
}

function countContractAppearances(playerId: string, fixtures: readonly FixtureRatings[]): number {
  let appearances = 0;
  for (const ratings of fixtures) {
    const rating = ratings[playerId];
    if (!rating) continue;
    if (rating.minutesPlayed !== undefined ? rating.minutesPlayed > 0 : rating.started ?? true) {
      appearances += 1;
    }
  }
  return appearances;
}

function tacticalPositions(formation: string): ReadonlySet<Player["position"]> {
  const parsed = parseFormation(formation);
  return parsed
    ? formationPositions(parsed.defenders, parsed.midfielders, parsed.forwards)
    : new Set<Player["position"]>();
}

function positionCoverage(player: Player, club: Club, state: Pick<GameState, "players">): number {
  return club.playerIds.reduce((coverage, playerId) => {
    if (playerId === player.id) return coverage;
    const teammate = state.players[playerId];
    if (!teammate) return coverage;
    if (teammate.position === player.position) return coverage + 1;
    if (teammate.secondaryPositions?.includes(player.position)) return coverage + 0.35;
    return coverage;
  }, 0);
}

function preferredRenewalLength(
  player: Player,
  appearances: number,
  morale: number,
): number {
  if (player.age <= 21) return appearances >= 6 && morale >= 5 ? 4 : 3;
  if (player.age <= 24) return 3;
  if (player.age <= 28) return appearances >= 12 && morale >= 6 ? 3 : 2;
  if (player.age <= 31) return 2;
  return 1;
}

function renewalWageExpectation(
  player: Player,
  clubReputation: number,
  contractLength: number,
  appearances: number,
  morale: number,
): number {
  const abilityBaseline = getContractWageBaseline(player, clubReputation);
  const usageMultiplier = appearances >= 12 ? 1.12
    : appearances >= 6 ? 1.05
      : appearances === 0 ? 0.94
        : 1;
  const moraleMultiplier = morale >= 7 ? 1.05
    : morale <= 3 ? 0.96
      : 1;
  const transferWillingness = player.personalityProfile?.transferWillingness ?? 0.5;
  const personalityMultiplier = transferWillingness >= 0.75 ? 1.08
    : transferWillingness <= 0.25 ? 0.96
      : 1;
  const ageMultiplier = player.age <= 21 ? 1.08
    : player.age >= 33 ? 0.9
      : player.age >= 30 ? 0.95
        : 1;
  const termMultiplier = contractLength >= 4 ? 1.04 : contractLength === 1 ? 0.94 : 1;

  return Math.max(
    100,
    Math.round(
      Math.max(player.wage, abilityBaseline)
      * usageMultiplier
      * moraleMultiplier
      * personalityMultiplier
      * ageMultiplier
      * termMultiplier,
    ),
  );
}

function playerRenewalAcceptanceChance(
  player: Player,
  club: Club,
  state: Pick<GameState, "players" | "fixtures" | "matchRatings" | "currentSeason" | "managerProfiles">,
  appearances: number,
): number {
  const morale = player.morale ?? 5;
  const coverage = positionCoverage(player, club, state);
  const transferWillingness = player.personalityProfile?.transferWillingness ?? 0.5;
  let chance = 0.48;

  chance += Math.max(-0.15, Math.min(0.15, (morale - 5) * 0.05));
  chance += appearances >= 12 ? 0.16
    : appearances >= 6 ? 0.08
      : appearances === 0 ? -0.16
        : -0.04;
  chance += coverage <= 1 ? 0.08 : coverage >= 4 ? -0.12 : 0;
  chance += transferWillingness <= 0.25 ? 0.14
    : transferWillingness >= 0.75 ? -0.14
      : 0;

  const manager = state.managerProfiles?.[club.id];
  if (manager) {
    const required = tacticalPositions(manager.preferredFormation);
    if (required.has(player.position)) chance += 0.08;
    else if (player.secondaryPositions?.some((position) => required.has(position))) chance += 0.02;
    else chance -= 0.12;
  }

  const playerLevel = player.currentAbility / 2;
  if (playerLevel > club.reputation + 15) chance -= 0.12;
  else if (club.reputation > playerLevel + 20) chance += 0.04;

  if (player.age >= 32) chance += 0.08;
  if (player.age <= 21 && appearances >= 6) chance += 0.06;

  return Math.min(0.96, Math.max(0.05, chance));
}

/**
 * Contract decisions combine sporting value with role, morale, career stage,
 * playing time and ambition. Affordability remains a separate hard gate so the
 * score stays understandable rather than becoming an accounting simulation.
 */
export function calculateContractRenewalChance(
  player: Player,
  club: Club,
  state: Pick<GameState, "players" | "fixtures" | "matchRatings" | "currentSeason" | "managerProfiles">,
  appearances = countContractAppearances(player.id, indexSeasonRatingsByClub(state).get(club.id) ?? []),
): number {
  let chance = getRenewalChance(player.currentAbility, club.reputation);
  chance += Math.max(-0.12, Math.min(0.12, player.form * 0.035));
  chance += Math.max(-0.12, Math.min(0.12, ((player.morale ?? 5) - 5) * 0.025));

  if (player.age <= 21) chance += 0.08;
  else if (player.age >= 34) chance -= 0.2;
  else if (player.age >= 31) chance -= 0.08;

  const coverage = positionCoverage(player, club, state);
  chance += coverage === 0 ? 0.12
    : coverage <= 1.35 ? 0.05
      : coverage >= 4 ? -0.12
        : 0;

  if (appearances >= 12) chance += 0.1;
  else if (appearances >= 6) chance += 0.04;
  else if (appearances === 0 && player.age >= 23) chance -= 0.12;

  const playerLevel = player.currentAbility / 2;
  if (playerLevel > club.reputation + 15) chance -= 0.12;
  else if (club.reputation > playerLevel + 20) chance += 0.04;

  const manager = state.managerProfiles?.[club.id];
  if (manager) {
    const required = tacticalPositions(manager.preferredFormation);
    if (required.has(player.position)) chance += 0.05;
    else if (!(player.secondaryPositions ?? []).some((position) => required.has(position))) chance -= 0.08;
  }

  return Math.min(0.95, Math.max(0.03, chance));
}

function getMaxWeeksInPool(ca: number): number {
  if (ca >= 150) return POOL_DURATION_ELITE;
  if (ca >= 120) return POOL_DURATION_QUALITY;
  if (ca >= 90) return POOL_DURATION_DEPTH;
  return POOL_DURATION_JOURNEYMAN;
}

export function createFreeAgentFromPlayer(
  player: Player,
  club: Club,
  currentSeason: number,
  countryKey: string,
): FreeAgent {
  // Preserve the player's actual market context when a contract ends.
  const baseWage = getContractWageBaseline(player, club.reputation);
  // Older players accept lower wages
  const ageFactor = player.age > 30 ? 0.8 : player.age > 28 ? 0.9 : 1.0;
  const wageExpectation = Math.max(200, Math.round(baseWage * ageFactor));

  // Signing bonus: 2-4 weeks wages
  const signingBonusExpectation = Math.round(wageExpectation * 3);

  return {
    playerId: player.id,
    country: countryKey,
    nationality: player.nationality,
    releasedFrom: club.id,
    releasedSeason: currentSeason,
    weeksInPool: 0,
    maxWeeksInPool: getMaxWeeksInPool(player.currentAbility),
    wageExpectation,
    signingBonusExpectation,
    discoverySource: null,
    discoveredByScout: false,
    npcInterest: [],
    status: "available",
  };
}
