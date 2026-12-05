/**
 * Academy recruitment briefs turn a club's academy needs into time-limited,
 * auditable scouting work. The module is deliberately pure: callers own
 * persistence and all variation comes from the supplied seeded RNG.
 */

import { makeClubRoleDemand } from "../finance/clubRoleDemand";
import type { RNG } from "@/engine/rng";
import type {
  Club,
  ClubDecision,
  ConvictionLevel,
  PlacementReport,
  Player,
  PlayerMovementEvent,
  Position,
  RunManifest,
  ScoutReport,
  ScoutingCase,
  YouthRecruitmentBrief,
} from "@/engine/core/types";
import {
  captureRecruitmentDoctrineSnapshot,
  deriveAcademyBriefRecruitmentDoctrine,
} from "@/engine/world/recruitmentIdentity";

const DEFAULT_SEASON_LENGTH = 38;

const POSITION_TARGETS: Record<Position, number> = {
  GK: 2,
  CB: 4,
  LB: 2,
  RB: 2,
  CDM: 2,
  CM: 3,
  CAM: 2,
  LW: 2,
  RW: 2,
  ST: 3,
};

export type AcademyRecruitmentBriefStatus = YouthRecruitmentBrief["status"];
export type AcademyRecruitmentBriefPriority = "medium" | "high" | "critical";
export type AcademyRecruitmentBriefReason = "vacancy" | "thinDepth" | "succession";

/**
 * Persisted club request for a youth placement. `expiresWeek` is exclusive:
 * a brief issued in week 10 with an expiry in week 18 can be fulfilled through
 * week 17 and becomes unavailable at the start of week 18.
 */
export interface AcademyRecruitmentBrief extends YouthRecruitmentBrief {
  /** Convenience primary target; canonical persistence uses requiredPositions. */
  targetPosition: Position;
  priority: AcademyRecruitmentBriefPriority;
  reason: AcademyRecruitmentBriefReason;
  rationale: string;
  ageRange: [number, number];
  minimumReportQuality: number;
  minimumConviction: ConvictionLevel;
  /** Aliases retained for readable audit output. */
  issuedWeek: number;
  issuedSeason: number;
  fulfilledPlayerId?: string;
  fulfilledPlayerAge?: number;
  fulfilledScoutId?: string;
  fulfilledCaseId?: string;
  fulfilledReportId?: string;
  fulfilledPlacementReportId?: string;
  fulfilledDecisionId?: string;
  fulfilledMovementId?: string;
  fulfilledWeek?: number;
  fulfilledSeason?: number;
  expiredWeek?: number;
  expiredSeason?: number;
}

export interface AcademyRecruitmentBriefGenerationOptions {
  existingBriefs?: AcademyRecruitmentBrief[];
  /** Maximum concurrently active briefs for this club. Defaults to two. */
  maxActiveBriefs?: number;
  seasonLength?: number;
  runManifest?: Pick<RunManifest, "manifestVersion" | "contentDefinitionIds">;
}

export type AcademyBriefFulfillmentFailure =
  | "briefNotActive"
  | "briefExpired"
  | "caseNotPlaced"
  | "caseMismatch"
  | "reportMismatch"
  | "placementMismatch"
  | "decisionNotAccepted"
  | "positionMismatch"
  | "ageMismatch"
  | "missingCanonicalYouthSigning";

export interface AcademyBriefFulfillmentInput {
  brief: AcademyRecruitmentBrief;
  player: Player;
  /** Age at the placement date. Defaults to the player's current age. */
  playerAgeAtPlacement?: number;
  scoutingCase: ScoutingCase;
  report: ScoutReport;
  placementReport: PlacementReport;
  clubDecision: ClubDecision;
  movementHistory: PlayerMovementEvent[];
  currentWeek: number;
  currentSeason: number;
  seasonLength?: number;
}

export interface AcademyBriefFulfillmentResult {
  fulfilled: boolean;
  brief: AcademyRecruitmentBrief;
  movement?: PlayerMovementEvent;
  failures: AcademyBriefFulfillmentFailure[];
}

