/**
 * Game Loop — the central weekly tick processor for TalentScout.
 *
 * Design philosophy:
 *  - Pure functions: every function takes state + RNG in, returns new state out.
 *  - No side effects: no I/O, no timers, no external calls.
 *  - Deterministic: given the same seed and same inputs, the same world unfolds.
 *  - Composable: each sub-system (fixtures, development, transfers, injuries) is
 *    an independent function that can be tested in isolation.
 *
 * The main entry points are:
 *   processWeeklyTick(state, rng) → TickResult
 *   advanceWeek(state, tickResult) → GameState
 */

import { careerDate, recordReputationChange } from "@/engine/career/reputationJournal";
import { recordedSubstitutions, playGoals, playDiscipline, planAppearances } from "../match/simulatedEvents";
import { CAUSAL_FIXTURE_RULES, simulateFixtureChances, type NonScoringShot } from "../match/causalFixture";
import { ALL_POSITIONS } from "./types";
import { fixtureWeather } from "../world/fixtures";
import { createRNG, samplePoisson, type RNG } from "../rng/index";
import type {
  GameState,
  Fixture,
  Player,
  Club,
  InboxMessage,
  PlayerAttribute,
  PhysicalAttribute,
  AttributeDeltas,
  Weather,
  NPCScout,
  NPCScoutReport,
  BoardDirective,
  UnsignedYouth,
  AlumniMilestone,
  AlumniRecord,
  GutFeeling,
  Position,
  PlayerMatchRating,
  Injury,
  InjuryHistory,
  InjuryType,
  InjurySeverity,
  RegionalKnowledge,
  CulturalInsight,
  Contact,
  BoardSatisfactionDelta,
  LoanDeal,
  FreeAgent,
  FreeAgentNegotiation,
  LoanRecommendation,
  LoanOutcome,
  ManagerProfile,
  TransferAddOn,
} from "./types";
import type {
  BoardDirectiveEvaluationResult,
  BreakthroughResult,
  FormMomentumUpdate,
  HistoricalWorldMatchState,
  InjuryResult,
  InjurySetbackResult,
  NPCScoutWeekResult,
  OfficialFixture,
  PlayerDevelopmentResult,
  SimulatedFixture,
  TickResult,
  Transfer,
} from "./weekly/types";
import { getDifficultyModifiers, scaleReputationChange } from "./difficulty";
import {
  processNPCScoutingWeek,
  restNPCScout,
} from "../career/npcScouts";
import { evaluateBoardDirectives } from "../career/management";
import {
  processYouthAging,
  reconcileYouthSigningPlacements,
  UNSIGNED_YOUTH_MAX_COMPLETED_SEASONS,
} from "../youth/generation";
import { projectAlumniMovements } from "../youth/alumniMovements";
import { processAlumniWeek, generateAlumniSeasonSummary } from "../youth/alumni";
import { getRegionalYouthCountries, regionalIntakeForNextWeek } from "../youth/regionalIntake";
import { generateSeasonEvents, getActiveSeasonEvents } from "./seasonEvents";
import { applySeasonEventEffects } from "./seasonEventEffects";
import {
  rateSimulatedAppearances,
} from "../match/ratings";
import {
  processRegionalKnowledgeGrowth,
  synchronizeRegionalFamiliarity,
} from "../specializations/regionalKnowledge";
import { resolveScoutPerkModifiers } from "../specializations/perks";
import {
  deriveClubRecruitmentDoctrine,
  scoreDoctrineAgeFit,
  type ClubRecruitmentDoctrine,
} from "../world/recruitmentIdentity";
import {
  createRecruitmentHistoryIndex,
  deriveClubRecruitmentMemory,
  scoreRecruitmentMemoryFit,
  type ClubRecruitmentMemory,
} from "../world/recruitmentMemory";
import { assessTransferMotivation, type TransferMarketDecision } from "../world/transferMotivation";
import {
  decrementSuspensions,
  clearSeasonCards,
  processCardAccumulation,
} from "../match/discipline";
import { processActiveNegotiations } from "../firstTeam/negotiation";
import { processBoardWeekly } from "../firstTeam/boardAI";
import { processWeeklyGossip } from "../network/gossip";
import { processWeeklyReferrals } from "../network/referrals";
import { processWeeklyContactDecay } from "../network/contacts";
import { getContactCoverageCountry, getCountryDisplayName } from "../network/contacts";
import {
  processWeeklyAccessAgreements,
  revokeAccessAgreements,
} from "../consequences/accessAgreements";
import type { CardEvent, DisciplinaryRecord, TransferNegotiation, BoardReaction, BoardProfile, TacticalMatchup } from "./types";
import { calculateTacticalMatchup } from "../match/tactics";
import {
  processRelegationPromotionIncludingFixtures,
  applyRelegationResult,
} from "../world/relegation";
import type { RelegationResult } from "../world/relegation";
import { processContractExpiries } from "../freeAgents/expiry";
import { tickFreeAgentPool } from "../freeAgents/pool";
import { committedFreeAgentSigningNews } from "../freeAgents/signingNews";
import { buildAcademyPromotionNews } from "../youth/academyPromotionNews";
import { discoverFreeAgents } from "../freeAgents/discovery";
import { processFreeAgentNegotiationDeadlines } from "../freeAgents/negotiation";
import type { FreeAgentPool } from "./types";
import { weeklyScoutingWork } from "./weeklyScoutingWork";
import { isTransferWindowOpen } from "./transferWindow";
import {
  processLoanReturns,
  processAILoanDeals,
  processLoanPerformance,
  processLoanRecalls,
  evaluateLoanOutcome,
  createLoanSelectionPriorityIndex,
  type LoanSelectionPriority,
} from "../world/loans";
import { getActiveEquipmentBonuses } from "../finance/equipmentBonuses";
import {
  assessClubAffordability,
  assessClubAffordabilityFromContext,
  buildClubAffordabilityContext,
  type ClubAffordabilityContext,
  settleRelegationClubObligations,
  settleTriggeredClubObligations,
  settleWeeklyClubObligations,
} from "../finance/clubEconomics";
import { calculateMarketValue } from "../players/generation";
import { settleSeasonContracts } from "../freeAgents/contractSettlement";
import { settleLoanClosures } from "../world/loanClosureSettlement";
import { getScoutHomeCountry } from "../world/travel";
import { getTransferFlowProbability } from "../world/transfers";
import {
  getLifecycleWorld,
  resolvePlayerMovements,
  type PlayerMovementIntent,
} from "../world/playerLifecycle";
import {
  deriveRecruitmentOpportunities,
  type RecruitmentOpportunity,
  type RecruitmentOpportunityOutcome,
} from "../recruitment";
import { processLoanOutcomeReputation } from "../firstTeam/loanIntegration";
import { applyScoutSkillXp } from "../scout/progression";
import { settleAlumniDebuts } from "../scout/placementLearning";
import { applyFixtureResults, getSeasonLength, getWeekFixtureIds, isGameDateAtOrAfter } from "./gameDate";
import { selectLatestReportsByCaseOpenedInRange } from "../reports/reportAccountability";
import { recordCompletedSeason, recordPlayerSeasonRatings } from "../world/worldHistory";
import {
  collectCausallyReferencedPlayerIds,
  retainMatchRatingsForFixtures,
  retainRequiredFixtureHistory,
} from "../world/saveRetention";
import {
  appendPlayerDevelopmentHistory,
  createDevelopmentEnvironmentIndex,
  createPlayerDevelopmentHistoryEntry,
  evaluatePlayerDevelopmentEnvironment,
  type DevelopmentEnvironmentIndex,
  type PlayerDevelopmentEnvironmentProjection,
} from "../world/developmentEnvironment";
import {
  applyDevelopmentAbilityChange,
  computeSemanticBreakthrough,
  computeSemanticPlayerDevelopment,
  hasSemanticImprovement,
} from "../players/development";
import { applyClubPhilosophySeasonStart } from "../world/clubPhilosophyTransitions";
import { refreshCulturalCalendarState } from "../world/culturalCalendarState";
import { applyWorldConditionSeasonStart } from "../world/worldConditions";
import {
  buildStandingsByLeague,
  type StandingsByLeague,
} from "./standings";
import { ADJACENT_POSITIONS, getFormationSlots, scoreTacticalFit } from "../firstTeam/systemFit";
import { getBestRole } from "../players/roles";
import { simulateAbstractCompetitionWeek } from "../world/abstractCompetition";
import { clubForOfficialFixture, openContinentalCompetitions } from "../world/continentalCompetition";
import {
  getEligibleMatchRoster,
  wouldBreachCompetitiveOutflowGuard,
  wouldBreachCompetitiveRosterFloor,
} from "../match/eligibleRoster";
import { calculatePlayerWeeklyWage, getContractWageBaseline } from "../finance/wages";
import { proposeTransferAgreement, type TransferAgreementProposal } from "../transfers/transferAgreement";
import { formatTransferNewsBody } from "../transfers";
import { assessRetirementIntent } from "../transfers/retirementPlanning";
import { applyWeeklyPlayerResults } from "./weekly/stateApplication";
import {
  buildWeeklyInjurySetbacks,
  runWeeklyContactNetworkPhase,
  runWeeklyLoanPhase,
} from "./weekly/tickPhases";
import {
  addToInjuryHistory,
  computeInjurySetback,
  createWeeklyPlayerSimulationInputs,
  processFormMomentum,
  processInjuries,
  processPlayerDevelopment,
} from "./weekly/playerSimulation";

export { getSeasonLength } from "./gameDate";
export {
  createWeeklyPlayerRatingIndex,
  isFormMomentumUpdateNoOp,
} from "./weekly/playerSimulation";
export type {
  BoardDirectiveEvaluationResult,
  BreakthroughResult,
  FormMomentumUpdate,
  HistoricalWorldMatchState,
  InjuryResult,
  InjurySetbackResult,
  NPCScoutWeekResult,
  PlayerDevelopmentResult,
  SimulatedFixture,
  TickResult,
  Transfer,
} from "./weekly/types";

// =============================================================================
// PUBLIC RESULT TYPES
// =============================================================================

// =============================================================================
// CONSTANTS
// =============================================================================

/**
 * Fatigue recovered per week from natural rest (no rest activity).
 * Rest activities grant an additional bonus on top.
 */
const BASE_WEEKLY_FATIGUE_RECOVERY = 10;

/** Maximum fatigue. At 100 the scout is completely burned out. */
const MAX_FATIGUE = 100;

/** Probability that any fit player gets injured in a given week. */
const BASE_INJURY_PROBABILITY = 0.02;

const MAX_RECRUITMENT_DRIVEN_TRANSFERS_PER_WEEK = 2;
const ACTIONABLE_RECRUITMENT_OUTCOMES = new Set<RecruitmentOpportunityOutcome>([
  "delivered",
  "trial",
  "accepted",
]);

/** Minimum injury duration (weeks) to trigger a physical setback on recovery. */
const SERIOUS_INJURY_THRESHOLD = 4;

// =============================================================================
// INTERNAL HELPERS
// =============================================================================

/**
 * Generate a new unique ID string (not cryptographically secure — used for
 * game entity IDs only where determinism matters more than security).
 */
function generateId(prefix: string, rng: RNG): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 12; i++) {
    id += chars[rng.nextInt(0, chars.length - 1)];
  }
  return `${prefix}_${id}`;
}

/**
 * Clamp a number to [min, max] inclusive.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// =============================================================================
// FIXTURE SIMULATION
// =============================================================================

interface LineupRoleFit {
  traits: Player["playerTraits"];
  byPosition: Map<Position, number>;
  slotFit?: LineupSlotFit;
}

interface LineupSlotFit {
  position: Position;
  secondaryPositions: Player["secondaryPositions"];
  tacticalStyle: Club["tacticalStyle"];
  commonBonus: number;
  byPosition: Record<Position, number>;
}

type LineupRoleCache = WeakMap<Player["attributes"], LineupRoleFit>;

// Attributes, traits, positions and the club style can change independently.
// Form, ability and loan commitments are always read from the current week.
const matchRoleFitCache: LineupRoleCache = new WeakMap();

function lineupSlotFit(player: Player, club: Club, cache?: LineupRoleCache): LineupSlotFit {
  let entry = cache?.get(player.attributes);
  if (!entry || entry.traits !== player.playerTraits) {
    entry = { traits: player.playerTraits, byPosition: new Map() };
    cache?.set(player.attributes, entry);
  }
  const prior = entry.slotFit;
  if (
    prior && prior.position === player.position
    && prior.secondaryPositions === player.secondaryPositions
    && prior.tacticalStyle === club.tacticalStyle
  ) return prior;

  const bonuses = {} as Record<Position, number>;
  for (const target of ALL_POSITIONS) {
    let adjustment: number;
    if (player.position === target) adjustment = 24;
    else if (player.secondaryPositions.includes(target)) adjustment = 10;
    else if (ADJACENT_POSITIONS[player.position]?.includes(target)
        || ADJACENT_POSITIONS[target]?.includes(player.position)) adjustment = -18;
    else {
      bonuses[target] = Number.NEGATIVE_INFINITY;
      continue;
    }
    let roleFit = entry.byPosition.get(target);
    if (roleFit === undefined) {
      roleFit = getBestRole(player, target).suitability;
      entry.byPosition.set(target, roleFit);
    }
    bonuses[target] = adjustment + Math.round(roleFit * 0.15);
  }
  const fit: LineupSlotFit = {
    position: player.position,
    secondaryPositions: player.secondaryPositions,
    tacticalStyle: club.tacticalStyle,
    commonBonus: Math.round(((player.attributes.stamina ?? 10) - 10) * 3)
      + Math.round(scoreTacticalFit(player, club) * 0.17),
    byPosition: bonuses,
  };
  entry.slotFit = fit;
  return fit;
}

/** Select starters, resolving tactical-slot ties in canonical player order. */
export function selectStartingXI(
  club: Club,
  players: Record<string, Player>,
  disciplinaryRecords: Record<string, DisciplinaryRecord> = {},
  loanSelectionPriorities?: ReadonlyMap<string, LoanSelectionPriority>,
  manager?: ManagerProfile,
  roleFitCache?: LineupRoleCache,
  eligible = getEligibleMatchRoster(club, players, disciplinaryRecords),
  matchPositions?: Record<string, Position>,
): Player[] {
  const selectionScore = (player: Player): number => {
    const loanPriority = loanSelectionPriorities?.get(player.id);
    const promisedRoleBonus = loanPriority?.loanClubId === club.id
      ? loanPriority.bonus
      : 0;
    return player.currentAbility + player.form * 2 + promisedRoleBonus;
  };
  const compareSelection = (left: Player, right: Player): number => {
    const scoreDelta = selectionScore(right) - selectionScore(left);
    return scoreDelta !== 0 ? scoreDelta : left.id.localeCompare(right.id);
  };

  if (eligible.length <= 11) return eligible.sort(compareSelection);

  const fillRemainingPlaces = (selected: Player[], remaining: Player[]) => {
    const usedKeeper = selected.some(player => player.position === "GK");
    remaining.sort((a, b) => (usedKeeper ? Number(a.position === "GK") - Number(b.position === "GK") : 0)
      || compareSelection(a, b));
    selected.push(...remaining.slice(0, 11 - selected.length));
  };

  const managerProfile = manager ?? (club as Club & { manager?: ManagerProfile }).manager;
  if (!managerProfile) {
    eligible.sort(compareSelection);
    const selected: Player[] = [];
    const selectedIds = new Set<string>();
    const take = (positions: Set<Position>, limit: number) => {
      for (const player of eligible) {
        if (selected.length >= 11 || limit <= 0) break;
        if (!selectedIds.has(player.id) && positions.has(player.position)) {
          selected.push(player);
          selectedIds.add(player.id);
          limit--;
        }
      }
    };

    take(new Set<Position>(["GK"]), 1);
    take(new Set<Position>(["CB", "LB", "RB"]), 4);
    take(new Set<Position>(["CDM", "CM", "CAM"]), 4);
    take(new Set<Position>(["LW", "RW", "ST"]), 2);

    if (selected.length < 11) fillRemainingPlaces(selected, eligible.filter(player => !selectedIds.has(player.id)));
    return selected;
  }

  const candidatesByPosition: Partial<Record<Position, number>> = {};
  const candidates = eligible.map((player) => {
    const primary = player.position;
    candidatesByPosition[primary] = (candidatesByPosition[primary] ?? 0) + 1;
    for (let i = 0; i < player.secondaryPositions.length; i++) {
      const position = player.secondaryPositions[i];
      if (position !== primary && player.secondaryPositions.indexOf(position) === i) {
        candidatesByPosition[position] = (candidatesByPosition[position] ?? 0) + 1;
      }
    }
    const fit = lineupSlotFit(player, club, roleFitCache);
    const loan = loanSelectionPriorities?.get(player.id);
    const score = player.currentAbility + Math.round(player.form * 6)
      + fit.commonBonus + (loan?.loanClubId === club.id ? loan.bonus : 0);
    return { player, byPosition: fit.byPosition, score, chosen: false };
  });
  // Stable sort retains formation order for repeated positions. Rarer exact
  // alternatives are filled before more heavily covered slots.
  const formationSlots = getFormationSlots(managerProfile.preferredFormation)
    .sort((left, right) => (candidatesByPosition[left] ?? 0) - (candidatesByPosition[right] ?? 0)
      || left.localeCompare(right));

  const selected: Player[] = [];
  for (const position of formationSlots) {
    if (selected.length >= 11) break;
    let best: typeof candidates[number] | undefined;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const candidate of candidates) {
      if (candidate.chosen) continue;
      const score = candidate.score + candidate.byPosition[position];
      if (score > bestScore || (best && score === bestScore && candidate.player.id.localeCompare(best.player.id) < 0)) {
        best = candidate;
        bestScore = score;
      }
    }
    if (best && Number.isFinite(bestScore)) {
      best.chosen = true;
      selected.push(best.player);
      if (matchPositions && best.player.position !== position) matchPositions[best.player.id] = position;
    }
  }
  if (selected.length < 11) {
    const remaining = candidates.filter(candidate => !candidate.chosen).map(candidate => candidate.player);
    fillRemainingPlaces(selected, remaining);
  }

  return selected;
}

