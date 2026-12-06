/**
 * Alumni tracking — long-term payoff loop for placed youth.
 *
 * When a scout places an unsigned youth at a club, an alumni record is created.
 * The system tracks documented senior appearances, goals, transfers and
 * sustained young-player performances, then reports those achieved outcomes.
 * Historical milestone records remain compatible.
 *
 * F12 extends this with:
 *  - Career update timeline (tracked appearances, goals and injuries)
 *  - Status tracking (academy, firstTeam, loaned, released, retired, transferred)
 *  - Season-by-season stats generation
 *  - Alumni-to-contact promotion for high-achievers
 *
 * All functions are pure: no side effects, no mutation.
 */

import type { RNG } from "@/engine/rng";
import { getCountryDisplayName } from "@/lib/country";
import { hasRecordedSeniorAppearance, isSourcedAlumniEvent } from "./alumniEvidence";
import { selectSeniorSquads } from "./nationalSelections";
import type {
  AlumniRecord,
  AlumniMilestone,
  AlumniMilestoneType,
  AlumniCareerUpdate,
  AlumniCareerUpdateType,
  AlumniSeasonStats,
  AlumniStatus,
  CareerSnapshot,
  Contact,
  LegacyScore,
  Player,
  Club,
  UnsignedYouth,
  InboxMessage,
} from "@/engine/core/types";

type CanonicalFixtures = Record<string, import("@/engine/core/types").Fixture>;
type CanonicalRatings = Record<string, Record<string, import("@/engine/core/types").PlayerMatchRating>>;

interface CanonicalSeasonTotals {
  earliestDatedWeek: number;
  datedMinutes: number;
  hasUndatedAppearance: boolean;
  appearances: number;
  goals: number;
  assists: number;
  ratingTotal: number;
}

const ALUMNI_SEASON_SUMMARY_CACHE = new WeakMap<
  CanonicalRatings,
  WeakMap<CanonicalFixtures, Map<number, Map<string, CanonicalSeasonTotals>>>
>();

// =============================================================================
// HELPERS
// =============================================================================

/**
 * Build a deterministic message ID using the RNG for entropy.
 * Pattern mirrors gameLoop.ts: `msg_alumni_<6-digit-int>`.
 */
function makeAlumniMessageId(rng: RNG): string {
  return `msg_alumni_${rng.nextInt(100000, 999999)}`;
}

/**
 * Return true if the alumni record already has a milestone of the given type.
 */
function hasMilestone(record: AlumniRecord, type: AlumniMilestoneType): boolean {
  return record.milestones.some((m) => m.type === type && isSourcedAlumniEvent(m));
}

/**
 * Return true if the alumni record already has a career update of the given
 * type in the specified season (to avoid duplicates per season).
 */
function hasCareerUpdateInSeason(
  record: AlumniRecord,
  type: AlumniCareerUpdateType,
  season: number,
): boolean {
  return record.careerUpdates.some(
    (u) => u.type === type && u.season === season,
  );
}

/**
 * Return true if the alumni record already has a career update of the given
 * type at any point (for once-only events like debut).
 */
function hasCareerUpdate(
  record: AlumniRecord,
  type: AlumniCareerUpdateType,
): boolean {
  return record.careerUpdates.some((u) => u.type === type && isSourcedAlumniEvent(u));
}

function reconcileDatedFacts<T extends { type: string; season: number; week: number; sourceId?: string }>(
  existing: T[], facts: T[],
): { history: T[]; newFacts: T[] } {
  const history = [...existing];
  const newFacts: T[] = [];
  for (const fact of facts) {
    const index = history.findIndex(entry => entry.type === fact.type && entry.season === fact.season
      && entry.week === fact.week && !isSourcedAlumniEvent(entry));
    if (index >= 0) {
      history[index] = { ...history[index], sourceId: fact.sourceId };
    } else {
      history.push(fact);
      newFacts.push(fact);
    }
  }
  return { history, newFacts };
}