interface GameDate {
  week: number;
  season: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function gameDateIndex(date: GameDate, seasonLength: number): number {
  return date.season * seasonLength + date.week - 1;
}

function compareGameDates(left: GameDate, right: GameDate, seasonLength: number): number {
  return gameDateIndex(left, seasonLength) - gameDateIndex(right, seasonLength);
}

/** Add a number of game weeks while preserving the configured season length. */
export function addGameWeeks(
  week: number,
  season: number,
  weeksToAdd: number,
  seasonLength = DEFAULT_SEASON_LENGTH,
): GameDate {
  if (seasonLength <= 0) throw new RangeError("seasonLength must be positive");
  if (week < 1 || week > seasonLength) throw new RangeError("week is outside the season");
  if (weeksToAdd < 0) throw new RangeError("weeksToAdd must be non-negative");

  const zeroBasedWeek = week - 1 + weeksToAdd;
  return {
    week: zeroBasedWeek % seasonLength + 1,
    season: season + Math.floor(zeroBasedWeek / seasonLength),
  };
}

function activeAt(
  brief: AcademyRecruitmentBrief,
  week: number,
  season: number,
  seasonLength: number,
): boolean {
  return brief.status === "open" && compareGameDates(
    { week, season },
    { week: brief.expiresWeek, season: brief.expiresSeason },
    seasonLength,
  ) < 0;
}

function academyPlayers(club: Club, players: Record<string, Player>): Player[] {
  const rosterIds = new Set([...(club.academyPlayerIds ?? []), ...club.playerIds]);
  return [...rosterIds]
    .map((id) => players[id])
    .filter((player): player is Player => Boolean(
      player
      && player.age <= 20
      && (player.clubId === club.id || player.contractClubId === club.id),
    ));
}

function positionCoverage(players: Player[], position: Position): number {
  return players.reduce((coverage, player) => {
    if (player.position === position) return coverage + 1;
    if (player.secondaryPositions?.includes(position)) return coverage + 0.35;
    return coverage;
  }, 0);
}

/** Share the board's current roster test with live employer recommendations. */
export function hasAcademyPositionVacancy(club: Club, players: Record<string, Player>, position: Position) {
  return positionCoverage(academyPlayers(club, players), position) === 0;
}

function priorityForGap(coverage: number, target: number): AcademyRecruitmentBriefPriority {
  if (coverage === 0) return "critical";
  if ((target - coverage) / target >= 0.5) return "high";
  return "medium";
}

function reasonForGap(
  coverage: number,
  target: number,
  players: Player[],
  position: Position,
): AcademyRecruitmentBriefReason {
  if (coverage === 0) return "vacancy";
  const positionPlayers = players.filter(
    (player) => player.position === position || player.secondaryPositions?.includes(position),
  );
  if (positionPlayers.length > 0 && positionPlayers.every((player) => player.age >= 18)) {
    return "succession";
  }
  return coverage < target ? "thinDepth" : "succession";
}

function rationaleFor(
  position: Position,
  reason: AcademyRecruitmentBriefReason,
  coverage: number,
): string {
  if (reason === "vacancy") {
    return `The academy has no established ${position} prospect and needs a credible pathway option.`;
  }
  if (reason === "succession") {
    return `The current ${position} group is approaching senior football, leaving the next intake exposed.`;
  }
  return `The academy has only ${coverage.toFixed(1)} viable ${position} options and needs greater depth.`;
}

function briefDuration(priority: AcademyRecruitmentBriefPriority): number {
  if (priority === "critical") return 8;
  if (priority === "high") return 12;
  return 16;
}

function deterministicNonce(rng: RNG): string {
  return rng.nextInt(0, 0x7fffffff).toString(36).padStart(6, "0");
}

function weeklyWageBudgetForClub(
  club: Club,
  doctrine?: ReturnType<typeof deriveAcademyBriefRecruitmentDoctrine>,
): number {
  const reputationAllowance = club.reputation * 35;
  const academyAllowance = club.youthAcademyRating * 75;
  const evidenceModifier = doctrine?.minimumEvidenceQuality
    ? (doctrine.minimumEvidenceQuality - 60) * 8
    : 0;
  const patienceModifier = doctrine?.pathwayPatience
    ? (doctrine.pathwayPatience - 50) * 4
    : 0;
  return clamp(
    Math.round((reputationAllowance + academyAllowance + evidenceModifier + patienceModifier) / 100) * 100,
    500,
    5_000,
  );
}

/**
 * Generate briefs from observable academy roster gaps. The function never
 * reads player ability or potential, so club needs cannot leak hidden truth.
 */
export function generateAcademyRecruitmentBriefs(
  rng: RNG,
  club: Club,
  players: Record<string, Player>,
  week: number,
  season: number,
  options: AcademyRecruitmentBriefGenerationOptions = {},
): AcademyRecruitmentBrief[] {
  const seasonLength = options.seasonLength ?? DEFAULT_SEASON_LENGTH;
  const maxActiveBriefs = Math.max(0, options.maxActiveBriefs ?? 2);
  const existingBriefs = options.existingBriefs ?? [];
  const activeBriefs = existingBriefs.filter(
    (brief) => brief.clubId === club.id && activeAt(brief, week, season, seasonLength),
  );
  const slotsAvailable = Math.max(0, maxActiveBriefs - activeBriefs.length);
  if (slotsAvailable === 0) return [];

  const occupiedPositions = new Set(activeBriefs.map((brief) => brief.targetPosition));
  const youthPlayers = academyPlayers(club, players);
  const rankedGaps = (Object.keys(POSITION_TARGETS) as Position[])
    .filter((position) => !occupiedPositions.has(position))
    .map((position) => {
      const target = POSITION_TARGETS[position];
      const coverage = positionCoverage(youthPlayers, position);
      const normalizedGap = Math.max(0, target - coverage) / target;
      return {
        position,
        target,
        coverage,
        normalizedGap,
        // Seeded tie-breaker creates world variation without changing need severity.
        tieBreaker: rng.next(),
      };
    })
    .filter((gap) => gap.normalizedGap > 0)
    .sort((left, right) =>
      right.normalizedGap - left.normalizedGap
      || right.tieBreaker - left.tieBreaker
      || left.position.localeCompare(right.position),
    )
    .slice(0, slotsAvailable);

  const doctrine = deriveAcademyBriefRecruitmentDoctrine({
    club,
    season,
    runManifest: options.runManifest,
  });
  const ageRange = doctrine.academyIntakeAgeRange;
  const minimumReportQuality = Math.min(76, doctrine.minimumEvidenceQuality);
  const minimumConviction: ConvictionLevel = minimumReportQuality >= 68
    ? "strongRecommend"
    : "recommend";
  const recruitmentSnapshot = captureRecruitmentDoctrineSnapshot({
    doctrine,
    capturedWeek: week,
    capturedSeason: season,
  });

  return rankedGaps.map((gap) => {
    const priority = priorityForGap(gap.coverage, gap.target);
    const reason = reasonForGap(gap.coverage, gap.target, youthPlayers, gap.position);
    const expiry = addGameWeeks(
      week,
      season,
      briefDuration(priority),
      seasonLength,
    );
    return {
      id: `academy_brief_${club.id}_s${season}w${week}_${gap.position}_${deterministicNonce(rng)}`,
      clubId: club.id,
      type: "academyPlacement",
      roleDemand: makeClubRoleDemand(club,gap.position,{season,week},expiry),
      createdWeek: week,
      createdSeason: season,
      requiredPositions: [gap.position],
      targetPosition: gap.position,
      priority,
      reason,
      rationale: rationaleFor(gap.position, reason, gap.coverage),
      ageRange,
      developmentPriority: doctrine.seasonalObjective,
      maxAge: ageRange[1],
      riskTolerance: doctrine.riskTolerance,
      weeklyWageBudget: weeklyWageBudgetForClub(club, doctrine),
      competitionPressure: clamp(
        Math.round(
          club.reputation * 0.45
          + doctrine.tacticalRoleRigidity * 0.18
          + doctrine.sellingPressure * 0.12
          + rng.nextInt(5, 35),
        ),
        0,
        100,
      ),
      minimumReportQuality,
      minimumConviction,
      issuedWeek: week,
      issuedSeason: season,
      recruitmentSnapshot,
      expiresWeek: expiry.week,
      expiresSeason: expiry.season,
      status: "open",
    };
  });
}

/** Expire all due active briefs without mutating the input collection. */
export function expireAcademyRecruitmentBriefs(
  briefs: AcademyRecruitmentBrief[],
  currentWeek: number,
  currentSeason: number,
  seasonLength = DEFAULT_SEASON_LENGTH,
): { briefs: AcademyRecruitmentBrief[]; expiredIds: string[] } {
  const expiredIds: string[] = [];
  const updated = briefs.map((brief) => {
    if (brief.status !== "open") return brief;
    const due = compareGameDates(
      { week: currentWeek, season: currentSeason },
      { week: brief.expiresWeek, season: brief.expiresSeason },
      seasonLength,
    ) >= 0;
    if (!due) return brief;
    expiredIds.push(brief.id);
    return {
      ...brief,
      status: "expired" as const,
      expiredWeek: currentWeek,
      expiredSeason: currentSeason,
    };
  });
  return { briefs: updated, expiredIds };
}

function isPositionMatch(player: Player, position: Position): boolean {
  return player.position === position || player.secondaryPositions?.includes(position) === true;
}

/**
 * Upgrade the broad persisted youth-brief shape into the strict causal shape
 * used by placement settlement. New briefs already carry these fields; this
 * fallback keeps older saves and authored test fixtures valid without running
 * a competing fulfillment system.
 */
export function normalizeAcademyRecruitmentBrief(
  brief: YouthRecruitmentBrief,
  player?: Pick<Player, "position" | "age">,
): AcademyRecruitmentBrief {
  const existing = brief as YouthRecruitmentBrief & Partial<AcademyRecruitmentBrief>;
  const targetPosition = brief.requiredPositions[0]
    ?? existing.targetPosition
    ?? player?.position
    ?? "CM";
  const maxAge = Number.isFinite(brief.maxAge)
    ? Math.max(14, Math.round(brief.maxAge))
    : Math.max(14, player?.age ?? 18);
  const minimumAge = Array.isArray(existing.ageRange)
    && Number.isFinite(existing.ageRange[0])
    ? Math.max(14, Math.min(maxAge, Math.round(existing.ageRange[0])))
    : 14;

  return {
    ...brief,
    targetPosition,
    priority: existing.priority
      ?? (brief.competitionPressure >= 70
        ? "critical"
        : brief.competitionPressure >= 45
          ? "high"
          : "medium"),
    reason: existing.reason ?? "thinDepth",
    rationale: existing.rationale
      ?? `The academy needs a credible ${targetPosition} pathway option.`,
    ageRange: [minimumAge, maxAge],
    minimumReportQuality: Number.isFinite(existing.minimumReportQuality)
      ? Math.max(0, Math.min(100, Math.round(existing.minimumReportQuality ?? 0)))
      : 0,
    minimumConviction: existing.minimumConviction ?? "note",
    issuedWeek: existing.issuedWeek ?? brief.createdWeek,
    issuedSeason: existing.issuedSeason ?? brief.createdSeason,
  };
}

function movementWithinBrief(
  movement: PlayerMovementEvent,
  brief: AcademyRecruitmentBrief,
  placementReport: PlacementReport,
  current: GameDate,
  seasonLength: number,
): boolean {
  const movementDate = { week: movement.week, season: movement.season };
  const earliestDate = compareGameDates(
    { week: brief.issuedWeek, season: brief.issuedSeason },
    { week: placementReport.week, season: placementReport.season },
    seasonLength,
  ) >= 0
    ? { week: brief.issuedWeek, season: brief.issuedSeason }
    : { week: placementReport.week, season: placementReport.season };
  return compareGameDates(movementDate, earliestDate, seasonLength) >= 0
    && compareGameDates(
      movementDate,
      { week: brief.expiresWeek, season: brief.expiresSeason },
      seasonLength,
    ) < 0
    && compareGameDates(movementDate, current, seasonLength) <= 0;
}

/**
 * Fulfil a brief only when the authored report, accepted club decision, placed
 * case, and authoritative youth-signing movement all describe the same event.
 */
export function fulfillAcademyRecruitmentBrief(
  input: AcademyBriefFulfillmentInput,
): AcademyBriefFulfillmentResult {
  const seasonLength = input.seasonLength ?? DEFAULT_SEASON_LENGTH;
  const { player, scoutingCase, report, placementReport, clubDecision } = input;
  const brief = normalizeAcademyRecruitmentBrief(input.brief, player);
  if (brief.status === "fulfilled") {
    return { fulfilled: true, brief, failures: [] };
  }
  if (brief.status !== "open") {
    return { fulfilled: false, brief, failures: ["briefNotActive"] };
  }

  const failures: AcademyBriefFulfillmentFailure[] = [];
  const playerAge = input.playerAgeAtPlacement ?? player.age;

  if (scoutingCase.status !== "placed") failures.push("caseNotPlaced");
  if (
    report.caseId !== scoutingCase.id
    || report.playerId !== scoutingCase.playerId
    || report.scoutId !== scoutingCase.scoutId
    || !scoutingCase.reportIds.includes(report.id)
  ) failures.push("caseMismatch");
  if (
    placementReport.caseId !== scoutingCase.id
    || placementReport.reportId !== report.id
    || placementReport.scoutId !== report.scoutId
    || !scoutingCase.placementReportIds.includes(placementReport.id)
  ) failures.push("reportMismatch");
  if (
    placementReport.targetClubId !== brief.clubId
    || placementReport.clubResponse !== "accepted"
  ) failures.push("placementMismatch");
  if (
    clubDecision.outcome !== "accepted"
    || clubDecision.caseId !== scoutingCase.id
    || clubDecision.reportId !== report.id
    || clubDecision.clubId !== brief.clubId
    || clubDecision.placementReportId !== placementReport.id
    || placementReport.decisionId !== clubDecision.id
    || !scoutingCase.decisionIds.includes(clubDecision.id)
  ) failures.push("decisionNotAccepted");
  if (!isPositionMatch(player, brief.targetPosition)) failures.push("positionMismatch");
  if (playerAge < brief.ageRange[0] || playerAge > brief.ageRange[1]) {
    failures.push("ageMismatch");
  }
  // Quality, conviction, wage credibility, and disclosed risk are evaluated
  // by the canonical club decision. Once that decision is accepted, this
  // function verifies the causal chain only; a second hidden veto here would
  // let the same club both accept and reject the same report.

  const movement = input.movementHistory
    .filter((candidate) =>
      candidate.playerId === player.id
      && candidate.type === "youthSigning"
      && candidate.toClubId === brief.clubId
      && movementWithinBrief(
        candidate,
        brief,
        placementReport,
        { week: input.currentWeek, season: input.currentSeason },
        seasonLength,
      ),
    )
    .sort((left, right) =>
      compareGameDates(
        { week: left.week, season: left.season },
        { week: right.week, season: right.season },
        seasonLength,
      ) || left.id.localeCompare(right.id),
    )[0];

  if (!movement) {
    const expired = compareGameDates(
      { week: input.currentWeek, season: input.currentSeason },
      { week: brief.expiresWeek, season: brief.expiresSeason },
      seasonLength,
    ) >= 0;
    failures.push(expired ? "briefExpired" : "missingCanonicalYouthSigning");
  }

  if (failures.length > 0 || !movement) {
    return { fulfilled: false, brief, failures };
  }

  return {
    fulfilled: true,
    movement,
    failures: [],
    brief: {
      ...brief,
      status: "fulfilled",
      fulfilledPlayerId: player.id,
      fulfilledPlayerAge: playerAge,
      fulfilledScoutId: report.scoutId,
      fulfilledCaseId: scoutingCase.id,
      fulfilledReportId: report.id,
      fulfilledPlacementReportId: placementReport.id,
      fulfilledDecisionId: clubDecision.id,
      fulfilledMovementId: movement.id,
      fulfilledWeek: movement.week,
      fulfilledSeason: movement.season,
      assignedCaseId: scoutingCase.id,
      fulfilledByPlayerId: player.id,
    },
  };
}