function lineupAverageAbility(players: readonly Player[]): number {
  if (players.length === 0) return 100;
  return players.reduce((total, player) => total + player.currentAbility, 0) / players.length;
}

/**
 * Apply a weather modifier to a team's effective ability.
 * Heavy conditions tend to reduce quality and close the gap between teams.
 */
function weatherAbilityModifier(weather: Weather): number {
  const modifiers: Record<Weather, number> = {
    clear: 1.0,
    cloudy: 0.98,
    rain: 0.92,
    heavyRain: 0.85,
    snow: 0.80,
    windy: 0.90,
  };
  return modifiers[weather];
}

/** Reconstruct sheets opened before fixture rules were stored with the watch. */
function legacyFixtureChances(
  rng: RNG,
  home: readonly Player[],
  away: readonly Player[],
  weather: Weather,
  tactics: TacticalMatchup | undefined,
) {
  const weatherMod = weatherAbilityModifier(weather);
  const homeStrength = lineupAverageAbility(home) * (1 + (tactics?.homeModifier ?? 0) * 0.5);
  const awayStrength = lineupAverageAbility(away) * (1 + (tactics?.awayModifier ?? 0) * 0.5);
  const rawHomeShare = homeStrength / Math.max(1, homeStrength + awayStrength);
  const homeShare = clamp(0.5 + (rawHomeShare - 0.5) * weatherMod + 0.055, 0.05, 0.95);
  const goalTempo = 2.45 * (0.85 + 0.15 * weatherMod);
  return {
    home: home.length ? samplePoisson(goalTempo * homeShare, rng) : 0,
    away: away.length ? samplePoisson(goalTempo * (1 - homeShare), rng) : 0,
  };
}

/**
 * Generate an attendance figure for a fixture.
 * Better clubs and home advantage boost attendance.
 */
function generateAttendance(
  homeClub: Club,
  rng: RNG,
): number {
  // Base attendance scales with club reputation
  const base = homeClub.reputation * 400; // rep 50 → ~20 000
  const variance = rng.gaussian(0, base * 0.1);
  return Math.round(clamp(base + variance, 500, 90000));
}

/**
 * Simulate a single fixture and return the updated fixture with scores.
 *
 * Match tempo and the share of chances depend on lineups, conditions and home advantage.
 */
export function resolveOfficialFixture(
  state: GameState,
  fixture: Fixture,
  {
    disciplinaryRecords = state.disciplinaryRecords ?? {},
    loanSelectionPriorities = createLoanSelectionPriorityIndex(state.activeLoans ?? []),
    recordOpenShot,
  }: {
    disciplinaryRecords?: Record<string, DisciplinaryRecord>;
    loanSelectionPriorities?: ReadonlyMap<string, LoanSelectionPriority>;
    recordOpenShot?: (shot: NonScoringShot) => void;
  } = {},
): OfficialFixture {
  const { clubs, managerProfiles, players, continentalCompetitions: editions } = state;
  const season = fixture.season ?? state.currentSeason;
  const country = fixture.continentalHostCountry ?? state.leagues[fixture.leagueId]?.country ?? "";
  const rng = createRNG(`${state.runManifest?.rootSeed ?? state.seed}:official:s${season}:w${fixture.week}:${fixture.id}`);
  const cards: CardEvent[] = [];
  const homeClub = clubs[fixture.homeClubId];
  const awayClub = clubs[fixture.awayClubId];

  const weather = fixture.weather ?? fixtureWeather(rng, fixture.week, fixture.season ?? season, country);
  const matchPositions: Record<string, Position> = {};
  const lineUp = (club: Club | undefined) => {
    if (!club) return { starters: [], bench: [] };
    club = clubForOfficialFixture(club, fixture, editions);
    const eligible = getEligibleMatchRoster(club, players, disciplinaryRecords);
    const starters = selectStartingXI(club, players, disciplinaryRecords, loanSelectionPriorities, managerProfiles[club.id], matchRoleFitCache, eligible, matchPositions);
    const starterIds = new Set(starters.map((player) => player.id));
    const bench = eligible.filter((player) => !starterIds.has(player.id))
      .sort((a, b) => b.currentAbility - a.currentAbility || a.id.localeCompare(b.id));
    return { starters, bench };
  };
  const home = lineUp(homeClub);
  const away = lineUp(awayClub);

  // Calculate tactical matchup between the two clubs' styles
  let tacticalMatchup: TacticalMatchup | undefined;
  if (homeClub?.tacticalStyle && awayClub?.tacticalStyle) {
    tacticalMatchup = calculateTacticalMatchup(
      homeClub.tacticalStyle,
      awayClub.tacticalStyle,
    );
  }

  const openLegacyWatch = state.activeFixtureWatch?.fixtureId === fixture.id && !state.activeFixtureWatch.resolutionRules;
  const legacy = openLegacyWatch
    ? legacyFixtureChances(rng, home.starters, away.starters, weather, tacticalMatchup)
    : undefined;

  const attendance = homeClub
    ? generateAttendance(homeClub, rng)
    : rng.nextInt(5000, 30000);

  const lineupRng = legacy ? rng : rng.fork("lineups");
  const homePlayed = playDiscipline(lineupRng, fixture.id, planAppearances(home.starters, home.bench, lineupRng), cards);
  const awayPlayed = playDiscipline(lineupRng, fixture.id, planAppearances(away.starters, away.bench, lineupRng), cards);
  const { homeScorers, awayScorers, playerTotals } = legacy
    ? { homeScorers: playGoals(rng, homePlayed, legacy.home), awayScorers: playGoals(rng, awayPlayed, legacy.away), playerTotals: undefined }
    : simulateFixtureChances(rng.fork(CAUSAL_FIXTURE_RULES), homePlayed, awayPlayed, weather, matchPositions, tacticalMatchup, recordOpenShot);
  const homeGoals = homeScorers.length;
  const awayGoals = awayScorers.length;
  const scorers = [...homeScorers, ...awayScorers].sort((a, b) => a.minute - b.minute);
  const substitutions = recordedSubstitutions(homePlayed, awayPlayed);
  const playerRatings = rateSimulatedAppearances(legacy ? rng : rng.fork("ratings"), homePlayed, awayPlayed, homeGoals, awayGoals, scorers, fixture.id, matchPositions, {
    home: { formation: managerProfiles[fixture.homeClubId]?.preferredFormation, style: homeClub?.tacticalStyle?.tacticalIdentity },
    away: { formation: managerProfiles[fixture.awayClubId]?.preferredFormation, style: awayClub?.tacticalStyle?.tacticalIdentity },
    occupiedMinutes: [...scorers, ...cards, ...substitutions].map(event => event.minute),
  }, playerTotals);

  return {
    ...fixture,
    played: true,
    homeGoals,
    awayGoals,
    attendance,
    weather,
    scorers,
    playerRatings,
    ...(!legacy && { resolutionRules: CAUSAL_FIXTURE_RULES }),
    officialEvents: {
      cards,
      substitutions,
    },
  };
}

/**
 * Simulate all unplayed fixtures for the current week across all leagues.
 */
function simulateWeekFixtures(
  state: GameState,
  cards: CardEvent[],
  disciplinaryRecords?: Record<string, DisciplinaryRecord>,
): SimulatedFixture[] {
  const results: SimulatedFixture[] = [];
  const options = {
    disciplinaryRecords: disciplinaryRecords ?? state.disciplinaryRecords ?? {},
    loanSelectionPriorities: createLoanSelectionPriorityIndex(state.activeLoans ?? []),
  };

  for (const id of [...getWeekFixtureIds(state.fixtures, state.currentSeason, state.currentWeek)].sort()) {
    const fixture = state.fixtures[id];
    if (!fixture.played) {
      const official = resolveOfficialFixture(state, fixture, options);
      results.push(official);
      cards.push(...official.officialEvents.cards);
    } else if (fixture.pendingWeeklyAccounting && fixture.officialEvents && fixture.homeGoals !== undefined
      && fixture.awayGoals !== undefined && fixture.attendance !== undefined && fixture.weather) {
      // The match summary posted the score. Apply form, appearances, cards and injuries
      // here with the rest of the competition, including after a save and reload.
      const { pendingWeeklyAccounting: _pending, ...played } = fixture;
      results.push({ ...played, played: true, homeGoals: fixture.homeGoals, awayGoals: fixture.awayGoals,
        attendance: fixture.attendance, weather: fixture.weather, playerRatings: state.matchRatings[id] });
      cards.push(...fixture.officialEvents.cards);
    }
  }

  return results;
}

/**
 * Resolve the players who actually participated in a simulated fixture.
 * Ratings cover starters and substitutes who actually played.
 * Filtering each club roster preserves the historical home/away squad order.
 */
export function getSimulatedCardParticipants(
  fixture: Pick<SimulatedFixture, "homeClubId" | "awayClubId" | "playerRatings">,
  clubs: Record<string, Club>,
  players: Record<string, Player>,
): { homePlayers: Player[]; awayPlayers: Player[] } {
  const participantIds = new Set(Object.keys(fixture.playerRatings ?? {}));
  const playersForClub = (clubId: string): Player[] => {
    const club = clubs[clubId];
    if (!club) return [];
    return [...new Set([...club.playerIds, ...(club.loanedInPlayerIds ?? []), ...(club.academyPlayerIds ?? [])])]
      .filter((playerId) => participantIds.has(playerId))
      .map((playerId) => players[playerId])
      .filter((player): player is Player => !!player);
  };

  return {
    homePlayers: playersForClub(fixture.homeClubId),
    awayPlayers: playersForClub(fixture.awayClubId),
  };
}

// =============================================================================
// STANDINGS UPDATE
// =============================================================================

// Re-export buildStandings from the extracted module for backward compatibility.
// This avoids circular dependencies (relegation.ts also needs buildStandings).
export { buildStandings } from "./standings";

/**
 * Establish football history for the completed weeks of a season without
 * advancing any player-owned game systems. This is intentionally narrower
 * than `processWeeklyTick`: it shares the canonical fixture, selection,
 * rating, card, injury, and form authorities, while excluding development,
 * transfers, loans, finances, contacts, scout progression, and inbox output.
 *
 * A separate named RNG is used for each historical week. The bootstrap is
 * therefore deterministic and cannot consume or perturb the live weekly RNG
 * stream that begins when the player takes control.
 */
export function simulateHistoricalWorldMatchWeeks(
  state: GameState,
  endWeekExclusive: number,
): HistoricalWorldMatchState {
  const seasonLength = getSeasonLength(state.fixtures, state.currentSeason);
  const lastHistoricalWeek = Math.min(
    seasonLength,
    Math.max(0, Math.trunc(endWeekExclusive) - 1),
  );
  if (lastHistoricalWeek < 1) {
    return {
      fixtures: state.fixtures,
      players: state.players,
      matchRatings: state.matchRatings,
      disciplinaryRecords: state.disciplinaryRecords ?? {},
    };
  }

  let fixtures = { ...state.fixtures };
  let players = { ...state.players };
  let matchRatings = { ...state.matchRatings };
  let disciplinaryRecords = { ...(state.disciplinaryRecords ?? {}) };

  for (let week = 1; week <= lastHistoricalWeek; week += 1) {
    const weekState: GameState = {
      ...state,
      currentWeek: week,
      fixtures,
      players,
      matchRatings,
      disciplinaryRecords,
    };
    const rng = createRNG(
      `${state.runManifest.rootSeed}:historical-world-match:s${state.currentSeason}:w${week}`,
    );

    const cardEvents: CardEvent[] = [];
    const detailedFixtures = simulateWeekFixtures(
      weekState,
      cardEvents,
      disciplinaryRecords,
    );
    const abstractWeek = simulateAbstractCompetitionWeek({
      resolvedFixtureIds: new Set(detailedFixtures.map(f => f.id)),
      worldSeed: state.seed,
      disciplinaryRecords,
      season: state.currentSeason,
      week,
      seasonLength,
      leagues: state.leagues,
      clubs: state.clubs,
      players,
      fixtures,
      matchRatings,
    });
    const fixturesPlayed: SimulatedFixture[] = [
      ...detailedFixtures,
      ...abstractWeek.fixturesPlayed,
    ];

    cardEvents.push(...abstractWeek.cardEvents);
    disciplinaryRecords = processCardAccumulation(
      cardEvents,
      decrementSuspensions(disciplinaryRecords),
      state.currentSeason,
    ).updatedRecords;

    const playerInputs = createWeeklyPlayerSimulationInputs(weekState.players, fixturesPlayed);
    const formMomentumUpdates = processFormMomentum(weekState, fixturesPlayed, playerInputs);
    const injuries = processInjuries(weekState, rng, fixturesPlayed, playerInputs);
    const updatedPlayers = { ...players };

    // Match the canonical advancement order: momentum, availability, then the
    // persisted rating history. Momentum owns the weekly form value.
    for (const update of formMomentumUpdates) {
      const player = updatedPlayers[update.playerId];
      if (!player) continue;
      updatedPlayers[update.playerId] = {
        ...player,
        form: clamp(Math.round(update.form * 10) / 10, -3, 3),
        formMomentum: update.formMomentum,
        formTrend: update.formTrend,
        formLockWeeks: update.formLockWeeks,
      };
    }

    for (const [playerId, player] of Object.entries(updatedPlayers)) {
      if (player.injured && player.injuryWeeksRemaining > 0) {
        const remaining = player.injuryWeeksRemaining - 1;
        const recovered = remaining === 0;
        updatedPlayers[playerId] = {
          ...player,
          injured: !recovered,
          injuryWeeksRemaining: remaining,
          currentInjury: recovered
            ? undefined
            : player.currentInjury
              ? { ...player.currentInjury, weeksRemaining: remaining }
              : undefined,
          injuryHistory: recovered && player.injuryHistory
            ? { ...player.injuryHistory, reinjuryWindowWeeksLeft: 4 }
            : player.injuryHistory,
        };
      } else if (
        !player.injured
        && player.injuryHistory
        && player.injuryHistory.reinjuryWindowWeeksLeft > 0
      ) {
        updatedPlayers[playerId] = {
          ...player,
          injuryHistory: {
            ...player.injuryHistory,
            reinjuryWindowWeeksLeft:
              player.injuryHistory.reinjuryWindowWeeksLeft - 1,
          },
        };
      }
    }

    for (const injuryResult of injuries) {
      const player = updatedPlayers[injuryResult.playerId];
      if (!player) continue;
      updatedPlayers[injuryResult.playerId] = {
        ...player,
        injured: true,
        injuryWeeksRemaining: injuryResult.weeksOut,
        currentInjury: injuryResult.injury,
        injuryHistory: addToInjuryHistory(player, injuryResult.injury),
      };
    }

    fixtures = { ...fixtures };
    matchRatings = { ...matchRatings };
    for (const played of fixturesPlayed) {
      fixtures[played.id] = played;
      if (!played.playerRatings) continue;
      matchRatings[played.id] = played.playerRatings;
      for (const [playerId, rating] of Object.entries(played.playerRatings)) {
        const player = updatedPlayers[playerId];
        if (!player) continue;
        const recent = [
          ...(player.recentMatchRatings ?? []),
          {
            fixtureId: played.id,
            week,
            season: state.currentSeason,
            rating: rating.rating,
          },
        ].slice(-6);
        updatedPlayers[playerId] = {
          ...player,
          recentMatchRatings: recent,
        };
      }
    }
    players = updatedPlayers;
  }

  return { fixtures, players, matchRatings, disciplinaryRecords };
}

// =============================================================================
// AI TRANSFERS
// =============================================================================

/**
 * Find a suitable destination club for a player.
 * Simple heuristic: club with closest reputation to player's market value tier,
 * sufficient budget, and a different league (for variety).
 */