function getSeasonPlayerTotals(
  season: number,
  fixtures: CanonicalFixtures,
  matchRatings: CanonicalRatings,
): Map<string, CanonicalSeasonTotals> {
  let fixturesCache = ALUMNI_SEASON_SUMMARY_CACHE.get(matchRatings);
  if (!fixturesCache) {
    fixturesCache = new WeakMap();
    ALUMNI_SEASON_SUMMARY_CACHE.set(matchRatings, fixturesCache);
  }

  let seasonCache = fixturesCache.get(fixtures);
  if (!seasonCache) {
    seasonCache = new Map();
    fixturesCache.set(fixtures, seasonCache);
  }

  const cached = seasonCache.get(season);
  if (cached) return cached;

  const totalsByPlayerId = new Map<string, CanonicalSeasonTotals>();
  for (const [fixtureId, fixtureRatings] of Object.entries(matchRatings)) {
    const fixture = fixtures[fixtureId];
    if (!fixture?.played || fixture.id !== fixtureId || (fixture.season ?? season) !== season) continue;
    const dated = fixture.season === season && Number.isInteger(fixture.week) && fixture.week > 0;
    for (const [id, rating] of Object.entries(fixtureRatings)) {
      if (rating.playerId !== id || rating.fixtureId !== fixtureId
        || !Number.isFinite(rating.minutesPlayed) || !(rating.minutesPlayed! > 0)) continue;
      const totals = totalsByPlayerId.get(id) ?? {
        earliestDatedWeek: Infinity, datedMinutes: 0, hasUndatedAppearance: false,
        appearances: 0, goals: 0, assists: 0, ratingTotal: 0,
      };
      if (dated) {
        totals.earliestDatedWeek = Math.min(totals.earliestDatedWeek, fixture.week);
        totals.datedMinutes += rating.minutesPlayed!;
      } else {
        totals.hasUndatedAppearance = true;
      }
      totals.appearances++;
      totals.goals += rating.stats.goals ?? 0;
      totals.assists += rating.stats.assists ?? 0;
      totals.ratingTotal += rating.rating;
      totalsByPlayerId.set(id, totals);
    }
  }

  seasonCache.set(season, totalsByPlayerId);
  return totalsByPlayerId;
}

/**
 * Derive the current status of an alumni player based on game state signals.
 */
function deriveAlumniStatus(
  record: AlumniRecord,
  player: Player,
  retiredPlayerIds: string[],
): AlumniStatus {
  // Retired takes priority
  if (retiredPlayerIds.includes(player.id)) {
    return "retired";
  }
  if (!player.clubId) return "released";
  if (player.onLoan || player.loanParentClubId) return "loaned";
  if (hasRecordedSeniorAppearance(record)) return "firstTeam";
  if (player.clubId !== record.placedClubId && record.currentStatus === "transferred") return "transferred";
  // Still in academy
  return "academy";
}

// =============================================================================
// PUBLIC API
// =============================================================================

/**
 * Creates a new alumni record for a placed youth.
 *
 * The record's ID is derived from the youth ID, its milestone and snapshot
 * arrays are empty, and both club fields start as the placement club.
 */
export function createAlumniRecord(
  youth: UnsignedYouth,
  clubId: string,
  week: number,
  season: number,
  source?: {
    caseId?: string;
    placementReportId?: string;
    originatingReportId?: string;
  },
): AlumniRecord {
  return {
    id: `alumni_${youth.id}`,
    caseId: source?.caseId,
    placementReportId: source?.placementReportId,
    originatingReportId: source?.originatingReportId,
    playerId: youth.player.id,
    placedClubId: clubId,
    currentClubId: clubId,
    milestones: [],
    careerSnapshots: [],
    placedWeek: week,
    placedSeason: season,
    careerUpdates: [],
    currentStatus: "academy",
    seasonStats: [],
    becameContact: false,
  };
}