export interface TransferDestinationIndex {
  clubs: readonly Club[];
  primaryPositionCountByClub: ReadonlyMap<string, ReadonlyMap<Position, number>>;
  doctrineByClub: ReadonlyMap<string, ClubRecruitmentDoctrine>;
  recruitmentMemoryByClub: ReadonlyMap<string, ClubRecruitmentMemory>;
  /** Same-tick arrivals reserve capacity before authoritative movement commit. */
  reservedIncomingByClub: Map<string, number>;
  affordabilityByClub: ClubAffordabilityContext;
  /** Approved incoming wages reserved before canonical movements commit. */
  reservedWeeklyCommitmentByClub: Map<string, number>;
}

/** Immutable club facts reused by every transfer candidate in one tick. */
export function createTransferDestinationIndex(state: GameState): TransferDestinationIndex {
  const clubs = Object.values(state.clubs);
  const primaryPositionCountByClub = new Map<string, ReadonlyMap<Position, number>>();
  const doctrineByClub = new Map<string, ClubRecruitmentDoctrine>();
  const recruitmentMemoryByClub = new Map<string, ClubRecruitmentMemory>();
  const history = createRecruitmentHistoryIndex(state);
  for (const club of clubs) {
    const positionCounts = new Map<Position, number>();
    for (const playerId of club.playerIds) {
      const position = state.players[playerId]?.position;
      if (!position) continue;
      positionCounts.set(position, (positionCounts.get(position) ?? 0) + 1);
    }
    primaryPositionCountByClub.set(club.id, positionCounts);
    doctrineByClub.set(club.id, deriveClubRecruitmentDoctrine({
      club,
      seed: state.seed,
      season: state.currentSeason,
      manager: state.managerProfiles?.[club.id],
      runManifest: state.runManifest,
    }));
    recruitmentMemoryByClub.set(
      club.id,
      deriveClubRecruitmentMemory(state, club.id, undefined, history),
    );
  }
  return {
    clubs,
    primaryPositionCountByClub,
    doctrineByClub,
    recruitmentMemoryByClub,
    reservedIncomingByClub: new Map(),
    affordabilityByClub: buildClubAffordabilityContext(state.clubs, state.players),
    reservedWeeklyCommitmentByClub: new Map(),
  };
}

export function findTransferDestination(
  player: Player,
  fromClub: Club,
  state: GameState,
  rng: RNG,
  index?: TransferDestinationIndex,
  isEligibleDestination?: (club: Club) => boolean,
): Club | null {
  // Target market value tier: reputation roughly proportional to player quality
  const targetReputation = Math.round((player.currentAbility / 200) * 100);
  const fromCountry = state.leagues[fromClub.leagueId]?.country ?? "";

  const candidates = (index?.clubs ?? Object.values(state.clubs)).filter((club) => {
    if (club.id === fromClub.id) return false;
    if (club.budget < player.marketValue * 0.5) return false;
    const reservedIncoming = index?.reservedIncomingByClub.get(club.id) ?? 0;
    if (club.playerIds.length + reservedIncoming >= 30) return false;
    const repDiff = Math.abs(club.reputation - targetReputation);
    return repDiff <= 20 && (!isEligibleDestination || isEligibleDestination(club));
  });

  if (candidates.length === 0) return null;

  const weighted = candidates.map((club) => {
    const country = state.leagues[club.leagueId]?.country ?? "";
    const crossBorder = country !== fromCountry;
    const flowWeight = getTransferFlowProbability(fromCountry, country);
    const reputationFit = Math.max(
      0.2,
      1 - Math.abs(club.reputation - targetReputation) / 25,
    );
    const samePositionCount = index
      ? index.primaryPositionCountByClub.get(club.id)?.get(player.position) ?? 0
      : club.playerIds.reduce((count, playerId) => (
          state.players[playerId]?.position === player.position ? count + 1 : count
        ), 0);
    const squadNeed = samePositionCount === 0 ? 2.2 : samePositionCount === 1 ? 1.5 : 0.75;
    const doctrine = index?.doctrineByClub.get(club.id)
      ?? deriveClubRecruitmentDoctrine({
        club,
        seed: state.seed,
        season: state.currentSeason,
        manager: state.managerProfiles?.[club.id],
        runManifest: state.runManifest,
      });
    const ageFit = 0.72 + scoreDoctrineAgeFit(player.age, doctrine) / 100 * 0.58;
    const reachFit = crossBorder
      ? doctrine.geographicReach === "global" ? 1.28
        : doctrine.geographicReach === "international" ? 1.12
          : 0.82
      : 1.08;
    const pathwayFit = player.age <= 23
      ? 0.8 + doctrine.pathwayPatience / 250
      : 1;
    const readinessFit = player.currentAbility >= 120
      ? 0.9 + (100 - doctrine.pathwayPatience) / 500
      : 1;
    const philosophyFit = ageFit * reachFit * pathwayFit * readinessFit;
    const recruitmentMemory = index?.recruitmentMemoryByClub.get(club.id)
      ?? deriveClubRecruitmentMemory(state, club.id);
    const memoryFit = scoreRecruitmentMemoryFit(
      recruitmentMemory,
      player,
      crossBorder,
    );

    return {
      item: club,
      weight: Math.max(
        0.001,
        flowWeight * reputationFit * squadNeed * philosophyFit * memoryFit,
      ),
    };
  });

  return rng.pickWeighted(weighted);
}

/** Select once among real viable packages; no reroll after an impossible destination. */
export function selectViableAITransferDestination(
  player: Player,
  fromClub: Club,
  state: GameState,
  rng: RNG,
  options: {
    index?: TransferDestinationIndex;
    spentBudget?: ReadonlyMap<string, number>;
    motivation?: TransferMarketDecision;
  } = {},
): { destination: Club; agreement: TransferAgreementProposal } | null {
  const index = options.index ?? createTransferDestinationIndex(state);
  const motivation = options.motivation ?? assessTransferMotivation(player, state);
  if (!motivation.willingToMove) return null;
  const agreements = new Map<string, TransferAgreementProposal>();
  const destination = findTransferDestination(player, fromClub, state, rng, index, (club) => {
    const agreement = proposeTransferAgreement({
      player, sellingClub: fromClub, buyingClub: club, state, motivation,
      affordabilityContext: index.affordabilityByClub[club.id],
    });
    if (!agreement.viable) return false;
    const affordability = agreement.affordability.result;
    if (affordability.remainingBudgetAfterReserve < (options.spentBudget?.get(club.id) ?? 0)
      || affordability.remainingWeeklyHeadroom < (index.reservedWeeklyCommitmentByClub.get(club.id) ?? 0)) return false;
    agreements.set(club.id, agreement);
    return true;
  });
  return destination ? { destination, agreement: agreements.get(destination.id)! } : null;
}

function isOpportunityDrivenTransferEligible(player: Player): boolean {
  if (player.injured || player.onLoan || player.age < 16) return false;
  return Boolean(player.contractClubId ?? player.clubId);
}

function getOpportunityConvictionFactor(
  conviction: "note" | "recommend" | "strongRecommend" | "tablePound",
): number {
  switch (conviction) {
    case "tablePound": return 1.18;
    case "strongRecommend": return 1.08;
    case "recommend": return 0.98;
    case "note":
    default:
      return 0.75;
  }
}

function getOpportunityFreshnessFactor(
  opportunity: RecruitmentOpportunity,
  state: GameState,
): number {
  const seasonLength = getSeasonLength(state.fixtures, opportunity.deliveredSeason);
  const deliveredOrdinal = opportunity.deliveredSeason * seasonLength + opportunity.deliveredWeek;
  const currentOrdinal = state.currentSeason * seasonLength + state.currentWeek;
  const weeksSinceDelivery = Math.max(0, currentOrdinal - deliveredOrdinal);
  if (weeksSinceDelivery <= 1) return 1.18;
  if (weeksSinceDelivery <= 4) return 1.08;
  if (weeksSinceDelivery <= 8) return 0.96;
  return 0.82;
}

function scoreOpportunityDrivenTransfer(
  player: Player,
  destination: Club,
  opportunity: RecruitmentOpportunity,
  state: GameState,
  index: TransferDestinationIndex,
  fee: number,
): number {
  const report = state.reports[opportunity.reportId];
  const doctrine = index.doctrineByClub.get(destination.id)
    ?? deriveClubRecruitmentDoctrine({
      club: destination,
      seed: state.seed,
      season: state.currentSeason,
      manager: state.managerProfiles?.[destination.id],
      runManifest: state.runManifest,
    });
  const samePositionCount = index.primaryPositionCountByClub.get(destination.id)?.get(player.position) ?? 0;
  const squadNeed = samePositionCount === 0 ? 1.22 : samePositionCount === 1 ? 1.1 : 0.88;
  const ageFit = 0.76 + scoreDoctrineAgeFit(player.age, doctrine) / 100 * 0.48;
  const qualityFit = 0.82 + Math.min(100, report?.qualityScore ?? 0) / 500;
  const convictionFit = getOpportunityConvictionFactor(report?.conviction ?? "note");
  const exclusivityFit = opportunity.exclusivity === "exclusive" ? 1.1
    : opportunity.exclusivity === "direct" ? 1.06
      : 0.96;
  const freshnessFit = getOpportunityFreshnessFactor(opportunity, state);
  const affordabilityFit = fee <= 0
    ? 0
    : clamp((destination.budget / fee) / 3.5, 0.6, 1.22);
  return squadNeed * ageFit * qualityFit * convictionFit * exclusivityFit * freshnessFit * affordabilityFit;
}

export interface OpportunityDrivenTransferSelectionOptions {
  index?: TransferDestinationIndex;
  spentBudget?: Map<string, number>;
  standingsByLeague?: StandingsByLeague;
  maxTransfers?: number;
}

function isPendingBackingReferral(state: GameState, opportunity: RecruitmentOpportunity): boolean {
  const deliveryId = opportunity.deliveryId;
  if (state.reportDeliveries[deliveryId]?.channel !== "seniorIntroduction") return false;
  const introduction = state.seniorIntroductions?.[deliveryId];
  if (!introduction?.backingCaseId || introduction.status !== "open" || introduction.pathway !== "transfer") return false;
  const file = state.prospectBacking?.[introduction.backingCaseId];
  return file?.status === "referred"
    && file.referralId === deliveryId
    && file.playerId === opportunity.playerId
    && file.destination?.clubId === opportunity.targetClubId;
}

/**
 * Delivered recommendations can influence real club action, but only within a
 * bounded lane and never by bypassing the authoritative lifecycle.
 */
export function selectOpportunityDrivenTransfers(
  state: GameState,
  rng: RNG,
  options: OpportunityDrivenTransferSelectionOptions = {},
): Transfer[] {
  const index = options.index ?? createTransferDestinationIndex(state);
  const spentBudget = options.spentBudget ?? new Map<string, number>();
  const candidateKeys = new Set<string>();
  const candidates: Array<{ transfer: Transfer; score: number; weeklyCommitment: number }> = [];

  const opportunities = deriveRecruitmentOpportunities(state);
  const backed = new Set(opportunities.filter(opportunity => isPendingBackingReferral(state, opportunity))
    .map(opportunity => opportunity.deliveryId));
  // Preserve ordinary draws even when a club holds more than one report on the same player.
  if (backed.size) opportunities.sort((a, b) => Number(backed.has(a.deliveryId)) - Number(backed.has(b.deliveryId)));
  for (const opportunity of opportunities) {
    if (!ACTIONABLE_RECRUITMENT_OUTCOMES.has(opportunity.outcome)) continue;
    const trial = state.seniorIntroductions?.[opportunity.deliveryId]?.vacancyTrial;
    if (trial && trial.status !== "passed") continue;
    const report = state.reports[opportunity.reportId];
    if (!report || report.conviction === "note") continue;
    const player = state.players[opportunity.playerId];
    if (!player || !isOpportunityDrivenTransferEligible(player)) continue;
    const ownerClubId = player.contractClubId ?? player.clubId;
    if (!ownerClubId) continue;
    const fromClub = state.clubs[ownerClubId];
    const destination = state.clubs[opportunity.targetClubId];
    if (!fromClub || !destination || fromClub.id === destination.id) continue;
    if (wouldBreachCompetitiveOutflowGuard(fromClub, state.players, player.id)) continue;
    const reservedIncoming = index.reservedIncomingByClub.get(destination.id) ?? 0;
    if (destination.playerIds.length + reservedIncoming >= 30) continue;
    const candidateKey = `${player.id}:${destination.id}`;
    if (candidateKeys.has(candidateKey)) continue;

    const agreement = proposeTransferAgreement({
      player,
      sellingClub: fromClub,
      buyingClub: destination,
      state,
      affordabilityContext: index.affordabilityByClub[destination.id],
    });
    if (!agreement.viable) continue;
    const fee = agreement.fee;
    const committedCost = fee
      + agreement.signingBonus
      + agreement.affordability.addOnReserve;
    const alreadySpent = spentBudget.get(destination.id) ?? 0;
    if (fee <= 0 || destination.budget - alreadySpent < committedCost) continue;

    const score = scoreOpportunityDrivenTransfer(
      player,
      destination,
      opportunity,
      state,
      index,
      fee,
    );
    if (score < 0.9) continue;
    const actionProbability = clamp(
      0.12 + (score - 0.9) * 0.32,
      0.08,
      0.48,
    );
    // Sounding out a second buyer must not reroll business elsewhere in the league.
    const buyerRng = backed.has(opportunity.deliveryId)
      ? rng.fork(JSON.stringify(["backed-transfer", state.currentSeason, state.currentWeek, player.id, destination.id]))
      : rng;
    if (!buyerRng.chance(actionProbability)) continue;

    candidateKeys.add(candidateKey);
    candidates.push({
      transfer: {
        ...(backed.has(opportunity.deliveryId) && { backingReferralId: opportunity.deliveryId }),
        playerId: player.id,
        fromClubId: fromClub.id,
        toClubId: destination.id,
        fee,
        wage: agreement.wage,
        contractLength: agreement.contractLength,
        signingBonus: agreement.signingBonus,
        addOns: agreement.addOns,
        contingentReserve: agreement.affordability.addOnReserve,
        agreedRole: agreement.role,
        week: state.currentWeek,
        season: state.currentSeason,
      },
      score,
      weeklyCommitment: agreement.affordability.result.weeklyCommitmentDelta,
    });
  }

  candidates.sort((left, right) =>
    right.score - left.score
    || right.transfer.fee - left.transfer.fee
    || left.transfer.playerId.localeCompare(right.transfer.playerId)
  );

  const selected: Transfer[] = [];
  const usedPlayers = new Set<string>();
  const usedDestinations = new Set<string>();
  const maxTransfers = options.maxTransfers ?? MAX_RECRUITMENT_DRIVEN_TRANSFERS_PER_WEEK;

  for (const { transfer, weeklyCommitment } of candidates) {
    if (selected.length >= maxTransfers) break;
    if (usedPlayers.has(transfer.playerId) || usedDestinations.has(transfer.toClubId)) continue;
    const destination = state.clubs[transfer.toClubId];
    const alreadySpent = spentBudget.get(transfer.toClubId) ?? 0;
    const committedCost = transfer.fee
      + (transfer.signingBonus ?? 0)
      + (transfer.contingentReserve ?? 0);
    if (!destination || destination.budget - alreadySpent < committedCost) continue;
    const reservedWages = index.reservedWeeklyCommitmentByClub.get(destination.id) ?? 0;
    if (!assessClubAffordabilityFromContext(index.affordabilityByClub[destination.id], {
      upfrontCost: alreadySpent + committedCost,
      weeklyWageCommitment: reservedWages + weeklyCommitment,
    }).affordable) continue;
    index.reservedWeeklyCommitmentByClub.set(destination.id, reservedWages + weeklyCommitment);
    spentBudget.set(transfer.toClubId, alreadySpent + committedCost);
    index.reservedIncomingByClub.set(
      transfer.toClubId,
      (index.reservedIncomingByClub.get(transfer.toClubId) ?? 0) + 1,
    );
    usedPlayers.add(transfer.playerId);
    usedDestinations.add(transfer.toClubId);
    selected.push(transfer);
  }

  return selected;
}

/**
 * Process AI club transfer activity for this week.
 * Clubs buy/sell players probabilistically based on their philosophy,
 * budget, and squad needs.
 */