/**
 * Process alumni records for one game week.
 *
 * For each alumni record, checks whether the linked player has hit any new
 * career milestones and, if so, creates the milestone entry and an inbox
 * message to notify the scout.
 *
 * F12 enhancements:
 *  - Generates career updates (debut, firstGoal, injury, captaincy, etc.)
 *  - Tracks current status (academy/firstTeam/loaned/released/retired/transferred)
 *  - Detects alumni eligible for contact promotion
 *
 * New milestones require dated, played match records after placement. Missing
 * history remains unknown. The legacy wonderkidStatus key now records sustained
 * young-player performance (20 appearances averaging 7.5 in one season), never
 * hidden future potential. Existing historical milestones/contacts are retained.
 * National call-ups follow the senior squad selection windows. A selection
 * receipt records the country, position and senior sample that earned the place.
 *
 * Returns updated records, the new milestones only (for the caller to persist
 * or inspect), and the inbox messages that should be appended to the inbox.
 */
export function processAlumniWeek(
  rng: RNG,
  alumniRecords: AlumniRecord[],
  players: Record<string, Player>,
  clubs: Record<string, Club>,
  week: number,
  season: number,
  retiredPlayerIds?: string[],
  evidence?: { fixtures: CanonicalFixtures; matchRatings: CanonicalRatings },
): {
  updatedAlumni: AlumniRecord[];
  newMilestones: AlumniMilestone[];
  newMessages: InboxMessage[];
  contactPromotions: Array<{ alumniId: string; contact: Contact }>;
} {
  const updatedAlumni: AlumniRecord[] = [];
  const newMilestones: AlumniMilestone[] = [];
  const newMessages: InboxMessage[] = [];
  const contactPromotions: Array<{ alumniId: string; contact: Contact }> = [];
  const retired = retiredPlayerIds ?? [];
  const trackedIds = new Set(alumniRecords.map((record) => record.playerId));
  if (trackedIds.size === 0) return { updatedAlumni, newMilestones, newMessages, contactPromotions };
  const awaitingSelection = new Set(alumniRecords.filter((record) => !hasMilestone(record, "internationalCallUp")).map((record) => record.playerId));
  const nationalSelections = evidence && awaitingSelection.size
    ? selectSeniorSquads(players, new Set(retired), awaitingSelection, evidence.fixtures, evidence.matchRatings, week, season)
    : undefined;
  const matchesByPlayer = new Map<string, Array<{
    fixture: import("@/engine/core/types").Fixture;
    rating: import("@/engine/core/types").PlayerMatchRating;
  }>>();
  // Build one index for the alumni pool, rather than scanning the world once
  // per placement. Only actual minutes establish participation; old bench or
  // undated records cannot silently become a debut.
  for (const [fixtureId, ratings] of Object.entries(evidence?.matchRatings ?? {})) {
    const fixture = evidence?.fixtures[fixtureId];
    if (!fixture?.played || fixture.id !== fixtureId
      || !Number.isInteger(fixture.season) || fixture.season! < 1
      || !Number.isInteger(fixture.week) || fixture.week < 1
      || fixture.season! > season || (fixture.season === season && fixture.week > week)) continue;
    for (const [playerId, rating] of Object.entries(ratings)) {
      if (!trackedIds.has(playerId) || rating.playerId !== playerId || rating.fixtureId !== fixture.id
        || !Number.isFinite(rating.minutesPlayed) || rating.minutesPlayed! <= 0) continue;
      const matches = matchesByPlayer.get(playerId) ?? [];
      matches.push({ fixture, rating });
      matchesByPlayer.set(playerId, matches);
    }
  }

  for (const record of alumniRecords) {
    const player = players[record.playerId];

    if (!player) {
      // Player no longer in world (transferred out of tracked pool, retired
      // before the retiredPlayerIds pass runs, etc.): keep record unchanged.
      updatedAlumni.push(record);
      continue;
    }

    if (retired.includes(player.id)) {
      updatedAlumni.push({ ...record, currentStatus: "retired" });
      continue;
    }
    const validPlacement = Number.isInteger(record.placedSeason) && record.placedSeason > 0
      && Number.isInteger(record.placedWeek) && record.placedWeek > 0;
    const performances = validPlacement ? (matchesByPlayer.get(player.id) ?? [])
      .filter(({ fixture }) => fixture.season! > record.placedSeason
        || (fixture.season === record.placedSeason && fixture.week > record.placedWeek))
      .sort((a, b) => a.fixture.season! - b.fixture.season!
        || a.fixture.week - b.fixture.week || a.fixture.id.localeCompare(b.fixture.id)) : [];

    // Accumulate any new milestones discovered this tick.
    const tickMilestones: AlumniMilestone[] = [];
    const tickCareerUpdates: AlumniCareerUpdate[] = [];
    const currentClubId = player.clubId;

    // First *tracked* senior appearance/goal since placement. The source
    // fixture date is preserved; we do not invent a prior career debut or age.
    const firstAppearance = performances[0];
    if (!hasMilestone(record, "firstTeamDebut") && firstAppearance) {
      const fixture = firstAppearance.fixture;
      const description = `${player.firstName} ${player.lastName} has a first tracked senior appearance since your placement (Season ${fixture.season}, Week ${fixture.week}).`;
      tickMilestones.push({ type: "firstTeamDebut", week: fixture.week,
        season: fixture.season!, sourceId: fixture.id, description, notified: false });
      if (!hasCareerUpdate(record, "debut")) {
        tickCareerUpdates.push({ type: "debut", week: fixture.week,
          season: fixture.season!, sourceId: fixture.id, description });
      }
    }
    const firstGoal = performances.find(({ rating }) => Number.isInteger(rating.stats.goals)
      && (rating.stats.goals ?? 0) > 0);
    if (!hasMilestone(record, "firstGoal") && firstGoal) {
      const fixture = firstGoal.fixture;
      const description = `${player.firstName} ${player.lastName} has a first tracked senior goal since your placement (Season ${fixture.season}, Week ${fixture.week}).`;
      tickMilestones.push({ type: "firstGoal", week: fixture.week,
        season: fixture.season!, sourceId: fixture.id, description, notified: false });
      if (!hasCareerUpdate(record, "firstGoal")) {
        tickCareerUpdates.push({ type: "firstGoal", week: fixture.week,
          season: fixture.season!, sourceId: fixture.id, description });
      }
    }

    // Same observed-football standard as earnedDiscoveryOutcomes: twenty
    // post-placement rated appearances averaging at least 7.5 in one season.
    // This recognition describes achieved performance, not a future ceiling.
    if (!hasMilestone(record, "wonderkidStatus") && player.age <= 21) {
      const seasons = new Map<number, { appearances: number; ratingTotal: number; lastFixtureId: string }>();
      for (const { fixture, rating } of performances) {
        if (!Number.isFinite(rating.rating) || rating.rating < 1 || rating.rating > 10) continue;
        const total = seasons.get(fixture.season!) ?? { appearances: 0, ratingTotal: 0, lastFixtureId: fixture.id };
        total.appearances += 1;
        total.ratingTotal += rating.rating;
        total.lastFixtureId = fixture.id;
        seasons.set(fixture.season!, total);
      }
      const standout = [...seasons].find(([, total]) => total.appearances >= 20
        && total.ratingTotal / total.appearances >= 7.5);
      if (standout) {
        const [performanceSeason, total] = standout;
        // On upgrading a current career, an earlier unlinked recognition may
        // already describe this same run. Verify the sample as of that date.
        const previous = record.milestones.find(m => m.type === "wonderkidStatus" && m.season === performanceSeason
          && Number.isInteger(m.week) && m.week > 0 && (m.season < season || m.week <= week));
        const priorSample = previous ? performances.filter(({ fixture, rating }) => fixture.season === performanceSeason
          && fixture.week <= previous.week && Number.isFinite(rating.rating) && rating.rating >= 1 && rating.rating <= 10) : [];
        const provenEarlier = previous && priorSample.length >= 20
          && priorSample.reduce((sum, game) => sum + game.rating.rating, 0) >= 7.5 * priorSample.length;
        tickMilestones.push({ type: "wonderkidStatus", week: provenEarlier ? previous.week : week,
          season: provenEarlier ? previous.season : season, notified: false,
          sourceId: provenEarlier ? priorSample[priorSample.length - 1].fixture.id : total.lastFixtureId,
          description: `${player.firstName} ${player.lastName} has delivered a standout young-player season: ${total.appearances} rated appearances averaging ${(total.ratingTotal / total.appearances).toFixed(1)} in Season ${performanceSeason}, all since your placement.` });
      }
    }

    const nationalSelection = nationalSelections?.get(player.id);
    if (nationalSelection && performances.length && !hasMilestone(record, "internationalCallUp")) {
      const country = getCountryDisplayName(nationalSelection.country);
      const description = `${country} selected ${player.firstName} ${player.lastName} for its senior squad after ${nationalSelection.appearances} rated appearances and ${nationalSelection.minutes} minutes this season.`;
      const sourceId = `senior-selection:${nationalSelection.country}:${season}:${week}:${player.id}`;
      tickMilestones.push({ type: "internationalCallUp", week, season, description, notified: false, nationalSelection, sourceId });
      tickCareerUpdates.push({ type: "internationalCall", week, season, description, sourceId });
    }

    // Injury update — if player is currently injured and we haven't noted it
    // this season
    if (
      player.injured && player.currentInjury &&
      !hasCareerUpdateInSeason(record, "injury", season)
    ) {
      const weeksStr = player.injuryWeeksRemaining > 0
        ? ` Expected ${player.injuryWeeksRemaining} weeks out.`
        : "";
      tickCareerUpdates.push({
        week,
        season,
        type: "injury",
        sourceId: player.currentInjury.id,
        description: `Picked up an injury.${weeksStr}`,
      });
    }

    // A matching prior entry already told the player about this event. Attach
    // the surviving source without replaying the notice, XP or reputation.
    const reconciledMilestones = reconcileDatedFacts(record.milestones, tickMilestones);
    const reconciledUpdates = reconcileDatedFacts(record.careerUpdates, tickCareerUpdates);
    // -----------------------------------------------------------------------
    // F12: Status derivation
    // -----------------------------------------------------------------------
    const newStatus = deriveAlumniStatus({ ...record, milestones: reconciledMilestones.history }, player, retired);

    // -----------------------------------------------------------------------
    // F12: Alumni-to-contact promotion
    // When a placed youth reaches first team + international call-up (or
    // wonderkid status), they can become a contact in the scout's network.
    // -----------------------------------------------------------------------
    let becameContact = record.becameContact;
    if (
      !becameContact &&
      newStatus === "firstTeam" &&
      (hasMilestone(record, "internationalCallUp") ||
        tickMilestones.some((m) => m.type === "internationalCallUp") ||
        hasMilestone(record, "wonderkidStatus") ||
        tickMilestones.some((m) => m.type === "wonderkidStatus"))
    ) {
      becameContact = true;
      const clubName = clubs[currentClubId]?.name ?? "Unknown Club";
      const contact: Contact = {
        id: `contact_alumni_${record.id}`,
        name: `${player.firstName} ${player.lastName}`,
        type: "clubStaff",
        organization: clubName,
        relationship: 60,
        reliability: 55,
        knownPlayerIds: [],
        region: player.nationality ?? undefined,
        country: player.nationality ?? undefined,
      };
      contactPromotions.push({ alumniId: record.id, contact });

      newMessages.push({
        id: makeAlumniMessageId(rng),
        week,
        season,
        type: "event",
        title: `Alumni Graduated: ${player.firstName} ${player.lastName} is now a Contact`,
        body: `Your former placement ${player.firstName} ${player.lastName} has become a well-established professional at ${clubName}. They have joined your contact network and can provide insider information on players at their club.`,
        read: false,
        actionRequired: false,
        relatedId: player.id,
        relatedEntityType: "contact",
      });
    }

    // -----------------------------------------------------------------------
    // Generate inbox messages for every new milestone.
    // -----------------------------------------------------------------------
    for (const milestone of reconciledMilestones.newFacts) {
      const milestoneLabel: Record<AlumniMilestoneType, string> = {
        firstTeamDebut: "recorded their first tracked senior appearance",
        firstGoal: "recorded their first tracked senior goal",
        internationalCallUp: "received an international call-up",
        wonderkidStatus: "completed a standout young-player season",
        transfer: "has moved to a new club",
      };

      const message: InboxMessage = {
        id: makeAlumniMessageId(rng),
        week,
        season,
        type: "event",
        title: `Alumni Update: ${player.firstName} ${player.lastName} ${milestoneLabel[milestone.type]}`,
        body: milestone.description,
        read: false,
        actionRequired: false,
        relatedId: player.id,
        relatedEntityType: "player",
      };

      newMessages.push(message);
      newMilestones.push(milestone);
    }

    // Build the updated record (immutably).
    const updatedRecord: AlumniRecord = {
      ...record,
      currentClubId,
      milestones: reconciledMilestones.history,
      careerUpdates: reconciledUpdates.history,
      currentStatus: newStatus,
      becameContact,
    };

    updatedAlumni.push(updatedRecord);
  }

  return { updatedAlumni, newMilestones, newMessages, contactPromotions };
}