function processAITransfers(state: GameState, rng: RNG, players: readonly Player[]): Transfer[] {
  const transfers: Transfer[] = [];
  // Track cumulative spending per club to prevent budget overspending
  const spentBudget = new Map<string, number>();
  const destinationIndex = createTransferDestinationIndex(state);
  const recruitmentDrivenTransfers = selectOpportunityDrivenTransfers(state, rng, {
    index: destinationIndex,
    spentBudget,
  });
  transfers.push(...recruitmentDrivenTransfers);
  const reservedPlayerIds = new Set(
    recruitmentDrivenTransfers.map((transfer) => transfer.playerId),
  );

  for (const player of players) {
    if (reservedPlayerIds.has(player.id)) continue;
    const motivation = assessTransferMotivation(player, state);
    if (!motivation.willingToMove) continue;
    if (!rng.chance(motivation.weeklyMoveProbability)) continue;

    const ownerClubId = player.contractClubId ?? player.clubId;
    const fromClub = state.clubs[ownerClubId];
    if (!fromClub) continue;
    if (wouldBreachCompetitiveOutflowGuard(fromClub, state.players, player.id)) continue;

    const selected = selectViableAITransferDestination(player, fromClub, state, rng, {
      index: destinationIndex, spentBudget, motivation,
    });
    if (!selected) continue;
    const { destination, agreement } = selected;
    const fee = agreement.fee;
    const committedCost = fee
      + agreement.signingBonus
      + agreement.affordability.addOnReserve;

    // Destination must still have budget (accounting for other transfers this tick)
    const alreadySpent = spentBudget.get(destination.id) ?? 0;
    if (destination.budget - alreadySpent < committedCost) continue;

    spentBudget.set(destination.id, alreadySpent + committedCost);
    destinationIndex.reservedWeeklyCommitmentByClub.set(destination.id,
      (destinationIndex.reservedWeeklyCommitmentByClub.get(destination.id) ?? 0)
      + agreement.affordability.result.weeklyCommitmentDelta);
    destinationIndex.reservedIncomingByClub.set(
      destination.id,
      (destinationIndex.reservedIncomingByClub.get(destination.id) ?? 0) + 1,
    );

    transfers.push({
      playerId: player.id,
      fromClubId: fromClub.id,
      toClubId: destination.id,
      fee,
      wage: agreement.wage,
      contractLength: agreement.contractLength,
      signingBonus: agreement.signingBonus,
      addOns: agreement.addOns,
      contingentReserve: agreement.affordability.addOnReserve,
      agreedRole: agreement.role,
      week: state.currentWeek,
      season: state.currentSeason,
    });
  }

  return transfers;
}

// =============================================================================
// INBOX MESSAGE GENERATION
// =============================================================================

/**
 * Build an inbox message ID from a descriptive prefix.
 */
function makeMessageId(prefix: string, rng: RNG): string {
  return generateId(`msg_${prefix}`, rng);
}

/**
 * Generate an assignment message from the scout's club.
 * Triggered probabilistically — not every week has an assignment.
 *
 * Assignments are filtered by the scout's primary specialization:
 *  - youth:     only players aged ≤ 21 (prospects / academy players)
 *  - firstTeam: only players aged ≥ 20 (senior professionals)
 *  - regional:  any age, but prefer the scout's home country
 *  - data:      any age (data analysts work across all profiles)
 */
function maybeGenerateAssignment(
  state: GameState,
  rng: RNG,
): InboxMessage | null {
  // Only employed scouts receive assignments
  if (!state.scout.currentClubId) return null;
  // Youth scouts discover talent organically — they don't receive
  // club-driven scouting assignments for signed players.
  if (state.scout.primarySpecialization === "youth") return null;
  // ~30% chance per week of receiving a new assignment
  if (!rng.chance(0.3)) return null;

  const club = state.clubs[state.scout.currentClubId];
  if (!club) return null;

  // Pick a random player from the world to scout (not already reported)
  const allPlayerIds = Object.keys(state.players);
  const alreadyReported = new Set(
    Object.values(state.reports).map((r) => r.playerId),
  );
  let unreported = allPlayerIds.filter((id) => !alreadyReported.has(id));
  if (unreported.length === 0) return null;

  // Filter candidates by scout specialization (youth scouts early-return above)
  const spec = state.scout.primarySpecialization;
  if (spec === "firstTeam") {
    unreported = unreported.filter((id) => {
      const p = state.players[id];
      return p && p.age >= 20;
    });
  }
  if (unreported.length === 0) return null;

  const targetId = rng.pick(unreported);
  const targetPlayer = state.players[targetId];
  if (!targetPlayer) return null;

  return {
    id: makeMessageId("assignment", rng),
    week: state.currentWeek,
    season: state.currentSeason,
    type: "assignment",
    title: `Scout ${targetPlayer.firstName} ${targetPlayer.lastName}`,
    body: `The club has asked you to compile a report on ${targetPlayer.firstName} ${targetPlayer.lastName} (${targetPlayer.position}, ${targetPlayer.age}). Please submit your findings as soon as possible.`,
    read: false,
    actionRequired: true,
    relatedId: targetId,
  };
}

/**
 * Generate news messages based on this week's events (transfers, injuries).
 */
function generateNewsMessages(
  state: GameState,
  transfers: Transfer[],
  injuries: InjuryResult[],
  rng: RNG,
): InboxMessage[] {
  const messages: InboxMessage[] = [];

  // Transfer news (only for notable players — high CA)
  const trackedTransferPlayerIds = new Set([
    ...Object.values(state.reports).map((report) => report.playerId),
    ...Object.values(state.observations).map((observation) => observation.playerId),
    ...(state.watchlist ?? []),
  ]);

  for (const transfer of transfers) {
    const player = state.players[transfer.playerId];
    if (!player) continue;
    const newsRng = transfer.backingReferralId ? rng.fork("backed-transfer-news/" + transfer.backingReferralId) : rng;
    const tracked = trackedTransferPlayerIds.has(player.id);
    if (!tracked && (player.currentAbility < 130 || !newsRng.chance(0.5))) continue;

    const fromClub = state.clubs[transfer.fromClubId];
    const toClub = state.clubs[transfer.toClubId];
    const fromCountry = fromClub ? state.leagues[fromClub.leagueId]?.country : undefined;
    const toCountry = toClub ? state.leagues[toClub.leagueId]?.country : undefined;
    const fee = transfer.fee >= 1_000_000
      ? `£${(transfer.fee / 1_000_000).toFixed(1)}M`
      : `£${Math.round(transfer.fee / 1_000)}K`;
    const route = fromCountry && toCountry && fromCountry !== toCountry
      ? ` The move takes him from ${fromCountry} to ${toCountry}.`
      : "";

    messages.push({
      id: makeMessageId("news", newsRng),
      week: state.currentWeek,
      season: state.currentSeason,
      type: "news",
      title: `Transfer: ${player.firstName} ${player.lastName} moves clubs`,
      body: `${player.firstName} ${player.lastName} has completed a transfer from ${fromClub?.name ?? "Unknown"} to ${toClub?.name ?? "Unknown"} for ${fee}.${route}`,
      read: false,
      actionRequired: false,
      relatedId: player.id,
    });
  }

  // Injury news for players the scout has observed
  const observedPlayerIds = new Set(
    Object.values(state.observations).map((o) => o.playerId),
  );

  for (const injury of injuries) {
    if (!observedPlayerIds.has(injury.playerId)) continue;

    const player = state.players[injury.playerId];
    if (!player) continue;

    const injType = injury.injury.type;
    const injSeverity = injury.injury.severity;
    const typeLabel = injType.charAt(0).toUpperCase() + injType.slice(1);

    messages.push({
      id: makeMessageId("injury", rng),
      week: state.currentWeek,
      season: state.currentSeason,
      type: "news",
      title: `Injury: ${player.firstName} ${player.lastName} — ${typeLabel} (${injSeverity})`,
      body: `${player.firstName} ${player.lastName} has suffered a ${injSeverity} ${injType} injury and will be sidelined for approximately ${injury.weeksOut} weeks. Any current reports on this player may need revising.`,
      read: false,
      actionRequired: false,
      relatedId: player.id,
    });
  }

  return messages;
}

/**
 * Check if any pending job offers are expiring this week and generate
 * urgent reminder messages.
 */
function generateExpiringOfferMessages(
  state: GameState,
  rng: RNG,
): InboxMessage[] {
  const messages: InboxMessage[] = [];

  for (const offer of state.jobOffers) {
    if (offer.expiresWeek !== state.currentWeek) continue;

    const club = state.clubs[offer.clubId];
    messages.push({
      id: makeMessageId("offer_expiry", rng),
      week: state.currentWeek,
      season: state.currentSeason,
      type: "jobOffer",
      title: `Job offer expires today: ${club?.name ?? "Unknown Club"}`,
      body: `Your job offer from ${club?.name ?? "Unknown Club"} (${offer.role}) expires at the end of this week. Accept or decline before you advance to the next week.`,
      read: false,
      actionRequired: true,
      relatedId: offer.id,
    });
  }

  return messages;
}

/**
 * Generate a youth-scout-specific tip from a contact about an unsigned youth.
 *
 * These replace the generic senior-player assignments for youth specialists,
 * giving flavourful leads about tournaments, hidden gems, or promising kids
 * that a contact has spotted. ~25% chance per week.
 */
export function maybeGenerateYouthTip(
  state: GameState,
  rng: RNG,
): InboxMessage | null {
  if (state.scout.primarySpecialization !== "youth") return null;
  const perkModifiers = resolveScoutPerkModifiers(state.scout);
  if (!perkModifiers.hasYouthNetworkTips) return null;
  if (!rng.chance(0.25)) return null;

  // Need unsigned youth to tip about
  const activeYouth = Object.values(state.unsignedYouth ?? {}).filter(
    (y) => !y.placed && !y.retired,
  );
  if (activeYouth.length === 0) return null;

  // Prefer youth the scout hasn't discovered yet
  const undiscovered = activeYouth.filter(
    (y) => !y.discoveredBy.includes(state.scout.id),
  );
  const basePool = undiscovered.length > 0 ? undiscovered : activeYouth;
  const homeCountry = getScoutHomeCountry(state.scout);

  // Pick a contact source (or use a generic one)
  const contactEntries = Object.values(state.contacts ?? {});
  const youthContacts = contactEntries
    .filter(
      (c) =>
      c.type === "academyCoach" ||
      c.type === "schoolCoach" ||
      c.type === "grassrootsOrganizer" ||
      c.type === "youthAgent" ||
      c.type === "academyDirector" ||
      c.type === "localScout",
    )
    .map((contact) => ({
      contact,
      country: getContactCoverageCountry({ country: contact.country }, homeCountry) ?? homeCountry,
    }));

  const contactsWithLeads = youthContacts.filter(({ contact, country }) => {
    const knownYouthCount = contact.knownPlayerIds.filter((id) => {
      const youth = state.unsignedYouth[id];
      return !!youth && !youth.placed && !youth.retired;
    }).length;

    return knownYouthCount > 0 || basePool.some((youth) => youth.country === country);
  });

  const selectedContact = contactsWithLeads.length > 0
    ? rng.pick(contactsWithLeads)
    : null;
  const contact = selectedContact?.contact ?? null;
  const contactCountry = selectedContact?.country ?? homeCountry;
  const sourceName = contact ? contact.name : "A local contact";
  const sourceRole = contact
    ? contact.type.replace(/([A-Z])/g, " $1").toLowerCase().trim()
    : "scout";
  const knownYouthPool = contact
    ? contact.knownPlayerIds
      .map((id) => state.unsignedYouth[id])
      .filter((y): y is UnsignedYouth => !!y && !y.placed && !y.retired)
    : [];
  const localizedKnownYouthPool = knownYouthPool.filter(
    (candidate) => candidate.country === contactCountry,
  );
  const countryPool = basePool.filter((youth) => youth.country === contactCountry);
  const localPool = basePool.filter((youth) => youth.country === homeCountry);
  const pool = localizedKnownYouthPool.length > 0
    ? localizedKnownYouthPool
    : countryPool.length > 0
      ? countryPool
      : knownYouthPool.length > 0
    ? knownYouthPool
      : localPool.length > 0
        ? localPool
        : basePool;

  const youth = rng.pick(pool);
  const player = youth.player;
  const isForeignLead = youth.country !== homeCountry;
  const countryLabel = getCountryDisplayName(youth.country);
  const travelHint = isForeignLead
    ? `Open International and plan a trip to ${countryLabel} if you want to see ${player.firstName} in person.`
    : "Consider scheduling a school match or grassroots tournament to spot this player.";

  // Tip templates — varied flavour
  const tips = [
    {
      title: `Tip: Promising youngster in ${countryLabel}`,
      body: `${sourceName} (${sourceRole}) mentioned a ${player.age}-year-old ${player.position} named ${player.firstName} ${player.lastName} who's been turning heads at local matches. "${player.firstName} has something special — you should take a look." ${travelHint}`,
    },
    {
      title: `Tip: Academy buzz about ${player.firstName} ${player.lastName}`,
      body: `${sourceName} (${sourceRole}) says there's growing buzz around ${player.firstName} ${player.lastName}, a ${player.age}-year-old ${player.position} based in ${countryLabel}. "Clubs are starting to notice — if you want first look, go soon." ${travelHint}`,
    },
    {
      title: `Tip: Hidden gem spotted in ${countryLabel}`,
      body: `${sourceName} (${sourceRole}) passed along a lead: "${player.firstName} ${player.lastName} is the real deal — raw but incredibly talented for ${player.age}." The youngster plays ${player.position} and has been under the radar so far. ${travelHint}`,
    },
    {
      title: `Tip: Tournament standout — ${player.firstName} ${player.lastName}`,
      body: `${sourceName} (${sourceRole}) flagged a standout from a recent youth event in ${countryLabel}: ${player.firstName} ${player.lastName} (${player.position}, ${player.age}). "Dominated the tournament — every touch was quality." ${travelHint}`,
    },
    {
      title: `Tip: School talent worth watching`,
      body: `${sourceName} (${sourceRole}) reached out about ${player.firstName} ${player.lastName}, a ${player.age}-year-old ${player.position} based in ${countryLabel}. "This kid is outgrowing school football fast — won't stay hidden much longer." ${travelHint}`,
    },
  ];

  const tip = rng.pick(tips);

  return {
    id: makeMessageId("youth_tip", rng),
    week: state.currentWeek,
    season: state.currentSeason,
    type: "event",
    title: tip.title,
    body: tip.body,
    read: false,
    actionRequired: false,
    relatedId: youth.player.id,
    relatedEntityType: "player",
  };
}

/**
 * Collect all new inbox messages generated this week.
 */
function generateInboxMessages(
  state: GameState,
  transfers: Transfer[],
  injuries: InjuryResult[],
  rng: RNG,
): InboxMessage[] {
  const messages: InboxMessage[] = [];

  const assignment = maybeGenerateAssignment(state, rng);
  if (assignment) messages.push(assignment);

  // Youth scouts receive tips about unsigned youth instead of only
  // generic club assignments
  const youthTip = maybeGenerateYouthTip(state, rng);
  if (youthTip) messages.push(youthTip);

  messages.push(...generateNewsMessages(state, transfers, injuries, rng));
  messages.push(...generateExpiringOfferMessages(state, rng));

  return messages;
}

// =============================================================================
// SCOUT FATIGUE
// =============================================================================

/**
 * Compute the week's net fatigue change for the scout.
 * Fatigue is advanced by scheduled activities and recovered by rest and
 * the scout's endurance attribute.
 *
 * Assumption: the caller passes the total fatigue cost of all activities
 * the scout performed this week. The game loop doesn't execute the schedule
 * itself — that's handled by the UI layer before calling processWeeklyTick.
 * This function applies the end-of-week natural recovery.
 */
function computeFatigueRecovery(scout: { attributes: { endurance: number } }): number {
  const enduranceBonus = Math.floor(scout.attributes.endurance / 4);
  return BASE_WEEKLY_FATIGUE_RECOVERY + enduranceBonus;
}

// =============================================================================
// END-OF-SEASON TRIGGERS
// =============================================================================

/**
 * Determine if this week is the final week of the season.
 * End-of-season triggers performance reviews, contract renewals, etc.
 */
function isEndOfSeason(
  currentWeek: number,
  fixtures: Record<string, Fixture>,
  season: number,
): boolean {
  return currentWeek >= getSeasonLength(fixtures, season);
}

/**
 * Generate an end-of-season notification message.
 */
function generateEndOfSeasonMessage(
  state: GameState,
  rng: RNG,
): InboxMessage {
  return {
    id: makeMessageId("season_end", rng),
    week: state.currentWeek,
    season: state.currentSeason,
    type: "event",
    title: `Season ${state.currentSeason} Complete`,
    body: `The ${state.currentSeason} season has concluded. Your performance review is now available. Review your achievements and prepare for the new season.`,
    read: false,
    actionRequired: true,
    relatedId: undefined,
  };
}

// =============================================================================
// REPUTATION CHANGE
// =============================================================================

const IDLE_WEEK_PENALTY = -1;

/**
 * Compute reputation change for the scout this week, returning both a
 * net numeric delta and an itemised list of reasons for transparency.
 *
 * Driven by: reports submitted (quality), table-pounds, successful finds,
 * idle-week penalties, board directives, etc.
 *
 * This is a lightweight heuristic — full reputation calculation happens
 * at the end of season performance review. Weekly changes are small.
 */