/**
 * Append or replace a season snapshot on an alumni record.
 *
 * If a snapshot for the given season already exists it is replaced in-place;
 * otherwise the new snapshot is appended.  The returned record is a new object
 * — the input is not mutated.
 */
export function addAlumniSnapshot(
  record: AlumniRecord,
  player: Player,
  season: number,
): AlumniRecord {
  const snapshot: CareerSnapshot = {
    season,
    clubId: player.clubId,
    currentAbility: player.currentAbility,
    position: player.position,
    age: player.age,
  };

  const existingIndex = record.careerSnapshots.findIndex((s) => s.season === season);

  const careerSnapshots =
    existingIndex >= 0
      ? [
          ...record.careerSnapshots.slice(0, existingIndex),
          snapshot,
          ...record.careerSnapshots.slice(existingIndex + 1),
        ]
      : [...record.careerSnapshots, snapshot];

  return { ...record, careerSnapshots };
}

/**
 * F12: Generate season summary stats for an alumni.
 *
 * Consolidates the same explicit fixture participation used by form, loans,
 * transfers, and season history. No second statistical career is invented.
 *
 * Returns a new record with the season stats appended (or replaced if a
 * summary for that season already exists).
 */
export function generateAlumniSeasonSummary(
  record: AlumniRecord,
  player: Player,
  season: number,
  fixtures: CanonicalFixtures,
  matchRatings: CanonicalRatings,
): AlumniRecord {
  if (season < record.placedSeason) return record;
  const seasonTotals = getSeasonPlayerTotals(season, fixtures, matchRatings).get(player.id);
  if (!seasonTotals || seasonTotals.appearances === 0) return record;
  let postPlacementMinutes = seasonTotals.datedMinutes;
  if (season === record.placedSeason && seasonTotals.earliestDatedWeek <= record.placedWeek) {
    // Most unsigned youths have never played a senior minute. Only recheck the
    // individual who already had appearances when we took responsibility for them.
    postPlacementMinutes = 0;
    for (const [fixtureId, rows] of Object.entries(matchRatings)) {
      const fixture = fixtures[fixtureId];
      const rating = rows[player.id];
      if (fixture?.played && fixture.id === fixtureId && fixture.season === season
        && fixture.week > record.placedWeek && rating?.fixtureId === fixtureId && rating.playerId === player.id
        && Number.isFinite(rating.minutesPlayed) && rating.minutesPlayed! > 0) {
        postPlacementMinutes += rating.minutesPlayed!;
      }
    }
  }

  const avgRating = seasonTotals.ratingTotal / seasonTotals.appearances;

  const stats: AlumniSeasonStats = {
    season,
    appearances: seasonTotals.appearances,
    ...(!seasonTotals.hasUndatedAppearance ? { minutesPlayed: seasonTotals.datedMinutes } : {}),
    ...(Number.isFinite(seasonTotals.earliestDatedWeek) ? { postPlacementMinutes } : {}),
    goals: seasonTotals.goals,
    assists: seasonTotals.assists,
    avgRating: Math.round(Math.max(1, Math.min(10, avgRating)) * 10) / 10,
    clubId: player.clubId,
    source: "canonicalCompetition",
  };

  // Replace existing season entry or append
  const existingIdx = record.seasonStats.findIndex((s) => s.season === season);
  const seasonStats =
    existingIdx >= 0
      ? [
          ...record.seasonStats.slice(0, existingIdx),
          stats,
          ...record.seasonStats.slice(existingIdx + 1),
        ]
      : [...record.seasonStats, stats];

  return { ...record, seasonStats };
}