function computeReputationChangeDetailed(
  state: GameState, openingFatigue: number,
): { total: number; deltas: BoardSatisfactionDelta[]; backingOnly: boolean } {
  const deltas: BoardSatisfactionDelta[] = [];
  const week = state.currentWeek;
  const season = state.currentSeason;

  // ── Reports submitted last week ─────────────────────────────────────────
  const recentReports = selectLatestReportsByCaseOpenedInRange(
    Object.values(state.reports).filter((report) => report.scoutId === state.scout.id),
    {
      submittedWeek: state.currentWeek - 1,
      submittedSeason: state.currentSeason,
    },
    {
      submittedWeek: state.currentWeek - 1,
      submittedSeason: state.currentSeason,
    },
  );

  if (recentReports.length > 0) {
    const avgQuality =
      recentReports.reduce((sum, r) => sum + r.qualityScore, 0) /
      recentReports.length;

    if (avgQuality >= 75) {
      deltas.push({
        reason: `${recentReports.length} quality report${recentReports.length !== 1 ? "s" : ""} submitted`,
        delta: 1,
        week,
        season,
      });
    } else if (avgQuality < 50) {
      deltas.push({
        reason: "Low quality reports",
        delta: -1,
        week,
        season,
      });
    }
  }

  const work = weeklyScoutingWork(state, openingFatigue);
  if (work === "idle") {
    deltas.push({
      reason: "Idle week (no scouting activity)",
      delta: IDLE_WEEK_PENALTY,
      week,
      season,
    });
  }

  // ── Missed directive deadline ────────────────────────────────────────────
  if (state.scout.careerTier >= 5) {
    const overdueDirectives = state.scout.boardDirectives.filter(
      (d) => !d.completed && d.deadline <= season && state.currentWeek >= 36,
    );
    if (overdueDirectives.length > 0) {
      deltas.push({
        reason: `Missed directive deadline (${overdueDirectives.length})`,
        delta: -2,
        week,
        season,
      });
    }
  }

  const total = deltas.reduce((sum, d) => sum + d.delta, 0);
  return { total, deltas, backingOnly: work === "backing" };
}

// =============================================================================
// NPC SCOUT PROCESSING (TIER 4+)
// =============================================================================

/**
 * Process all NPC scouts for the current week.
 *
 * For each NPC scout with an assigned territory: call processNPCScoutingWeek()
 * to generate reports and accrue fatigue. For scouts without a territory
 * assignment: apply rest recovery via restNPCScout().
 *
 * Only executes if the player scout is career tier 4 or above.
 */
function processNPCScouts(
  state: GameState,
  rng: RNG,
): NPCScoutWeekResult[] {
  // NPC scouting is a tier 4+ feature
  if (state.scout.careerTier < 4) return [];

  const results: NPCScoutWeekResult[] = [];
  const delegatedScoutIds = new Set(
    Object.values(state.npcDelegations ?? {})
      .filter((delegation) => !delegation.completed)
      .map((delegation) => delegation.npcScoutId),
  );

  for (const npcScout of Object.values(state.npcScouts)) {
    if (delegatedScoutIds.has(npcScout.id)) {
      results.push({
        npcScoutId: npcScout.id,
        updatedNPCScout: npcScout,
        reportsGenerated: [],
      });
      continue;
    }

    if (npcScout.territoryId) {
      // Scout is assigned to a territory — generate reports for this week
      const territory = state.territories[npcScout.territoryId];
      if (!territory) {
        // Territory reference is dangling — treat as unassigned (rest)
        results.push({
          npcScoutId: npcScout.id,
          updatedNPCScout: restNPCScout(npcScout),
          reportsGenerated: [],
        });
        continue;
      }

      const { npcScout: updatedNPCScout, reports } = processNPCScoutingWeek(
        rng,
        npcScout,
        territory,
        state.players,
        state.currentWeek,
        state.currentSeason,
        state.clubs,
      );

      results.push({
        npcScoutId: npcScout.id,
        updatedNPCScout,
        reportsGenerated: reports,
      });
    } else {
      // Unassigned — apply rest recovery so scouts don't decay while idle
      results.push({
        npcScoutId: npcScout.id,
        updatedNPCScout: restNPCScout(npcScout),
        reportsGenerated: [],
      });
    }
  }

  return results;
}

// =============================================================================
// MANAGER EVENT MESSAGES (TIER 4+)
// =============================================================================

/**
 * Generate manager-related inbox messages for this week.
 *
 * Fires on two conditions (tier 4+ only):
 *  1. Every 4 weeks: a meeting reminder if the scout has a manager relationship.
 *  2. At any time: a low-trust warning if trust < 30.
 *
 * Both messages are informational; actual meeting processing happens when the
 * player schedules and executes a managerMeeting activity.
 */
function generateManagerMessages(
  state: GameState,
  rng: RNG,
): InboxMessage[] {
  if (state.scout.careerTier < 4) return [];

  const relationship = state.scout.managerRelationship;
  if (!relationship) return [];

  const messages: InboxMessage[] = [];

  const now = { week: state.currentWeek, season: state.currentSeason };
  const nextMeetingAt = relationship.nextMeetingAt;
  const meetingAvailable = !nextMeetingAt || isGameDateAtOrAfter(now, nextMeetingAt);
  const newlyAvailable = nextMeetingAt
    ? nextMeetingAt.week === state.currentWeek && nextMeetingAt.season === state.currentSeason
    : state.currentWeek % 4 === 0;

  // Remind once when the persisted cooldown expires; legacy saves retain the
  // old monthly cadence until their first authoritative meeting.
  if (meetingAvailable && newlyAvailable) {
    messages.push({
      id: makeMessageId("mgr_reminder", rng),
      week: state.currentWeek,
      season: state.currentSeason,
      type: "event",
      title: `Schedule a meeting with ${relationship.managerName}`,
      body: `It has been a month since your last check-in. ${relationship.managerName} expects a progress update. Schedule a manager meeting this week to maintain your working relationship.`,
      read: false,
      actionRequired: false,
      relatedId: undefined,
    });
  }

  // Low trust warning (trust threshold: < 30)
  const LOW_TRUST_THRESHOLD = 30;
  if (relationship.trust < LOW_TRUST_THRESHOLD) {
    messages.push({
      id: makeMessageId("mgr_warning", rng),
      week: state.currentWeek,
      season: state.currentSeason,
      type: "event",
      title: `Warning: Low trust with ${relationship.managerName}`,
      body: `Your trust level with ${relationship.managerName} has fallen to ${relationship.trust}. If it drops further your position may be at risk. Attend a meeting and deliver quality reports to rebuild the relationship.`,
      read: false,
      actionRequired: true,
      relatedId: undefined,
    });
  }

  return messages;
}

// =============================================================================
// BOARD DIRECTIVE EVALUATION (TIER 5, SEASON END)
// =============================================================================

/**
 * Evaluate active board directives at the fixture-derived end of the season.
 * Only runs for tier 5 scouts. Returns undefined when conditions are not met.
 */
function evaluateBoardDirectivesForTick(
  state: GameState,
  endOfSeasonTriggered: boolean,
): BoardDirectiveEvaluationResult | undefined {
  if (!endOfSeasonTriggered) return undefined;
  if (state.scout.careerTier < 5) return undefined;

  const directives = state.scout.boardDirectives;
  if (directives.length === 0) return undefined;

  return evaluateBoardDirectives(
    state.scout,
    directives,
    state.currentSeason,
  );
}

// =============================================================================
// MAIN TICK PROCESSOR
// =============================================================================

/**
 * Process one week's worth of game simulation.
 *
 * This function is the heart of the game loop. It:
 *  1. Simulates all fixtures for the current week
 *  2. Updates league standings
 *  3. Processes player development (attribute progression/decline)
 *  4. Simulates AI club transfer activity
 *  5. Rolls injuries for all players
 *  6. Generates inbox messages (assignments, news, offer reminders)
 *  7. Advances scout fatigue and computes weekly reputation change
 *  8. Checks for end-of-season triggers
 *
 * IMPORTANT: This function does NOT mutate state. Call advanceWeek() to
 * apply the TickResult to produce a new GameState.
 *
 * @param state  The current game state (not mutated).
 * @param rng    The seeded PRNG (IS mutated — advances its internal state).
 * @returns      A TickResult describing all events that occurred this week.
 */