/**
 * F12: Check if an alumni is eligible for contact promotion.
 *
 * Criteria: first team status + either international call-up or wonderkid
 * status milestone. Must not have already been promoted.
 */
export function isEligibleForContactPromotion(record: AlumniRecord): boolean {
  if (record.becameContact) return false;
  if (record.currentStatus !== "firstTeam" || !hasRecordedSeniorAppearance(record)) return false;

  return (
    record.milestones.some(
      (m) => (m.type === "internationalCallUp" || m.type === "wonderkidStatus") && isSourcedAlumniEvent(m),
    )
  );
}

/**
 * F12: Compute placement success rate for all alumni.
 *
 * Count alumni with evidence of senior minutes after placement.
 */
export function calculatePlacementSuccessRate(
  alumniRecords: AlumniRecord[],
): number {
  if (alumniRecords.length === 0) return 0;
  const successes = alumniRecords.filter(hasRecordedSeniorAppearance).length;
  return Math.round((successes / alumniRecords.length) * 100);
}

/**
 * Derive the scout's legacy score from all alumni records.
 *
 * Scoring formula:
 *   youthFound                  * 5
 *   firstTeamBreakthroughs      * 20
 *   internationalCapsFromFinds  * 50
 *   wonderkid milestones        * 100
 */
export function calculateLegacyScore(alumniRecords: AlumniRecord[]): LegacyScore {
  const youthFound = alumniRecords.length;

  const firstTeamBreakthroughs = alumniRecords.filter(hasRecordedSeniorAppearance).length;
  const internationalCapsFromFinds = alumniRecords.filter(record => hasMilestone(record, "internationalCallUp")).length;
  const wonderkidCount = alumniRecords.filter(record => hasMilestone(record, "wonderkidStatus")).length;

  const totalScore =
    youthFound * 5 +
    firstTeamBreakthroughs * 20 +
    internationalCapsFromFinds * 50 +
    wonderkidCount * 100;

  return {
    youthFound,
    firstTeamBreakthroughs,
    internationalCapsFromFinds,
    totalScore,
    // Extended fields — populated with defaults here; richer values are
    // computed and stored separately (e.g., in the HallOfFame screen).
    clubsWorkedAt: 0,
    countriesScouted: 0,
    careerHighTier: 0,
    totalSeasons: 0,
    bestDiscoveryName: "",
    bestDiscoveryPA: 0,
    scenariosCompleted: 0,
  };
}