export function processWeeklyTick(state: GameState, rng: RNG, openingFatigue = state.scout.fatigue): TickResult {
  // A one-week ban excludes the player from the week they have yet to serve.
  const currentDisciplinary = state.disciplinaryRecords ?? {};

  // 1. Simulate fixtures with this week’s eligibility.
  const allCardEvents: CardEvent[] = [];
  const detailedFixturesPlayed = simulateWeekFixtures(state, allCardEvents, currentDisciplinary);
  const abstractWeek = simulateAbstractCompetitionWeek({
    resolvedFixtureIds: new Set(detailedFixturesPlayed.map(f => f.id)),
    worldSeed: state.seed,
    disciplinaryRecords: currentDisciplinary,
    season: state.currentSeason,
    week: state.currentWeek,
    seasonLength: getSeasonLength(state.fixtures, state.currentSeason),
    leagues: state.leagues,
    clubs: state.clubs,
    players: state.players,
    fixtures: state.fixtures,
    matchRatings: state.matchRatings,
  });
  const fixturesPlayed: SimulatedFixture[] = [
    ...detailedFixturesPlayed,
    ...abstractWeek.fixturesPlayed,
  ];

  // 2. Check if standings changed (they did if any fixtures were played)
  const standingsUpdated = fixturesPlayed.length > 0;

  allCardEvents.push(...abstractWeek.cardEvents);

  // 2c. Process card accumulation and suspensions
  const { updatedRecords: postCardRecords, suspensions } = processCardAccumulation(
    allCardEvents, decrementSuspensions(currentDisciplinary), state.currentSeason,
  );

  // 3. Player development (normal growth + rare breakthroughs)
  const playerInputs = createWeeklyPlayerSimulationInputs(state.players, fixturesPlayed);
  const developmentEnvironmentIndex = createDevelopmentEnvironmentIndex(state);
  const {
    development: playerDevelopment,
    unsignedYouthDevelopment,
    breakthroughs,
    breakthroughMessages,
  } = processPlayerDevelopment(state, rng, developmentEnvironmentIndex, playerInputs.players);

  // 4. AI transfers only occur inside an active registration window.
  const transferWindowOpen = state.transferWindow
    ? isTransferWindowOpen([state.transferWindow], state.currentWeek)
    : false;
  const transfers = transferWindowOpen ? processAITransfers(state, rng, playerInputs.players) : [];

  const loanPhase = runWeeklyLoanPhase(
    state,
    rng,
    fixturesPlayed,
    transferWindowOpen,
    playerInputs.players,
  );

  // 5. Injuries
  const injuryRng = createRNG(`${state.runManifest?.rootSeed ?? state.seed}:injuries:s${state.currentSeason}:w${state.currentWeek}`);
  const injuries = processInjuries(state, injuryRng, fixturesPlayed, playerInputs);

  const injurySetbacks = buildWeeklyInjurySetbacks(
    state,
    injuryRng,
    injuries,
    SERIOUS_INJURY_THRESHOLD,
    developmentEnvironmentIndex,
    computeInjurySetback,
  );

  // 6. Inbox messages (after computing transfers and injuries so we can ref them)
  const endOfSeasonTriggered = isEndOfSeason(
    state.currentWeek,
    state.fixtures,
    state.currentSeason,
  );
  const newMessages = generateInboxMessages(state, transfers, injuries, rng);

  // Append breakthrough notifications
  newMessages.push(...breakthroughMessages);

  // Append loan system messages
  newMessages.push(...loanPhase.loanMessages);

  const updatedLoanRecommendations = loanPhase.updatedLoanRecommendations;
  const loanOutcomeReputation = loanPhase.loanOutcomeReputation;
  const loanOutcomeXp = loanPhase.loanOutcomeXp;

  if (endOfSeasonTriggered) {
    newMessages.push(generateEndOfSeasonMessage(state, rng));
  }

  // 7. Reputation change (with itemised deltas for transparency UI — A4)
  const { total: baseReputationChange, deltas: satisfactionDeltas, backingOnly } =
    computeReputationChangeDetailed(state, openingFatigue);
  if (loanPhase.loanDealResult.reputationDelta !== 0) {
    satisfactionDeltas.push({
      reason: "Loan recommendation accepted",
      delta: loanPhase.loanDealResult.reputationDelta,
      week: state.currentWeek,
      season: state.currentSeason,
    });
  }
  if (loanOutcomeReputation !== 0) {
    satisfactionDeltas.push({
      reason: "Loan outcome accountability",
      delta: loanOutcomeReputation,
      week: state.currentWeek,
      season: state.currentSeason,
    });
  }
  const reputationChange =
    baseReputationChange + loanPhase.loanDealResult.reputationDelta + loanOutcomeReputation;

  // 8. NPC scout processing (tier 4+): assigned scouts generate reports,
  //    unassigned scouts recover fatigue via rest.
  const npcScoutResults = processNPCScouts(state, rng);

  // 9. Manager event messages (tier 4+): periodic meeting reminders and
  //    low-trust warnings. Appended after primary messages are generated.
  const managerMessages = generateManagerMessages(state, rng);
  newMessages.push(...managerMessages);

  // 10. Board directive evaluation (tier 5, season-end only).
  const boardDirectiveResult = evaluateBoardDirectivesForTick(state, endOfSeasonTriggered);

  // 10a. Board satisfaction summary inbox message (A4, only when net change is non-zero).
  const netSatisfactionDelta = satisfactionDeltas.reduce((sum, d) => sum + d.delta, 0);
  // The historical world stream reserved an inbox ID when ordinary work produced feedback.
  // Credit a week spent backing a prospect without moving the next free-agent or release draw.
  const ordinaryDelta = backingOnly ? netSatisfactionDelta + IDLE_WEEK_PENALTY : netSatisfactionDelta;
  const satisfactionId = ordinaryDelta !== 0 ? makeMessageId("satisfaction", rng)
    : `msg_satisfaction_s${state.currentSeason}_w${state.currentWeek}`;
  if (netSatisfactionDelta !== 0) {
    const breakdown = satisfactionDeltas.map(item => item.reason).join(" · ");
    newMessages.push({
      id: satisfactionId,
      week: state.currentWeek,
      season: state.currentSeason,
      type: "feedback",
      title: "Weekly scouting work",
      body: breakdown + ". Your reputation history records the applied change.",
      read: false,
      actionRequired: false,
      relatedId: undefined,
    });
  }

  // 10b. Board AI weekly processing (F10, tier 5): evaluate satisfaction and reactions.
  const boardAIResult = processBoardWeekly(state, rng);
  if (boardAIResult) {
    newMessages.push(...boardAIResult.messages);
  }

  // 11. Unsigned-youth decisions are annual, not repeated every week.
  let youthAgingResult: ReturnType<typeof processYouthAging> | undefined;
  if (endOfSeasonTriggered) {
    const youthAffordability = buildClubAffordabilityContext(
      state.clubs,
      state.players,
      { currentWeek: state.currentWeek, currentSeason: state.currentSeason },
    );
    const youthWeeklyWage = (youth: UnsignedYouth, club: Club) =>
      Math.max(100, calculatePlayerWeeklyWage(youth.player.currentAbility, club.reputation));
    youthAgingResult = processYouthAging(
      rng,
      state.unsignedYouth,
      state.clubs,
      state.currentSeason,
      {
        canClubSign: (youth, club) => {
          const context = youthAffordability[club.id];
          return context
            ? assessClubAffordabilityFromContext(context, {
                weeklyWageCommitment: youthWeeklyWage(youth, club),
              }).affordable
            : false;
        },
        reserveClubSigning: (youth, club) => {
          const context = youthAffordability[club.id];
          if (context) context.currentWeeklyCommitment += youthWeeklyWage(youth, club);
        },
      },
    );
  }

  // 12. Player retirement (season-end only)
  const playerRetirements = endOfSeasonTriggered
    ? playerInputs.players.reduce<NonNullable<TickResult["playerRetirements"]>>(
        (result, player) => {
          const ownerClubId = player.contractClubId ?? player.loanParentClubId ?? player.clubId;
          if (!ownerClubId || player.age < 31) return result;
          const assessment = assessRetirementIntent(player, state);
          result.outlooks[player.id] = {
            status: assessment.status,
            reasons: assessment.reasons,
            updatedSeason: state.currentSeason,
          };
          if (
            player.age >= 40
            || (player.age >= 32 && rng.chance(assessment.probability))
          ) {
            const club = state.clubs[ownerClubId];
            // Age-40 retirements always proceed. Younger retirements defer when
            // they would leave a club without a competitive XI or last keeper.
            if (
              club
              && player.age < 40
              && wouldBreachCompetitiveRosterFloor(club, state.players, player.id)
            ) {
              return result;
            }
            result.retiredPlayerIds.push(player.id);
          }
          return result;
        },
        { retiredPlayerIds: [], outlooks: {} },
      )
    : undefined;
  if (playerRetirements) {
    const trackedPlayerIds = new Set([
      ...Object.values(state.reports).map((report) => report.playerId),
      ...state.alumniRecords.map((record) => record.playerId),
    ]);
    for (const playerId of playerRetirements.retiredPlayerIds) {
      const player = state.players[playerId];
      if (!player || (!trackedPlayerIds.has(playerId) && player.currentAbility < 110)) continue;
      const club = state.clubs[player.contractClubId ?? player.clubId];
      const retirementReason = playerRetirements.outlooks[playerId]?.reasons[0];
      newMessages.push({
        id: makeMessageId("retirement", rng),
        week: state.currentWeek,
        season: state.currentSeason,
        type: "news",
        title: `Retirement: ${player.firstName} ${player.lastName}`,
        body: `${player.firstName} ${player.lastName} has retired from professional football${club ? ` after finishing his career with ${club.name}` : ""}.${retirementReason ? ` ${retirementReason}` : ""} His full career remains available in your alumni history.`,
        read: false,
        actionRequired: false,
        relatedId: player.id,
        relatedEntityType: "player",
      });
    }
  }

  // Alumni and season summaries consume the same actual fixture/rating ledger.
  const canonicalSeasonFixtures = state.alumniRecords.length === 0 ? state.fixtures : {
    ...state.fixtures,
    ...Object.fromEntries(fixturesPlayed.map((fixture) => [fixture.id, fixture])),
  };
  const canonicalSeasonRatings = state.alumniRecords.length === 0 ? state.matchRatings : {
    ...state.matchRatings,
    ...Object.fromEntries(
      fixturesPlayed
        .filter((fixture) => fixture.playerRatings)
        .map((fixture) => [fixture.id, fixture.playerRatings!]),
    ),
  };
  // 13. Alumni milestone tracking
  const alumniResult = processAlumniWeek(
    rng,
    state.alumniRecords,
    state.players,
    state.clubs,
    state.currentWeek,
    state.currentSeason,
    [...(state.retiredPlayerIds ?? []), ...(playerRetirements?.retiredPlayerIds ?? [])],
    { fixtures: canonicalSeasonFixtures, matchRatings: canonicalSeasonRatings },
  );

  // Merge alumni messages into inbox messages
  newMessages.push(...alumniResult.newMessages);

  // 13b. F12: Generate season summaries for all active alumni at end of season
  let alumniWithSeasonStats = alumniResult.updatedAlumni;
  if (endOfSeasonTriggered) {
    alumniWithSeasonStats = alumniWithSeasonStats.map((record) => {
      const player = state.players[record.playerId];
      if (!player) return record;
      return generateAlumniSeasonSummary(
        record,
        player,
        state.currentSeason,
        canonicalSeasonFixtures,
        canonicalSeasonRatings,
      );
    });
  }

  // 14. Season event effects: apply mechanical effects from active events
  const activeEvents = getActiveSeasonEvents(
    state.seasonEvents,
    state.currentWeek,
  );
  const seasonEventResult = applySeasonEventEffects(state, activeEvents, rng);
  newMessages.push(...seasonEventResult.messages);

  // 15. Regional knowledge growth (F13)
  let regionalKnowledgeResult: TickResult["regionalKnowledgeResult"];
  if (state.regionalKnowledge && Object.keys(state.regionalKnowledge).length > 0) {
    // Equipment bonus: familiarityGainBonus increases weekly regional knowledge gain
    const rkEquipBonuses = state.finances?.equipment
      ? getActiveEquipmentBonuses(state.finances.equipment.loadout)
      : undefined;
    const familiarityBonus = rkEquipBonuses?.familiarityGainBonus ?? 0;
    const rkResult = processRegionalKnowledgeGrowth(state, rng, familiarityBonus);
    regionalKnowledgeResult = rkResult;

    // Generate inbox messages for discoveries and insights
    for (const disc of rkResult.newDiscoveries) {
      newMessages.push({
        id: generateId("msg", rng),
        week: state.currentWeek,
        season: state.currentSeason,
        type: "news",
        title: `Hidden League Discovered: ${disc.leagueName}`,
        body: `Your growing knowledge of the region has revealed the ${disc.leagueName}. This lower-tier league may contain undiscovered talent that mainstream scouts overlook.`,
        read: false,
        actionRequired: false,
      });
    }
    for (const ins of rkResult.newInsights) {
      newMessages.push({
        id: generateId("msg", rng),
        week: state.currentWeek,
        season: state.currentSeason,
        type: "news",
        title: `Cultural Insight: ${ins.insight.type.replace(/([A-Z])/g, " $1").trim()}`,
        body: `${ins.insight.description} This context now contributes to the country-level access and evidence confidence recorded in your regional dossier.`,
        read: false,
        actionRequired: false,
      });
    }
  }

  // 16. Generate suspension notifications for observed players
  const observedPlayerIds = new Set(
    Object.values(state.observations).map((o) => o.playerId),
  );
  for (const susp of suspensions) {
    if (!observedPlayerIds.has(susp.playerId)) continue;
    const player = state.players[susp.playerId];
    if (!player) continue;
    newMessages.push({
      id: makeMessageId("suspension", rng),
      week: state.currentWeek,
      season: state.currentSeason,
      type: "news",
      title: `Suspension: ${player.firstName} ${player.lastName}`,
      body: `${player.firstName} ${player.lastName} has been suspended for ${susp.weeks} match${susp.weeks > 1 ? "es" : ""} due to ${susp.reason}.`,
      read: false,
      actionRequired: false,
      relatedId: player.id,
    });
  }

  // 17. Process active transfer negotiations (F4)
  const negotiationResult = processActiveNegotiations(state, rng);
  newMessages.push(...negotiationResult.messages);

  // 18. F3: Contact Network Depth — gossip, referrals, trust decay, betrayal, exclusives
  const contactNetworkPhase = runWeeklyContactNetworkPhase(state, rng);
  newMessages.push(...contactNetworkPhase.messages);
  const f3UpdatedContacts = contactNetworkPhase.updatedContacts;

  // 19. Form momentum updates for all players.
  const formMomentumUpdates = processFormMomentum(state, fixturesPlayed, playerInputs);

  // 20. Relegation/promotion processing (season-end only).
  let relegationResult: RelegationResult | undefined;
  if (endOfSeasonTriggered) {
    relegationResult = processRelegationPromotionIncludingFixtures(
      state,
      fixturesPlayed,
      rng,
    );
    newMessages.push(...relegationResult.messages);
  }

  // 21. Free agent pool processing.
  const freeAgentNegotiationResult = processFreeAgentNegotiationDeadlines(
    state.freeAgentNegotiations ?? [],
    state.freeAgentPool,
    state.players,
    state.currentWeek,
    state.currentSeason,
  );
  newMessages.push(...freeAgentNegotiationResult.messages);
  let updatedFreeAgentPool: FreeAgentPool | undefined;
  let freeAgentNPCSignings: TickResult["freeAgentNPCSignings"];
  let freeAgentRemovedPlayerIds: string[] | undefined;
  let midSeasonReleases: FreeAgent[] | undefined;
  let emergencySpawnedPlayers: Player[] | undefined;
  let contractExpiryResult: {
    renewals: Array<{
      playerId: string;
      clubId: string;
      contractLength: number;
      wage: number;
    }>;
    releasedPlayers: FreeAgent[];
  } | undefined;

  if (state.freeAgentPool) {
    // Season-end contract arbitration runs before emergency restock so pending
    // releases/retirements are visible in competitive depth counts and claimable
    // as same-tick free-agent bodies (release still applies first in lifecycle).
    if (endOfSeasonTriggered) {
      const retiringPlayerIds = new Set(playerRetirements?.retiredPlayerIds ?? []);
      const expiryResult = processContractExpiries(state, rng);
      const renewals = expiryResult.renewals.filter(
        (renewal) => !retiringPlayerIds.has(renewal.playerId),
      );
      const releasedPlayers = expiryResult.releasedPlayers.filter(
        (released) => !retiringPlayerIds.has(released.playerId),
      );
      // Expiry still consumes its established RNG draws, but only committed
      // releases may produce a player-facing announcement during application.
      contractExpiryResult = { renewals, releasedPlayers };
    }

    const pendingOutflowPlayerIds = new Set<string>([
      ...(playerRetirements?.retiredPlayerIds ?? []),
      ...(contractExpiryResult?.releasedPlayers.map((released) => released.playerId) ?? []),
      // Same-tick movements that detach a player from their current clubId before
      // lifecycle apply. Emergency depth must see the post-move squad.
      ...transfers.map((transfer) => transfer.playerId),
      ...loanPhase.loanDealResult.deals.map((deal) => deal.playerId),
      ...loanPhase.loanReturnResult.deals.map((deal) => deal.playerId),
      ...loanPhase.loanRecallResult.deals.map((deal) => deal.playerId),
    ]);

    // Existing pool members resolve before new mid-season releases are introduced,
    // so a mid-season release cannot be NPC-signed before emergency restock sees it.
    const poolResult = tickFreeAgentPool(
      { ...state, freeAgentPool: freeAgentNegotiationResult.updatedPool },
      rng,
      {
        allowMidSeasonReleases: !endOfSeasonTriggered,
        activePlayers: playerInputs.players,
        pendingOutflowPlayerIds,
        additionalClaimAgents: contractExpiryResult?.releasedPlayers,
      },
    );
    updatedFreeAgentPool = poolResult.updatedPool;
    freeAgentNPCSignings = poolResult.npcSignedPlayerIds;
    freeAgentRemovedPlayerIds = poolResult.removedPlayerIds;
    midSeasonReleases = poolResult.midSeasonReleases;
    emergencySpawnedPlayers = poolResult.spawnedPlayers.length > 0
      ? poolResult.spawnedPlayers
      : undefined;

    // Discovery runs against the final pool for this tick.
    const discoveryResult = discoverFreeAgents(
      { ...state, freeAgentPool: updatedFreeAgentPool },
      rng,
    );
    updatedFreeAgentPool = discoveryResult.updatedPool;
    newMessages.push(...discoveryResult.messages);
  }

  return {
    fixturesPlayed,
    standingsUpdated,
    playerDevelopment,
    unsignedYouthDevelopment,
    breakthroughs,
    transfers,
    injuries,
    injurySetbacks,
    newMessages,
    reputationChange,
    endOfSeasonTriggered,
    npcScoutResults,
    boardDirectiveResult,
    formMomentumUpdates,
    satisfactionDeltas,
    youthAgingResult: youthAgingResult
      ? {
          autoSigned: youthAgingResult.autoSigned,
          retired: youthAgingResult.retired,
          updatedUnsignedYouth: youthAgingResult.updated,
        }
      : undefined,
    playerRetirements,
    newUnsignedYouth: regionalIntakeForNextWeek(state, getSeasonLength(state.fixtures, state.currentSeason)),
    newAcademyIntake: undefined,
    alumniMilestones: alumniResult.newMilestones,
    alumniRecords: alumniWithSeasonStats,
    alumniContactPromotions: alumniResult.contactPromotions.length > 0
      ? alumniResult.contactPromotions
      : undefined,
    gutFeelings: undefined, // generated during observation processing in store
    regionalKnowledgeResult,
    seasonEventState: seasonEventResult.state,
    cardEvents: allCardEvents.length > 0 ? allCardEvents : undefined,
    updatedDisciplinaryRecords: postCardRecords,
    suspensionNotifications: suspensions.length > 0 ? suspensions : undefined,
    updatedNegotiations: negotiationResult.negotiations.length > 0
      ? negotiationResult.negotiations
      : undefined,
    updatedFreeAgentNegotiations: freeAgentNegotiationResult.negotiations,
    updatedContacts: f3UpdatedContacts,
    accessAgreements: contactNetworkPhase.accessAgreements,
    boardReactions: boardAIResult?.reactions,
    updatedBoardProfile: boardAIResult?.updatedProfile,
    relegationResult,
    updatedFreeAgentPool,
    freeAgentNPCSignings,
    freeAgentRemovedPlayerIds,
    midSeasonReleases,
    emergencySpawnedPlayers,
    contractExpiryResult,
    // Loan system
    loanDeals: loanPhase.loanDealResult.deals.length > 0 ? loanPhase.loanDealResult.deals : undefined,
    loanReturns: loanPhase.loanReturnResult.deals.length > 0 ? loanPhase.loanReturnResult.deals : undefined,
    loanRecalls: loanPhase.loanRecallResult.deals.length > 0 ? loanPhase.loanRecallResult.deals : undefined,
    updatedActiveLoans: loanPhase.updatedActiveLoans,
    updatedLoanRecommendations,
    loanOutcomeXp,
    deferredLoanClosures: loanPhase.deferredLoanClosures,
  };
}

// =============================================================================
// STATE ADVANCEMENT
// =============================================================================

// A newly loaded or externally replaced player map gets one integrity pass.
// An ordinary tick can reuse the previous validation for untouched rosters.
const checkedRosters = new WeakMap<GameState["players"], GameState["clubs"]>();

function sameRoster(left: readonly string[] | undefined, right: readonly string[]): boolean {
  return left?.length === right.length && right.every((id, index) => left[index] === id);
}

function reconcileClubRosters(
  clubs: Record<string, Club>,
  players: Record<string, Player>,
  previous?: Pick<GameState, "clubs" | "players">,
): Record<string, Club> {
  let reconciled = clubs;
  const checked = previous && checkedRosters.get(previous.players) === previous.clubs ? previous.clubs : undefined;
  for (const [clubId, club] of Object.entries(clubs)) {
    const prior = checked?.[clubId];
    if (prior && prior.playerIds === club.playerIds && prior.academyPlayerIds === club.academyPlayerIds) continue;
    const academyIds = [...new Set(club.academyPlayerIds ?? [])].filter(
      (playerId) => players[playerId]?.clubId === clubId,
    );
    const graduatingIds = academyIds.filter(
      (playerId) => (players[playerId]?.age ?? 0) >= 18,
    );
    const graduatingSet = new Set(graduatingIds);
    const remainingAcademyIds = academyIds.filter(
      (playerId) => !graduatingSet.has(playerId),
    );
    const academySet = new Set(remainingAcademyIds);
    const seniorIds = [...new Set([...club.playerIds, ...graduatingIds])].filter(
      (playerId) => players[playerId]?.clubId === clubId && !academySet.has(playerId),
    );

    if (sameRoster(club.playerIds, seniorIds) && sameRoster(club.academyPlayerIds, remainingAcademyIds)) continue;
    if (reconciled === clubs) reconciled = { ...clubs };
    reconciled[clubId] = { ...club, playerIds: seniorIds, academyPlayerIds: remainingAcademyIds };
  }
  checkedRosters.set(players, reconciled);
  return reconciled;
}

/**
 * Apply a TickResult to the current GameState, producing a new GameState.
 *
 * This is a pure function: the input state is not mutated. All record updates
 * use object spread to produce new objects.
 *
 * The new state reflects:
 *  - Fixture results recorded
 *  - Player attributes updated
 *  - Transfer club memberships updated
 *  - Injury flags applied and decremented
 *  - New inbox messages appended
 *  - Scout reputation and fatigue updated
 *  - Week counter advanced (or season rolled over)
 *
 * @param state       The current game state (not mutated).
 * @param tickResult  The result from processWeeklyTick.
 * @returns           A new GameState with all changes applied.
 */