/** Update the four alumni tallies while retaining the rest of the career. */
export function projectAlumniLegacyScore(stored: LegacyScore, alumniRecords?: AlumniRecord[]): LegacyScore {
  if (!alumniRecords) return stored;
  const { youthFound, firstTeamBreakthroughs, internationalCapsFromFinds, totalScore } = calculateLegacyScore(alumniRecords);
  return { ...stored, youthFound, firstTeamBreakthroughs, internationalCapsFromFinds, totalScore };
}

/**
 * Produce a summary of the scout's alumni pool.
 *
 * activeAlumni counts records whose player ID is still present in the players
 * map (i.e. has not retired / been removed).
 * highestCA is the maximum currentAbility across active alumni (0 if none).
 * milestoneCount is the sum of all milestones across every record.
 */
export function getAlumniSummary(
  alumniRecords: AlumniRecord[],
  players: Record<string, Player>,
): {
  totalPlaced: number;
  activeAlumni: number;
  highestCA: number;
  milestoneCount: number;
} {
  const totalPlaced = alumniRecords.length;

  let activeAlumni = 0;
  let highestCA = 0;
  let milestoneCount = 0;

  for (const record of alumniRecords) {
    const player = players[record.playerId];

    if (player) {
      activeAlumni += 1;
      if (player.currentAbility > highestCA) {
        highestCA = player.currentAbility;
      }
    }

    milestoneCount += record.milestones.filter(isSourcedAlumniEvent).length;
  }

  return { totalPlaced, activeAlumni, highestCA, milestoneCount };
}