export function advanceWeek(
  state: GameState,
  tickResult: TickResult,
): GameState {
  // ---- Fixtures ----
  const updatedFixtures = applyFixtureResults(state.fixtures, tickResult.fixturesPlayed, state.currentSeason);

  const playerResults = applyWeeklyPlayerResults(state, tickResult, clamp, addToInjuryHistory);
  let updatedPlayers = playerResults.players;
  const updatedMatchRatings = playerResults.updatedMatchRatings;
  const newlyInjuredPlayerIds = playerResults.newlyInjuredPlayerIds;

  // ---- Transfers: update club rosters and player clubId ----
  let updatedClubs = { ...state.clubs };

  // Deduplicate transfers — a player can only move once per week
  // ---- NPC scouts: apply updated states and accumulate new reports ----
  const updatedNPCScouts = { ...state.npcScouts };
  const updatedNPCReports = { ...state.npcReports };

  for (const npcResult of tickResult.npcScoutResults) {
    updatedNPCScouts[npcResult.npcScoutId] = npcResult.updatedNPCScout;
    for (const report of npcResult.reportsGenerated) {
      updatedNPCReports[report.id] = report;
    }
  }

  // ---- Youth aging: auto-signed youth become regular players ----
  const youthSigningIdentityCollisions = new Set<string>();
  const stagedYouthSigningPlayerIds = new Set<string>();
  const stagedEmergencySpawnPlayerIds = new Set<string>();
  const causallyLinkedYouthExitPlayerIds = new Set<string>();
  const causallyReferencedPlayerIds = tickResult.youthAgingResult
    ? collectCausallyReferencedPlayerIds(state)
    : new Set<string>();
  for (const spawned of tickResult.emergencySpawnedPlayers ?? []) {
    if (updatedPlayers[spawned.id] || state.retiredPlayers?.[spawned.id]) continue;
    updatedPlayers[spawned.id] = {
      ...spawned,
      clubId: "",
      contractClubId: undefined,
      contractExpiry: 0,
    };
    stagedEmergencySpawnPlayerIds.add(spawned.id);
  }
  if (tickResult.youthAgingResult) {
    for (const { youthId, clubId } of tickResult.youthAgingResult.autoSigned) {
      const youth = state.unsignedYouth[youthId] ?? tickResult.youthAgingResult.updatedUnsignedYouth[youthId];
      if (youth) {
        // Never let a generated youth overwrite an established world identity.
        // Older deterministic RNG streams had only 32 bits of state, so a
        // long-running save could rarely reuse an active or retired player ID.
        if (state.players[youth.player.id] || state.retiredPlayers?.[youth.player.id]) {
          youthSigningIdentityCollisions.add(youth.player.id);
          continue;
        }
        // The lifecycle resolver owns the actual signing, contract, and roster.
        const player = {
          ...youth.player,
          clubId: "",
          contractClubId: undefined,
          contractExpiry: 0,
        };
        updatedPlayers[player.id] = player;
        stagedYouthSigningPlayerIds.add(player.id);
        void clubId;
      }
    }
    for (const youthId of tickResult.youthAgingResult.retired) {
      const youth = tickResult.youthAgingResult.updatedUnsignedYouth[youthId]
        ?? state.unsignedYouth[youthId];
      if (
        !youth
        || !causallyReferencedPlayerIds.has(youth.player.id)
        || updatedPlayers[youth.player.id]
        || state.retiredPlayers?.[youth.player.id]
      ) {
        continue;
      }
      // Untracked prospects may disappear from the simulation, but a player
      // the scout has written about must remain resolvable from that report.
      // Insert a detached identity so the lifecycle can archive it and record
      // the terminal football-exit event atomically below.
      updatedPlayers[youth.player.id] = {
        ...youth.player,
        clubId: "",
        contractClubId: undefined,
        contractExpiry: 0,
        wage: 0,
      };
      causallyLinkedYouthExitPlayerIds.add(youth.player.id);
    }
  }

  // ---- New unsigned youth: add to pool ----
  let youthPool = { ...state.unsignedYouth };
  if (tickResult.newUnsignedYouth) {
    for (const youth of tickResult.newUnsignedYouth) {
      if (!youthPool[youth.id] && !updatedPlayers[youth.player.id] && !state.retiredPlayers?.[youth.player.id]) {
        youthPool[youth.id] = youth;
      }
    }
  }

  // ---- New academy intake: add to clubs ----
  if (tickResult.newAcademyIntake) {
    for (const player of tickResult.newAcademyIntake) {
      updatedPlayers[player.id] = player;
      const club = updatedClubs[player.clubId];
      if (club) {
        updatedClubs[player.clubId] = {
          ...club,
          academyPlayerIds: [
            ...new Set([...(club.academyPlayerIds ?? []), player.id]),
          ],
        };
      }
    }
  }

  // ---- Youth aging: apply pool updates and retirements every tick ----
  if (tickResult.youthAgingResult) {
    for (const [id, youth] of Object.entries(tickResult.youthAgingResult.updatedUnsignedYouth)) {
      youthPool[id] = youth;
    }
    for (const rid of tickResult.youthAgingResult.retired) {
      delete youthPool[rid];
    }
  }

  const youthIdByPlayerId = new Map(
    Object.entries(youthPool).map(([youthId, youth]) => [youth.player.id, youthId]),
  );
  for (const development of tickResult.unsignedYouthDevelopment ?? []) {
    const youthId = youthIdByPlayerId.get(development.playerId);
    if (!youthId) continue;
    const youth = youthPool[youthId];
    if (!youth || youth.placed || youth.retired) continue;
    const attributes = { ...youth.player.attributes };
    for (const [attribute, delta] of Object.entries(development.changes) as Array<
      [PlayerAttribute, number | undefined]
    >) {
      if (delta === undefined) continue;
      attributes[attribute] = clamp(attributes[attribute] + delta, 1, 20);
    }
    youthPool[youthId] = {
      ...youth,
      player: {
        ...youth.player,
        attributes,
        currentAbility: applyDevelopmentAbilityChange(
          youth.player.currentAbility,
          youth.player.potentialAbility,
          development.abilityChange,
        ),
        developmentHistory: development.environment
          ? appendPlayerDevelopmentHistory(
              youth.player.id,
              youth.player.developmentHistory,
              createPlayerDevelopmentHistoryEntry(
                youth.player.id,
                state.currentSeason,
                state.currentWeek,
                development.abilityChange > 0
                  || hasSemanticImprovement(development.changes)
                  ? "routine-growth"
                  : "decline",
                development.environment,
              ),
            )
          : youth.player.developmentHistory,
      },
    };
  }

  const obligationSettlement = settleWeeklyClubObligations(
    updatedClubs,
    state.currentWeek,
    state.currentSeason,
  );
  updatedClubs = obligationSettlement.clubs;
  const triggeredObligations = settleTriggeredClubObligations(
    updatedClubs,
    tickResult.fixturesPlayed,
    state.currentWeek,
    state.currentSeason,
  );
  updatedClubs = triggeredObligations.clubs;

  for (const [playerId, retirementOutlook] of Object.entries(
    tickResult.playerRetirements?.outlooks ?? {},
  )) {
    const player = updatedPlayers[playerId];
    if (!player) continue;
    updatedPlayers[playerId] = { ...player, retirementOutlook };
  }

  // ---- Authoritative player lifecycle resolution ----
  const movementIntents: PlayerMovementIntent[] = [];

  for (const playerId of tickResult.playerRetirements?.retiredPlayerIds ?? []) {
    movementIntents.push({
      type: "retirement",
      playerId,
      reason: "End-of-career retirement decision",
    });
  }

  for (const playerId of causallyLinkedYouthExitPlayerIds) {
    movementIntents.push({
      type: "footballExit",
      playerId,
      reason: "Unsigned prospect left football after the opportunity window closed",
    });
  }

  for (const playerId of tickResult.freeAgentRemovedPlayerIds ?? []) {
    const player = updatedPlayers[playerId];
    movementIntents.push({
      type: player && player.age > 32 ? "retirement" : "footballExit",
      playerId,
      reason: player && player.age > 32
        ? "Retired after leaving the free-agent market"
        : "Left professional football after failing to find a club",
    });
  }

  for (const deal of tickResult.loanReturns ?? []) {
    const loanClub = updatedClubs[deal.loanClubId];
    const evaluatedOutcome = deal.outcome ?? evaluateLoanOutcome(
      deal,
      getSeasonLength(state.fixtures, deal.startSeason),
    );
    let exerciseBuyOption = false;
    if (loanClub && evaluatedOutcome === "buy-option-exercised" && deal.buyOptionFee !== undefined) {
      const loanee = updatedPlayers[deal.playerId];
      const releasedWeeklyCommitment = (loanClub.financialObligations ?? []).reduce((sum, obligation) => {
        if (obligation.status === "active" && obligation.type === "loanWageContribution"
          && obligation.playerId === deal.playerId) return sum + Math.max(0, obligation.weeklyAmount ?? 0);
        return sum;
      }, 0);
      exerciseBuyOption = assessClubAffordability({
        club: loanClub,
        players: updatedPlayers,
        upfrontCost: deal.buyOptionFee,
        weeklyWageCommitment: loanee ? getContractWageBaseline(loanee, loanClub.reputation) : 100,
        releasedWeeklyCommitment,
      }).affordable;
    }
    movementIntents.push({
      type: "loanEnd",
      playerId: deal.playerId,
      dealId: deal.id,
      resolution: exerciseBuyOption ? "buyOption" : "return",
      outcome: exerciseBuyOption ? "buy-option-exercised"
        : evaluateLoanOutcome({ ...deal, buyOptionFee: undefined }, getSeasonLength(state.fixtures, deal.startSeason)),
      reason: exerciseBuyOption ? "Loan buy option exercised" : "Loan term completed",
    });
  }

  for (const deal of tickResult.loanRecalls ?? []) {
    movementIntents.push({
      type: "loanEnd",
      playerId: deal.playerId,
      dealId: deal.id,
      resolution: "recall",
      outcome: "recalled-early",
      reason: "Parent club recalled the player",
    });
  }

  for (const transfer of tickResult.transfers) {
    if (newlyInjuredPlayerIds.has(transfer.playerId)) continue;
    movementIntents.push({
      type: "permanentTransfer",
      playerId: transfer.playerId,
      fromClubId: transfer.fromClubId,
      toClubId: transfer.toClubId,
      fee: transfer.fee,
      wage: transfer.wage,
      contractLength: transfer.contractLength,
      signingBonus: transfer.signingBonus,
      addOns: transfer.addOns,
      reason: "AI transfer market agreement",
    });
  }

  for (const released of tickResult.contractExpiryResult?.releasedPlayers ?? []) {
    movementIntents.push({
      type: "release",
      playerId: released.playerId,
      fromClubId: released.releasedFrom,
      reason: "Contract expired without renewal",
    });
  }

  for (const released of tickResult.midSeasonReleases ?? []) {
    movementIntents.push({
      type: "release",
      playerId: released.playerId,
      fromClubId: released.releasedFrom,
      reason: "Contract terminated by mutual consent",
    });
  }

  for (const renewal of tickResult.contractExpiryResult?.renewals ?? []) {
    movementIntents.push({
      type: "contractRenewal",
      playerId: renewal.playerId,
      clubId: renewal.clubId,
      contractLength: renewal.contractLength,
      wage: renewal.wage,
      reason: "Club contract renewal",
    });
  }

  for (const signing of tickResult.freeAgentNPCSignings ?? []) {
    movementIntents.push({
      type: "freeAgentSigning",
      playerId: signing.playerId,
      toClubId: signing.clubId,
      wage: signing.wage,
      contractLength: signing.contractLength,
      signingBonus: signing.signingBonus,
      relaxWeeklyWageCap: signing.relaxWeeklyWageCap,
      reason: signing.relaxWeeklyWageCap
        ? "Emergency competitive roster restock"
        : "NPC free-agent agreement",
    });
  }

  for (const { youthId, clubId } of tickResult.youthAgingResult?.autoSigned ?? []) {
    const youth = tickResult.youthAgingResult?.updatedUnsignedYouth[youthId]
      ?? state.unsignedYouth[youthId];
    const destination = state.clubs[clubId];
    if (!youth || !destination || youthSigningIdentityCollisions.has(youth.player.id)) continue;
    movementIntents.push({
      type: "youthSigning",
      playerId: youth.player.id,
      toClubId: clubId,
      contractLength: 3,
      wage: Math.max(100, calculatePlayerWeeklyWage(youth.player.currentAbility, destination.reputation)),
      reason: "NPC youth recruitment",
    });
  }

  for (const deal of tickResult.loanDeals ?? []) {
    movementIntents.push({
      type: "loanStart",
      playerId: deal.playerId,
      deal,
      reason: deal.scoutId ? "Scout-recommended development loan" : "AI development loan",
    });
  }

  let updatedDisciplinaryRecords = tickResult.updatedDisciplinaryRecords ?? state.disciplinaryRecords ?? {};
  let lifecycleResolution = resolvePlayerMovements(
    {
      ...getLifecycleWorld(state),
      disciplinaryRecords: updatedDisciplinaryRecords,
      players: updatedPlayers,
      clubs: updatedClubs,
      activeLoans: tickResult.updatedActiveLoans ?? state.activeLoans ?? [],
      freeAgentPool: tickResult.updatedFreeAgentPool ?? state.freeAgentPool,
    },
    movementIntents,
    state.currentWeek,
    state.currentSeason,
    getSeasonLength(state.fixtures, state.currentSeason),
  );
  let seasonContractMessages: InboxMessage[] = [];
  if (tickResult.endOfSeasonTriggered) {
    const settlement = settleSeasonContracts(lifecycleResolution,
      tickResult.contractExpiryResult, state,
      getSeasonLength(state.fixtures, state.currentSeason));
    lifecycleResolution = settlement;
    seasonContractMessages = settlement.messages;
  }
  const committedYouthSigningPlayerIds = new Set(
    lifecycleResolution.applied
      .filter((movement) => movement.type === "youthSigning")
      .map((movement) => movement.playerId),
  );
  const rejectedStagedYouthPlayerIds = [...stagedYouthSigningPlayerIds].filter(
    (playerId) => !committedYouthSigningPlayerIds.has(playerId),
  );
  const expiredCausalYouthFallbackIds = new Set(
    (tickResult.youthAgingResult?.autoSigned ?? [])
      .map(({ youthId }) => tickResult.youthAgingResult?.updatedUnsignedYouth[youthId]
        ?? state.unsignedYouth[youthId])
      .filter((youth): youth is UnsignedYouth => Boolean(youth))
      .filter((youth) =>
        rejectedStagedYouthPlayerIds.includes(youth.player.id)
        && causallyReferencedPlayerIds.has(youth.player.id)
        && state.currentSeason - youth.generatedSeason + 1
          >= UNSIGNED_YOUTH_MAX_COMPLETED_SEASONS)
      .map((youth) => youth.player.id),
  );
  if (expiredCausalYouthFallbackIds.size > 0) {
    const fallbackResolution = resolvePlayerMovements(
      lifecycleResolution.state,
      [...expiredCausalYouthFallbackIds].map((playerId) => ({
        type: "footballExit" as const,
        playerId,
        reason: "Unsigned prospect left football after a final signing was rejected",
      })),
      state.currentWeek,
      state.currentSeason,
      getSeasonLength(state.fixtures, state.currentSeason),
    );
    lifecycleResolution = {
      state: fallbackResolution.state,
      applied: [...lifecycleResolution.applied, ...fallbackResolution.applied],
      rejected: [...lifecycleResolution.rejected, ...fallbackResolution.rejected],
    };
  }

  updatedPlayers = lifecycleResolution.state.players;
  updatedClubs = lifecycleResolution.state.clubs;
  const updatedActiveLoans = lifecycleResolution.state.activeLoans;
  const updatedLoanHistory = lifecycleResolution.state.loanHistory;
  let updatedRetiredPlayers = lifecycleResolution.state.retiredPlayers;
  let updatedRetiredPlayerIds = lifecycleResolution.state.retiredPlayerIds;
  const updatedPlayerMovementHistory = lifecycleResolution.state.playerMovementHistory;
  let lifecycleFreeAgentPool = lifecycleResolution.state.freeAgentPool;
  if (rejectedStagedYouthPlayerIds.length > 0) {
    updatedPlayers = { ...updatedPlayers };
    for (const playerId of rejectedStagedYouthPlayerIds) {
      if (expiredCausalYouthFallbackIds.has(playerId)) continue;
      // The unsigned dossier remains authoritative when financial or roster
      // approval rejects the proposed signing. Do not leave the temporary
      // detached Player in the active world under the same identity.
      delete updatedPlayers[playerId];
    }
  }
  if (stagedEmergencySpawnPlayerIds.size > 0) {
    const rejectedEmergencySpawns = [...stagedEmergencySpawnPlayerIds].filter((playerId) =>
      lifecycleResolution.rejected.some(
        ({ intent }) => intent.type === "freeAgentSigning" && intent.playerId === playerId,
      )
      || !lifecycleResolution.applied.some(
        (movement) => movement.type === "freeAgentSigning" && movement.playerId === playerId,
      ));
    if (rejectedEmergencySpawns.length > 0) {
      updatedPlayers = { ...updatedPlayers };
      for (const playerId of rejectedEmergencySpawns) {
        delete updatedPlayers[playerId];
      }
    }
  }
  youthPool = reconcileYouthSigningPlacements(
    youthPool,
    tickResult.youthAgingResult?.autoSigned ?? [],
    lifecycleResolution.applied,
    tickResult.endOfSeasonTriggered ? state.currentSeason : undefined,
  );
  const rejectedFreeAgentSigningIds = new Set(
    lifecycleResolution.rejected
      .filter(({ intent }) => intent.type === "freeAgentSigning")
      .map(({ intent }) => intent.playerId),
  );
  if (rejectedFreeAgentSigningIds.size > 0) {
    let restored = 0;
    lifecycleFreeAgentPool = {
      ...lifecycleFreeAgentPool,
      agents: lifecycleFreeAgentPool.agents.map((agent) => {
        if (!rejectedFreeAgentSigningIds.has(agent.playerId) || agent.status !== "signed") {
          return agent;
        }
        restored += 1;
        return { ...agent, status: "available" as const };
      }),
      totalSignedThisSeason: Math.max(
        0,
        lifecycleFreeAgentPool.totalSignedThisSeason - restored,
      ),
    };
  }
  const loanClosureSettlement = settleLoanClosures({
    scout: state.scout,
    recommendations: tickResult.updatedLoanRecommendations ?? state.loanRecommendations ?? [],
    prepared: tickResult.deferredLoanClosures ?? [],
    applied: lifecycleResolution.applied,
    loanHistory: lifecycleResolution.state.loanHistory,
    players: lifecycleResolution.state.players,
    clubs: lifecycleResolution.state.clubs,
    inbox: state.inbox,
    week: state.currentWeek,
    season: state.currentSeason,
  });
  const updatedLoanRecommendations = loanClosureSettlement.recommendations.map((recommendation) => {
    if (recommendation.status !== "accepted" || !recommendation.loanDealId) {
      return recommendation;
    }
    // Only this tick's new agreements can fail registration. A prior loan
    // can legitimately disappear because its actual lifecycle has closed.
    if (!(tickResult.loanDeals ?? []).some((deal) => deal.id === recommendation.loanDealId)) {
      return recommendation;
    }
    const dealApplied = updatedActiveLoans.some((deal) => deal.id === recommendation.loanDealId);
    if (dealApplied) return recommendation;
    return {
      ...recommendation,
      status: "rejected" as const,
      loanDealId: undefined,
      responseReason: "The agreement could not be registered because the player's status changed.",
    };
  });

  // ---- Gut feelings ----
  const updatedGutFeelings = [
    ...state.gutFeelings,
    ...(tickResult.gutFeelings ?? []),
  ];

  // ---- Alumni records update (F12: contact promotions + season summaries) ----
  const alumniMovements = projectAlumniMovements(tickResult.alumniRecords ?? state.alumniRecords,
    updatedPlayerMovementHistory ?? [], updatedClubs, state.currentSeason, state.currentWeek);
  let updatedAlumniRecords = alumniMovements.records.map(
    (record) => updatedRetiredPlayerIds.includes(record.playerId)
      ? { ...record, currentStatus: "retired" as const }
      : record,
  );

  // F3 + F12: Apply F3 contact network updates first, then merge alumni promotions.
  let updatedContacts = tickResult.updatedContacts
    ? { ...tickResult.updatedContacts }
    : { ...state.contacts };
  const updatedAccessAgreements = tickResult.accessAgreements
    ? { ...tickResult.accessAgreements }
    : { ...(state.accessAgreements ?? {}) };
  if (tickResult.alumniContactPromotions) {
    for (const promo of tickResult.alumniContactPromotions) {
      updatedContacts[promo.contact.id] = promo.contact;
    }
  }

  // ---- Scout updates ----
  // Board directive evaluation may add an additional reputation change (tier 5).
  // Note: fatigue recovery is handled by the calendar system (applyWeekResults),
  // so we only apply reputation changes here.
  // Difficulty scaling is sign-aware so easier modes help gains without
  // accidentally amplifying losses, and harder modes do the reverse.
  // Season event effects may also modify scout reputation and fatigue.
  const boardReputationChange = tickResult.boardDirectiveResult?.reputationChange ?? 0;
  const rawRepChange = tickResult.reputationChange + boardReputationChange + loanClosureSettlement.reputationDelta;
  const scaledRepChange = scaleReputationChange(rawRepChange, state.difficulty);
  const seasonScout = tickResult.seasonEventState?.scout ?? state.scout;
  const activityReasons = tickResult.satisfactionDeltas.map(item => item.reason);
  if (boardReputationChange) activityReasons.push("Board directive review");
  if (loanClosureSettlement.reputationDelta) activityReasons.push("Completed loan assessment");
  const reputationUpdatedScout = recordReputationChange(seasonScout, {
    ...careerDate(state), id: `weekly-standing:${state.currentSeason}:${state.currentWeek}`,
    label: activityReasons.join(" · ") || "Weekly scouting work",
  }, scaledRepChange);
  let updatedScout = applyScoutSkillXp(
    reputationUpdatedScout,
    {
      [seasonScout.primarySpecialization === "youth"
        ? "potentialAssessment"
        : "playerJudgment"]: (tickResult.loanOutcomeXp ?? 0) + loanClosureSettlement.xpAward,
    },
  );

  if (tickResult.alumniMilestones?.some((event) => event.type === "firstTeamDebut")) {
    const settled = settleAlumniDebuts(updatedScout, { ...state, playerMovementHistory: updatedPlayerMovementHistory }, updatedAlumniRecords);
    updatedScout = settled.scout;
    updatedAlumniRecords = settled.records;
  }

  // ---- A4: Satisfaction history: accumulate deltas with a rolling cap ----
  let allDeltas: BoardSatisfactionDelta[] = [...tickResult.satisfactionDeltas];
  if (loanClosureSettlement.reputationDelta !== 0) {
    allDeltas.push({ reason: "Loan outcome accountability",
      delta: loanClosureSettlement.reputationDelta, week: state.currentWeek, season: state.currentSeason });
  }

  // Add board directive reputation change as a satisfaction delta (tier 5)
  if (boardReputationChange !== 0 && tickResult.boardDirectiveResult) {
    const { completed, failed } = tickResult.boardDirectiveResult;
    if (completed.length > 0) {
      allDeltas.push({
        reason: `Board directive${completed.length !== 1 ? "s" : ""} completed`,
        delta: completed.reduce((s, d) => s + d.rewardReputation, 0),
        week: state.currentWeek,
        season: state.currentSeason,
      });
    }
    if (failed.length > 0) {
      allDeltas.push({
        reason: `Board directive${failed.length !== 1 ? "s" : ""} failed`,
        delta: -failed.reduce((s, d) => s + d.penaltyReputation, 0),
        week: state.currentWeek,
        season: state.currentSeason,
      });
    }
  }

  // Keep only deltas with a non-zero change
  allDeltas = allDeltas.filter((d) => d.delta !== 0);

  // Merge with existing history, cap at most recent entries (~10 weeks of data)
  const MAX_SATISFACTION_HISTORY = 30; // ~10 weeks * ~3 entries/week
  const updatedSatisfactionHistory = [
    ...(state.satisfactionHistory ?? []),
    ...allDeltas,
  ].slice(-MAX_SATISFACTION_HISTORY);

  // ---- Board profile & reactions (F10) ----
  const updatedBoardProfile = tickResult.updatedBoardProfile ?? state.boardProfile;
  const updatedBoardReactions = [
    ...(state.boardReactions ?? []),
    ...(tickResult.boardReactions ?? []),
  ];

  // ---- Regional knowledge (F13) ----
  const updatedRegionalKnowledge = tickResult.regionalKnowledgeResult
    ? tickResult.regionalKnowledgeResult.regionalKnowledge
    : (state.regionalKnowledge ?? {});
  const synchronizedRegionalState = synchronizeRegionalFamiliarity(
    updatedScout,
    state.subRegions ?? {},
    updatedRegionalKnowledge,
  );

  // ---- Inbox ----
  const updatedInbox = [
    ...state.inbox, ...tickResult.newMessages, ...seasonContractMessages, ...loanClosureSettlement.messages,
    ...committedFreeAgentSigningNews(state, lifecycleResolution.applied), ...alumniMovements.messages,
  ];

  // ---- Advance week or season ----
  let nextWeek = state.currentWeek + 1;
  let nextSeason = state.currentSeason;

  for (const regionalContact of tickResult.regionalKnowledgeResult?.newContacts ?? []) {
    // Materialize threshold-earned contacts before either return branch. The
    // final week of a season must not leave a knowledge ledger pointing at a
    // contact that only appears after a later reconciliation tick.
    if (!updatedContacts[regionalContact.contact.id]) {
      updatedContacts[regionalContact.contact.id] = regionalContact.contact;
    }
  }

  if (tickResult.endOfSeasonTriggered) {
    nextWeek = 1;
    nextSeason = state.currentSeason + 1;
    let updatedLeagues = { ...state.leagues };

    // Preserve final-season facts before age, pricing, and league membership
    // mutate for the new season. The writer is idempotent, bounded, and uses
    // only played fixtures, explicit participation, and applied movement data.
    const historicallyRelevantPlayerIds = collectCausallyReferencedPlayerIds(state);
    const { worldHistory: updatedWorldHistory, performances } = recordCompletedSeason(
      state.worldHistory,
      {
        totalWeeksPlayed: state.totalWeeksPlayed,
        runManifest: state.runManifest,
        leagues: state.leagues,
        clubs: updatedClubs,
        players: updatedPlayers,
        fixtures: updatedFixtures,
        managerProfiles: state.managerProfiles,
        continentalCompetitions: state.continentalCompetitions,
        matchRatings: updatedMatchRatings,
        retiredPlayerIds: updatedRetiredPlayerIds,
        retiredPlayers: updatedRetiredPlayers,
        playerMovementHistory: updatedPlayerMovementHistory,
        historicallyRelevantPlayerIds,
      },
      state.currentSeason,
      tickResult.relegationResult,
    );
    updatedPlayers = recordPlayerSeasonRatings(updatedPlayers, performances, state.currentSeason, historicallyRelevantPlayerIds);
    updatedRetiredPlayers = recordPlayerSeasonRatings(updatedRetiredPlayers, performances, state.currentSeason, historicallyRelevantPlayerIds);

    // Age unsigned youth +1 year at season end
    // (youthAgingResult pool updates and retirements were already applied above)
    for (const [id, youth] of Object.entries(youthPool)) {
      youthPool[id] = {
        ...youth,
        player: { ...youth.player, age: youth.player.age + 1 },
      };
    }

    // Apply relegation/promotion: adjust club reputations, budgets, and
    // flag players at relegated clubs for transfer availability.
    if (tickResult.relegationResult) {
      const relegationChanges = applyRelegationResult(
        {
          ...state,
          clubs: updatedClubs,
          players: updatedPlayers,
          leagues: updatedLeagues,
        },
        tickResult.relegationResult,
      );
      updatedClubs = relegationChanges.clubs;
      updatedPlayers = relegationChanges.players;
      updatedLeagues = relegationChanges.leagues;
      updatedClubs = settleRelegationClubObligations(
        updatedClubs,
        new Set(
          tickResult.relegationResult.events
            .filter((event) => event.type === "relegated")
            .map((event) => event.clubId),
        ),
        state.currentWeek,
        state.currentSeason,
      ).clubs;
    }

    // Finish aging and pricing together, after final league reputations are known.
    // Historical records above retain the player's age during the completed season.
    updatedPlayers = { ...updatedPlayers };
    for (const id of Object.keys(updatedPlayers)) {
      const player = updatedPlayers[id];
      const age = player.age + 1;
      // An observed career keeps its last disciplinary season. Live cards and
      // suspensions belong to the season ledger, including after a transfer.
      const lastDiscipline = historicallyRelevantPlayerIds.has(id) ? updatedDisciplinaryRecords[id] : undefined;
      const ownerClubId = player.contractClubId ?? player.loanParentClubId ?? player.clubId;
      const clubReputation = updatedClubs[ownerClubId]?.reputation ?? 30;
      updatedPlayers[id] = {
        ...player,
        age,
        ...(lastDiscipline?.cardHistory.length ? { disciplinaryRecord: lastDiscipline } : {}),
        marketValue: calculateMarketValue(
          player.currentAbility,
          player.potentialAbility,
          age,
          player.position,
          clubReputation,
          player.form,
        ),
      };
    }

    // Update season in all leagues
    for (const [id, league] of Object.entries(updatedLeagues)) {
      updatedLeagues[id] = { ...league, season: nextSeason };
    }

    // Clear season cards at end of season
    updatedDisciplinaryRecords = clearSeasonCards(updatedDisciplinaryRecords, nextSeason);

    // Reset free-agent market counters for the new season after lifecycle
    // resolution has applied releases, signings, retirements, and exits.
    if (lifecycleFreeAgentPool) {
      // Reset season counters for new season
      lifecycleFreeAgentPool = {
        ...lifecycleFreeAgentPool,
        lastRefreshSeason: nextSeason,
        totalReleasedThisSeason: 0,
        totalSignedThisSeason: 0,
        totalRetiredThisSeason: 0,
      };
    }
    const reconciledClubs = reconcileClubRosters(updatedClubs, updatedPlayers);
    updatedInbox.push(...buildAcademyPromotionNews(state, updatedClubs, reconciledClubs, updatedPlayers, nextWeek, nextSeason));
    const retainedFixtures = retainRequiredFixtureHistory(
      {
        ...state,
        currentSeason: nextSeason,
        fixtures: updatedFixtures,
        players: updatedPlayers,
        clubs: reconciledClubs,
        retiredPlayers: updatedRetiredPlayers,
        retiredPlayerIds: updatedRetiredPlayerIds,
      },
      nextSeason,
    );
    const retainedMatchRatings = retainMatchRatingsForFixtures(
      retainedFixtures,
      updatedMatchRatings,
    );

    const seasonStartState: GameState = {
      ...state,
      fixtures: retainedFixtures,
      players: updatedPlayers,
      clubs: reconciledClubs,
      leagues: updatedLeagues,
      scout: synchronizedRegionalState.scout,
      inbox: updatedInbox,
      contacts: updatedContacts,
      accessAgreements: updatedAccessAgreements,
      npcScouts: updatedNPCScouts,
      npcReports: updatedNPCReports,
      currentWeek: nextWeek,
      currentSeason: nextSeason,
      totalWeeksPlayed: state.totalWeeksPlayed + 1,
      lastSaved: state.lastSaved, // caller should update this on actual save
      schedule: {
        week: nextWeek,
        season: nextSeason,
        activities: Array(7).fill(null) as null[],
        completed: false,
      },
      unsignedYouth: youthPool,
      regionalYouthCountries: getRegionalYouthCountries(state),
      seasonEvents: generateSeasonEvents(
        nextSeason,
        getSeasonLength(state.fixtures, state.currentSeason),
      ),
      gutFeelings: updatedGutFeelings,
      retiredPlayerIds: updatedRetiredPlayerIds,
      retiredPlayers: updatedRetiredPlayers,
      activeLoans: updatedActiveLoans,
      loanHistory: updatedLoanHistory,
      loanRecommendations: updatedLoanRecommendations,
      playerMovementHistory: updatedPlayerMovementHistory,
      worldHistory: updatedWorldHistory,
      alumniRecords: updatedAlumniRecords,
      // Player seasonRatings and WorldHistory now own completed-season facts.
      // Per-fixture ratings are working data and must not grow forever.
      matchRatings: retainedMatchRatings,
      regionalKnowledge: updatedRegionalKnowledge,
      subRegions: synchronizedRegionalState.subRegions,
      disciplinaryRecords: updatedDisciplinaryRecords,
      activeNegotiations: tickResult.updatedNegotiations ?? state.activeNegotiations ?? [],
      freeAgentNegotiations:
        tickResult.updatedFreeAgentNegotiations ?? state.freeAgentNegotiations ?? [],
      boardProfile: updatedBoardProfile,
      boardReactions: updatedBoardReactions,
      satisfactionHistory: updatedSatisfactionHistory,
      freeAgentPool: lifecycleFreeAgentPool,
    };
    const seasonOpenedState = applyClubPhilosophySeasonStart(
      applyWorldConditionSeasonStart(seasonStartState),
    );
    // The canonical weekly finalizer owns archive compaction after every
    // post-tick system has committed. Keeping it out of this inner world step
    // avoids rebuilding and measuring the full save twice at rollover.
    return {
      ...seasonOpenedState,
      culturalCalendarState: refreshCulturalCalendarState(seasonOpenedState),
    };
  }
  const reconciledClubs = reconcileClubRosters(updatedClubs, updatedPlayers, state);
  updatedInbox.push(...buildAcademyPromotionNews(state, updatedClubs, reconciledClubs, updatedPlayers, nextWeek, nextSeason));

  return openContinentalCompetitions({
    ...state,
    fixtures: updatedFixtures,
    players: updatedPlayers,
    clubs: reconciledClubs,
    scout: synchronizedRegionalState.scout,
    inbox: updatedInbox,
    contacts: updatedContacts,
    accessAgreements: updatedAccessAgreements,
    npcScouts: updatedNPCScouts,
    npcReports: updatedNPCReports,
    currentWeek: nextWeek,
    currentSeason: nextSeason,
    totalWeeksPlayed: state.totalWeeksPlayed + 1,
    lastSaved: state.lastSaved,
    schedule: {
      week: nextWeek,
      season: nextSeason,
      activities: Array(7).fill(null) as null[],
      completed: false,
    },
    unsignedYouth: youthPool,
    regionalYouthCountries: getRegionalYouthCountries(state),
    gutFeelings: updatedGutFeelings,
    retiredPlayerIds: updatedRetiredPlayerIds,
    retiredPlayers: updatedRetiredPlayers,
    activeLoans: updatedActiveLoans,
    loanHistory: updatedLoanHistory,
    loanRecommendations: updatedLoanRecommendations,
    playerMovementHistory: updatedPlayerMovementHistory,
    alumniRecords: updatedAlumniRecords,
    matchRatings: updatedMatchRatings,
    regionalKnowledge: updatedRegionalKnowledge,
    subRegions: synchronizedRegionalState.subRegions,
    disciplinaryRecords: updatedDisciplinaryRecords,
    activeNegotiations: tickResult.updatedNegotiations ?? state.activeNegotiations ?? [],
    freeAgentNegotiations:
      tickResult.updatedFreeAgentNegotiations ?? state.freeAgentNegotiations ?? [],
    boardProfile: updatedBoardProfile,
    boardReactions: updatedBoardReactions,
    satisfactionHistory: updatedSatisfactionHistory,
    freeAgentPool: lifecycleFreeAgentPool,
  });
}
