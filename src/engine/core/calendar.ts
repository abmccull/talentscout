/**
 * Calendar system — weekly schedule management, activity validation, and
 * end-of-week result processing.
 *
 * The week is modelled as 7 day-slots (Monday through Sunday). Each activity
 * has a slot cost; multiple activities can share the same week but a single
 * day-slot can only hold one activity.
 *
 * All functions are pure: no side effects, no mutation.
 */

import type {
  Scout,
  Contact,
  Fixture,
  WeekSchedule,
  Activity,
  ActivityType,
  ScoutSkill,
  ScoutAttribute,
  Specialization,
  SubRegion,
  Observation,
  UnsignedYouth,
  Player,
  LoanDeal,
  LoanRecommendation,
  TransferWindowState,
  AbilityReading,
  TargetOption,
  TournamentEvent,
  ScoutReport,
  GameState,
} from "@/engine/core/types";
import { RNG } from "@/engine/rng";
import { matchesBookedTravel } from "@/engine/world/travel";
import {
  rollActivityQuality,
  type ActivityQualityResult,
} from "@/engine/core/activityQuality";
import { calculateAccumulation } from "@/engine/insight/insight";
import { getTournamentActivities } from "@/engine/youth/tournaments";
import {
  getActiveProfessionalCaseOpportunities,
  prioritizeProfessionalCaseTargets,
} from "@/engine/youth/professionalCaseOpportunities";
import {
  getUnlockedPerks,
  resolveScoutPerkModifiers,
} from "@/engine/specializations/perks";
import { applyScoutSkillXp } from "@/engine/scout/progression";
import { indexLatestPlayerReports } from "@/engine/reports/reportAccountability";

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

export interface WeekProcessingResult {
  /** True only when the whole calendar block for the pending booking ran. */
  bookedTravelExecuted?: boolean;
  /** Net fatigue change for the week (can be negative — rest reduces fatigue) */
  fatigueChange: number;
  /** XP gains per scout skill from activities performed */
  skillXpGained: Partial<Record<ScoutSkill, number>>;
  /** XP gains per scout attribute from activities performed */
  attributeXpGained: Partial<Record<ScoutAttribute, number>>;
  /** Fixture IDs where the scout attended a match */
  matchesAttended: string[];
  /** Report draft IDs that were submitted this week */
  reportsWritten: string[];
  /** Contact IDs of meetings held */
  meetingsHeld: string[];
  /**
   * NPC report IDs that were reviewed this week.
   * Reviewing an NPC report gives +1 familiarity with the report's country
   * (applied by the store/caller via countryReputations).
   */
  npcReportsReviewed: string[];
  /**
   * Whether a manager meeting was executed this week.
   * The caller (store/game loop) should call processManagerMeeting() when true.
   */
  managerMeetingExecuted: boolean;
  /**
   * Whether a board presentation activity was executed this week (tier 5).
   * The caller should apply a reputation boost if the scout is tier 5.
   */
  boardPresentationExecuted: boolean;
  /** Number of academy visit activities executed this week */
  academyVisitsExecuted: number;
  /** Number of youth tournament activities executed this week */
  youthTournamentsExecuted: number;
  /** Number of training visit activities executed this week */
  trainingVisitsExecuted: number;
  /** Number of video analysis sessions executed this week */
  videoSessionsExecuted: number;

  // --- First-team exclusive ---

  /** Number of reserve match observations this week */
  reserveMatchesExecuted: number;
  /** Number of scouting missions completed */
  scoutingMissionsExecuted: number;
  /** Number of opposition analysis sessions */
  oppositionAnalysesExecuted: number;
  /** Number of agent showcase events attended */
  agentShowcasesExecuted: number;
  /** Number of trial matches observed */
  trialMatchesExecuted: number;
  /** Number of contract negotiation assists */
  contractNegotiationsExecuted: number;

  // --- Data-exclusive ---

  /** Number of database queries run */
  databaseQueriesExecuted: number;
  /** Number of deep video analysis sessions */
  deepVideoAnalysesExecuted: number;
  /** Number of stats briefings reviewed */
  statsBriefingsExecuted: number;
  /** Number of data conferences attended */
  dataConferencesExecuted: number;
  /** Number of algorithm calibration sessions */
  algorithmCalibrationsExecuted: number;
  /** Number of market inefficiency scans */
  marketInefficienciesExecuted: number;
  /** Number of analytics team meetings held */
  analyticsTeamMeetingsExecuted: number;

  // --- Youth-exclusive ---

  /** Number of placement reports written this week */
  writePlacementReportsExecuted: number;
  /** Number of school matches observed this week */
  schoolMatchesExecuted: number;
  /** Number of grassroots tournaments attended this week */
  grassrootsTournamentsExecuted: number;
  /** Number of street football sessions observed this week */
  streetFootballExecuted: number;
  /** Number of academy trial days attended this week */
  academyTrialDaysExecuted: number;
  /** Number of youth festivals attended this week */
  youthFestivalsExecuted: number;
  /** Number of follow-up sessions conducted this week */
  followUpSessionsExecuted: number;
  /** Number of parent/coach meetings held this week */
  parentCoachMeetingsExecuted: number;
  /** Number of agency showcases hosted this week */
  agencyShowcasesExecuted: number;

  // --- Free agent ---

  /** Number of free agent outreach sessions this week */
  freeAgentOutreachExecuted: number;

  // --- Loan ---

  /** Number of loan monitoring reports submitted this week */
  loanMonitoringExecuted: number;
  /** Number of loan recommendations made this week */
  loanRecommendationsExecuted: number;

  /** Total Insight Points earned from all activities performed this week */
  insightPointsEarned: number;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Slot cost per activity type */
export const ACTIVITY_SLOT_COSTS: Record<ActivityType, number> = {
  attendMatch:        2,
  watchVideo:         1,
  writeReport:        1,
  networkMeeting:     1,
  trainingVisit:      2,
  travel:             1, // up to 2 — set on the Activity itself for long-haul
  placementCheck:     1,
  study:              1,
  rest:               1, // rest occupies a day but reduces fatigue
  academyVisit:       2,
  youthTournament:    2,
  reviewNPCReport:    1,
  managerMeeting:     1,
  boardPresentation:  2,
  assignTerritory:    1,
  internationalTravel:2,
  schoolMatch:        2,
  grassrootsTournament:3,
  streetFootball:     1,
  academyTrialDay:    2,
  youthFestival:      3,
  followUpSession:    1,
  parentCoachMeeting: 1,
  writePlacementReport:1,
  agencyShowcase:     3,
  // First-team exclusive
  reserveMatch:       2,
  scoutingMission:    3,
  oppositionAnalysis: 2,
  agentShowcase:      2,
  trialMatch:         2,
  contractNegotiation:1,
  // Data-exclusive
  databaseQuery:      1,
  deepVideoAnalysis:  2,
  statsBriefing:      1,
  dataConference:     3,
  algorithmCalibration:1,
  marketInefficiency: 1,
  analyticsTeamMeeting:1,
  // Free agent activities
  freeAgentOutreach:  2,
  // Loan activities
  loanMonitoring:     1,
  loanRecommendation: 2,
};

/** Passive fatigue recovery per empty (unscheduled) day */
export const EMPTY_DAY_FATIGUE_RECOVERY = -5;

/** Fatigue cost per activity type */
export const ACTIVITY_FATIGUE_COSTS: Record<ActivityType, number> = {
  attendMatch:        10,
  watchVideo:         5,
  writeReport:        5,
  networkMeeting:     3,
  trainingVisit:      8,
  travel:             6, // per travel block
  placementCheck:     3,
  study:              3,
  rest:               -15, // rest reduces fatigue
  academyVisit:       8,
  youthTournament:    12,
  reviewNPCReport:    3,
  managerMeeting:     4,
  boardPresentation:  8,
  assignTerritory:    2,
  internationalTravel:10,
  schoolMatch:        8,
  grassrootsTournament:12,
  streetFootball:     4,
  academyTrialDay:    10,
  youthFestival:      14,
  followUpSession:    5,
  parentCoachMeeting: 3,
  writePlacementReport:4,
  agencyShowcase:     16,
  // First-team exclusive
  reserveMatch:       8,
  scoutingMission:    12,
  oppositionAnalysis: 6,
  agentShowcase:      5,
  trialMatch:         10,
  contractNegotiation:4,
  // Data-exclusive
  databaseQuery:      3,
  deepVideoAnalysis:  6,
  statsBriefing:      3,
  dataConference:     8,
  algorithmCalibration:4,
  marketInefficiency: 3,
  analyticsTeamMeeting:3,
  // Free agent activities
  freeAgentOutreach:  10,
  // Loan activities
  loanMonitoring:     5,
  loanRecommendation: 15,
};

/** Skills that each activity type directly develops */
export const ACTIVITY_SKILL_XP: Partial<Record<ActivityType, Partial<Record<ScoutSkill, number>>>> = {
  attendMatch:    { technicalEye: 3, physicalAssessment: 2, tacticalUnderstanding: 2, playerJudgment: 2 },
  watchVideo:     { technicalEye: 2, tacticalUnderstanding: 3, dataLiteracy: 1, playerJudgment: 1 },
  writeReport:    { dataLiteracy: 3, playerJudgment: 1, potentialAssessment: 1 },
  networkMeeting: { psychologicalRead: 2 },
  trainingVisit:  { physicalAssessment: 3, psychologicalRead: 2, playerJudgment: 1 },
  academyVisit:   { technicalEye: 2, physicalAssessment: 2, dataLiteracy: 1, potentialAssessment: 2 },
  youthTournament:{ technicalEye: 3, physicalAssessment: 2, tacticalUnderstanding: 1, potentialAssessment: 3 },
  study:          { dataLiteracy: 4, tacticalUnderstanding: 2, potentialAssessment: 1 },
  schoolMatch:        { technicalEye: 2, physicalAssessment: 1 },
  grassrootsTournament: { technicalEye: 2, physicalAssessment: 2 },
  streetFootball:     { technicalEye: 3, psychologicalRead: 1 },
  academyTrialDay:    { technicalEye: 2, physicalAssessment: 2 },
  youthFestival:      { technicalEye: 3, physicalAssessment: 2 },
  followUpSession:    { technicalEye: 3, psychologicalRead: 2 },
  parentCoachMeeting: { psychologicalRead: 3 },
  writePlacementReport: { dataLiteracy: 3 },
  agencyShowcase:      { technicalEye: 3, physicalAssessment: 3, potentialAssessment: 3, psychologicalRead: 1 },
  // First-team exclusive
  reserveMatch:        { technicalEye: 2, physicalAssessment: 2, playerJudgment: 3 },
  scoutingMission:     { technicalEye: 2, tacticalUnderstanding: 3, playerJudgment: 2, physicalAssessment: 1 },
  oppositionAnalysis:  { tacticalUnderstanding: 4, playerJudgment: 2 },
  agentShowcase:       { playerJudgment: 3, psychologicalRead: 2 },
  trialMatch:          { technicalEye: 2, physicalAssessment: 2, tacticalUnderstanding: 2, playerJudgment: 3 },
  contractNegotiation: { psychologicalRead: 2 },
  // Data-exclusive
  databaseQuery:       { dataLiteracy: 4 },
  deepVideoAnalysis:   { technicalEye: 2, tacticalUnderstanding: 2, dataLiteracy: 3 },
  statsBriefing:       { dataLiteracy: 3, playerJudgment: 1 },
  dataConference:      { dataLiteracy: 4, tacticalUnderstanding: 2 },
  algorithmCalibration:{ dataLiteracy: 5 },
  marketInefficiency:  { dataLiteracy: 3, playerJudgment: 2 },
  analyticsTeamMeeting:{ dataLiteracy: 2, psychologicalRead: 1 },
  // Free agent activities
  freeAgentOutreach:   { playerJudgment: 3, psychologicalRead: 2, technicalEye: 1 },
  // Loan activities
  loanMonitoring:      { playerJudgment: 2, dataLiteracy: 1 },
  loanRecommendation:  { playerJudgment: 3, dataLiteracy: 2, tacticalUnderstanding: 1 },
};

/** Scout attributes that each activity type develops */
export const ACTIVITY_ATTRIBUTE_XP: Partial<Record<ActivityType, Partial<Record<ScoutAttribute, number>>>> = {
  attendMatch:    { memory: 2, endurance: 1 },
  watchVideo:     { memory: 3 },
  writeReport:    { memory: 2, intuition: 1 },
  networkMeeting: { networking: 3, persuasion: 2 },
  trainingVisit:  { memory: 2, endurance: 1 },
  academyVisit:   { intuition: 2, memory: 1 },
  youthTournament:{ intuition: 3, endurance: 2 },
  travel:         { adaptability: 2 },
  study:          { memory: 3, intuition: 1 },
  schoolMatch:        { intuition: 2, adaptability: 1 },
  grassrootsTournament: { intuition: 2, endurance: 1, networking: 1 },
  streetFootball:     { intuition: 3, adaptability: 2 },
  academyTrialDay:    { networking: 2, intuition: 1 },
  youthFestival:      { intuition: 2, endurance: 2, networking: 1 },
  followUpSession:    { intuition: 3, memory: 2 },
  parentCoachMeeting: { persuasion: 3, networking: 2 },
  writePlacementReport: { persuasion: 2, memory: 1 },
  agencyShowcase:      { intuition: 3, endurance: 2, networking: 2 },
  // First-team exclusive
  reserveMatch:        { memory: 2, endurance: 1 },
  scoutingMission:     { endurance: 3, adaptability: 2, networking: 1 },
  oppositionAnalysis:  { memory: 3 },
  agentShowcase:       { networking: 3, persuasion: 2 },
  trialMatch:          { memory: 2, intuition: 2 },
  contractNegotiation: { persuasion: 4, networking: 2 },
  // Data-exclusive
  databaseQuery:       { memory: 2 },
  deepVideoAnalysis:   { memory: 3, intuition: 1 },
  statsBriefing:       { memory: 2 },
  dataConference:      { networking: 3, memory: 2 },
  algorithmCalibration:{ memory: 3, intuition: 2 },
  marketInefficiency:  { intuition: 3, memory: 1 },
  analyticsTeamMeeting:{ networking: 1, persuasion: 1 },
  // Free agent activities
  freeAgentOutreach:   { networking: 2, persuasion: 2, intuition: 1 },
  // Loan activities
  loanMonitoring:      { memory: 2, networking: 1 },
  loanRecommendation:  { persuasion: 2, memory: 1, intuition: 1 },
};

const TOTAL_WEEK_SLOTS = 7;
const MAX_FATIGUE = 100;
export const FORCED_REST_FATIGUE_THRESHOLD = 85;
const ACCURACY_PENALTY_FATIGUE_THRESHOLD = 70;
export const CONSECUTIVE_REST_WEEKS_METRIC = "calendar:consecutive-rest-weeks";
export const REFRESHED_XP_MULTIPLIER = 1.1;

const REPETITION_XP_MULTIPLIERS = [1, 0.75, 0.5] as const;
const REPETITION_XP_FLOOR = 0.35;

export interface WeekActivityXpOptions {
  /** Quality multiplier resolved for each stable scheduled activity instance. */
  qualityMultiplierByInstance?: ReadonlyMap<string, number>;
  /** Two complete recovery weeks grant a modest learning bonus. */
  refreshed?: boolean;
}

export interface ScheduledActivityInstance {
  /** Stable key for this scheduled instance (instanceId-backed or legacy chunk key). */
  key: string;
  /** Activity payload for this instance. */
  activity: Activity;
  /** First day index this instance occupies. */
  dayIndex: number;
  /** Every day-slot index occupied by this instance. */
  slotIndexes: number[];
}

function activityBaseKey(activity: Activity): string {
  return `${activity.type}|${activity.targetId ?? ""}|${activity.description}|${activity.slots}`;
}

function isLegacyEquivalent(a: Activity | null, b: Activity | null): boolean {
  if (a === null || b === null) return false;
  if (a.instanceId || b.instanceId) return false;
  return (
    a.type === b.type &&
    a.targetId === b.targetId &&
    a.description === b.description &&
    a.slots === b.slots
  );
}

function getLegacyChunkKey(
  activities: (Activity | null)[],
  dayIndex: number,
  activity: Activity,
): { key: string; start: number; endExclusive: number } {
  let runStart = dayIndex;
  while (runStart > 0 && isLegacyEquivalent(activities[runStart - 1], activity)) {
    runStart--;
  }

  const chunkSize = Math.max(1, activity.slots);
  const chunkIndex = Math.floor((dayIndex - runStart) / chunkSize);
  const chunkStart = runStart + chunkIndex * chunkSize;
  const chunkEndExclusive = Math.min(TOTAL_WEEK_SLOTS, chunkStart + chunkSize);
  const key = `legacy:${activityBaseKey(activity)}:${chunkStart}`;
  return { key, start: chunkStart, endExclusive: chunkEndExclusive };
}

function getActivityInstanceKey(
  activities: (Activity | null)[],
  dayIndex: number,
  activity: Activity,
): string {
  if (activity.instanceId) return `id:${activity.instanceId}`;
  return getLegacyChunkKey(activities, dayIndex, activity).key;
}

function allocateInstanceId(
  schedule: WeekSchedule,
  activity: Activity,
  dayIndex: number,
): string {
  const existingIds = new Set(
    schedule.activities
      .map((a) => a?.instanceId)
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  );
  const base = `${activity.type}-s${schedule.season}-w${schedule.week}-d${dayIndex}`;
  let candidate = base;
  let suffix = 1;
  while (existingIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix++;
  }
  return candidate;
}

/**
 * Returns unique scheduled activity instances for this week.
 * Multi-slot blocks are emitted once with all occupied day indexes.
 */
export function getScheduledActivityInstances(
  schedule: WeekSchedule,
): ScheduledActivityInstance[] {
  const byKey = new Map<string, ScheduledActivityInstance>();

  for (let dayIndex = 0; dayIndex < TOTAL_WEEK_SLOTS; dayIndex++) {
    const activity = schedule.activities[dayIndex];
    if (!activity) continue;

    const key = getActivityInstanceKey(schedule.activities, dayIndex, activity);
    const existing = byKey.get(key);
    if (existing) {
      existing.slotIndexes.push(dayIndex);
      continue;
    }

    byKey.set(key, {
      key,
      activity,
      dayIndex,
      slotIndexes: [dayIndex],
    });
  }

  return [...byKey.values()].sort((a, b) => a.dayIndex - b.dayIndex);
}

function activityRepetitionKey(activity: Activity): string {
  return [
    activity.type,
    activity.targetId ?? "untargeted",
    activity.destinationClubId ?? "no-destination",
    activity.briefId ?? "no-brief",
  ].join("|");
}

/**
 * Repeating the same one-day task remains useful, but each repeat teaches less.
 * Distinct targets and briefs keep their full value so normal casework is not
 * punished for sharing an activity type.
 */
export function getActivityRepetitionXpMultiplier(repetitionIndex: number): number {
  return REPETITION_XP_MULTIPLIERS[repetitionIndex] ?? REPETITION_XP_FLOOR;
}

/** Resolve XP per scheduled instance before combining skill totals. */
export function resolveWeekActivityXp(
  schedule: WeekSchedule,
  scout: Scout,
  options: WeekActivityXpOptions = {},
): Pick<WeekProcessingResult, "skillXpGained" | "attributeXpGained"> {
  const skillTotals: Partial<Record<ScoutSkill, number>> = {};
  const attributeTotals: Partial<Record<ScoutAttribute, number>> = {};
  const repetitionCounts = new Map<string, number>();
  const fatigueMultiplier = scout.fatigue >= ACCURACY_PENALTY_FATIGUE_THRESHOLD
    ? 0.7
    : 1;
  const refreshedMultiplier = options.refreshed ? REFRESHED_XP_MULTIPLIER : 1;

  for (const instance of getScheduledActivityInstances(schedule)) {
    const { activity } = instance;
    const skillXp = ACTIVITY_SKILL_XP[activity.type];
    const attributeXp = ACTIVITY_ATTRIBUTE_XP[activity.type];
    if (!skillXp && !attributeXp) continue;

    let repetitionMultiplier = 1;
    if (activity.slots === 1) {
      const repetitionKey = activityRepetitionKey(activity);
      const repetitionIndex = repetitionCounts.get(repetitionKey) ?? 0;
      repetitionCounts.set(repetitionKey, repetitionIndex + 1);
      repetitionMultiplier = getActivityRepetitionXpMultiplier(repetitionIndex);
    }

    const qualityMultiplier = Math.max(
      0,
      options.qualityMultiplierByInstance?.get(instance.key) ?? 1,
    );
    const totalMultiplier = qualityMultiplier
      * repetitionMultiplier
      * fatigueMultiplier
      * refreshedMultiplier;

    if (skillXp) {
      for (const [skill, xp] of Object.entries(skillXp) as [ScoutSkill, number][]) {
        skillTotals[skill] = (skillTotals[skill] ?? 0) + xp * totalMultiplier;
      }
    }
    if (attributeXp) {
      for (const [attribute, xp] of Object.entries(attributeXp) as [ScoutAttribute, number][]) {
        attributeTotals[attribute] = (attributeTotals[attribute] ?? 0) + xp * totalMultiplier;
      }
    }
  }

  const skillXpGained = Object.fromEntries(
    Object.entries(skillTotals).map(([skill, xp]) => [skill, Math.round(xp ?? 0)]),
  ) as Partial<Record<ScoutSkill, number>>;
  const attributeXpGained = Object.fromEntries(
    Object.entries(attributeTotals).map(([attribute, xp]) => [attribute, Math.round(xp ?? 0)]),
  ) as Partial<Record<ScoutAttribute, number>>;

  return { skillXpGained, attributeXpGained };
}

/** Cap tired work at a good outcome while keeping the roll deterministic. */
export function capActivityQualityForFatigue(
  result: ActivityQualityResult,
  fatigue: number,
): ActivityQualityResult {
  if (
    fatigue < ACCURACY_PENALTY_FATIGUE_THRESHOLD
    || result.multiplier <= 1
  ) {
    return result;
  }
  return {
    ...result,
    tier: "good",
    multiplier: 1,
    discoveryModifier: Math.min(0, result.discoveryModifier),
    narrative: "Fatigue limited the session to a solid standard; the sharper details did not hold up.",
  };
}

export function isForcedRestRequired(fatigue: number): boolean {
  return fatigue >= FORCED_REST_FATIGUE_THRESHOLD;
}

/** An existing pitch can receive its first audience without replacing its target or day. */
export function isPlacementAudienceEdit(booked: Activity | null | undefined, choice: Activity): booked is Activity {
  return booked?.type === "writePlacementReport" && choice.type === booked.type
    && booked.instanceId !== undefined && choice.instanceId === booked.instanceId
    && choice.targetId === booked.targetId && !booked.destinationClubId && !!choice.destinationClubId;
}

/** Placement authority used by every player-facing scheduling action. */
export function canScheduleActivity(
  schedule: WeekSchedule,
  activity: Activity,
  dayIndex: number,
  scout: Pick<Scout, "fatigue">,
): boolean {
  if (isForcedRestRequired(scout.fatigue) && activity.type !== "rest") {
    return false;
  }
  return canAddActivity(schedule, activity, dayIndex);
}

/**
 * Fail closed at simulation time so stale saves or late fatigue changes cannot
 * execute work during a mandatory recovery week.
 */
export function enforceForcedRestSchedule(
  schedule: WeekSchedule,
  fatigue: number,
): WeekSchedule {
  if (!isForcedRestRequired(fatigue)) return schedule;
  if (
    !schedule.completed
    && schedule.activities.length === TOTAL_WEEK_SLOTS
    && schedule.activities.every((activity) => activity?.type === "rest")
  ) {
    return schedule;
  }
  return {
    ...schedule,
    completed: false,
    activities: Array.from({ length: TOTAL_WEEK_SLOTS }, (_, dayIndex) => ({
      instanceId: `forced-rest-s${schedule.season}-w${schedule.week}-d${dayIndex}`,
      type: "rest" as const,
      slots: 1,
      description: "Mandatory recovery day",
    })),
  };
}

export function readConsecutiveRestWeeks(
  metrics: Record<string, number> | undefined,
): number {
  const value = metrics?.[CONSECUTIVE_REST_WEEKS_METRIC] ?? 0;
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Empty weeks and rest-only weeks are both deliberate full recovery weeks. */
export function isRecoveryWeek(schedule: WeekSchedule): boolean {
  return getScheduledActivityInstances(schedule)
    .every(({ activity }) => activity.type === "rest");
}

export function getNextConsecutiveRestWeeks(
  schedule: WeekSchedule,
  current: number,
): number {
  return isRecoveryWeek(schedule) ? Math.min(52, Math.max(0, current) + 1) : 0;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Create a blank week schedule for the given week and season.
 */
export function createWeekSchedule(week: number, season: number): WeekSchedule {
  return {
    week,
    season,
    activities: Array(TOTAL_WEEK_SLOTS).fill(null) as (Activity | null)[],
    completed: false,
  };
}

export function countOpenScheduleDays(schedule: WeekSchedule | null | undefined): number {
  if (!schedule) return TOTAL_WEEK_SLOTS;
  const elapsed = schedule.decisionProgress?.day ?? 0;
  const committedDays = (schedule.activities ?? []).slice(elapsed).filter(Boolean).length;
  return Math.max(0, TOTAL_WEEK_SLOTS - elapsed - committedDays);
}

/** A partly completed multi-day appointment cannot be removed through its later slot. */
export function isElapsedScheduleSlot(schedule: WeekSchedule, dayIndex: number): boolean {
  const elapsed = schedule.decisionProgress?.day ?? 0;
  if (dayIndex < elapsed) return true;
  const activity = schedule.activities[dayIndex];
  if (!elapsed || !activity || activity.slots <= 1) return false;
  const key = getActivityInstanceKey(schedule.activities, dayIndex, activity);
  return schedule.activities.slice(0, elapsed).some((earlier, i) => earlier
    && getActivityInstanceKey(schedule.activities, i, earlier) === key);
}

/**
 * Check whether an activity can be added to the schedule at the given
 * day-slot index.
 *
 * Rules:
 * 1. dayIndex must be 0–6.
 * 2. The slot must currently be empty (null).
 * 3. Multi-slot activities (slotCost > 1) must have enough consecutive free
 *    slots starting from dayIndex.
 * 4. Adding this activity must not push total slots used over TOTAL_WEEK_SLOTS.
 */
export function canAddActivity(
  schedule: WeekSchedule,
  activity: Activity,
  dayIndex: number,
): boolean {
  if (dayIndex < 0 || dayIndex >= TOTAL_WEEK_SLOTS) return false;
  if (schedule.completed || isElapsedScheduleSlot(schedule, dayIndex)) return false;

  const cost = activity.slots;

  // Check enough consecutive free slots exist
  if (dayIndex + cost > TOTAL_WEEK_SLOTS) return false;

  for (let i = dayIndex; i < dayIndex + cost; i++) {
    if (schedule.activities[i] !== null) return false;
  }

  return true;
}

/**
 * Add an activity to the schedule at the given day-slot index.
 * Returns an updated WeekSchedule (does not mutate the input).
 * Throws if the placement is invalid — call canAddActivity first.
 */
export function addActivity(
  schedule: WeekSchedule,
  activity: Activity,
  dayIndex: number,
): WeekSchedule {
  if (!canAddActivity(schedule, activity, dayIndex)) {
    throw new Error(
      `Cannot add activity '${activity.type}' at slot ${dayIndex}: slot occupied or out of bounds.`,
    );
  }

  const updatedActivities = [...schedule.activities] as (Activity | null)[];
  const scheduledActivity: Activity = activity.instanceId
    ? { ...activity }
    : { ...activity, instanceId: allocateInstanceId(schedule, activity, dayIndex) };

  // Fill all slots the activity occupies
  for (let i = dayIndex; i < dayIndex + activity.slots; i++) {
    updatedActivities[i] = scheduledActivity;
  }

  return { ...schedule, activities: updatedActivities };
}

/**
 * Remove the activity at the given day-slot index.
 * If the activity spans multiple slots, all of its slots are cleared.
 * Returns an updated WeekSchedule.
 */
export function removeActivity(
  schedule: WeekSchedule,
  dayIndex: number,
): WeekSchedule {
  if (dayIndex < 0 || dayIndex >= TOTAL_WEEK_SLOTS || isElapsedScheduleSlot(schedule, dayIndex)) {
    return schedule;
  }

  const activity = schedule.activities[dayIndex];
  if (activity === null) return schedule;

  const updatedActivities = [...schedule.activities] as (Activity | null)[];

  if (activity.instanceId) {
    for (let i = 0; i < TOTAL_WEEK_SLOTS; i++) {
      if (updatedActivities[i]?.instanceId === activity.instanceId) {
        updatedActivities[i] = null;
      }
    }
  } else {
    // Legacy save fallback: remove only this logical chunk (based on slot size),
    // not every matching activity in the week.
    const chunk = getLegacyChunkKey(updatedActivities, dayIndex, activity);
    for (let i = chunk.start; i < chunk.endExclusive; i++) {
      if (isLegacyEquivalent(updatedActivities[i], activity)) {
        updatedActivities[i] = null;
      }
    }
  }

  return { ...schedule, activities: updatedActivities };
}

function collectObservationSummary(
  observations: Record<string, Observation> | undefined,
  scoutId: string,
): {
  countsByPlayerId: Map<string, number>;
  bestAbilityByPlayerId: Map<string, AbilityReading>;
} {
  const counts = new Map<string, number>();
  const bestAbilityByPlayerId = new Map<string, AbilityReading>();
  for (const obs of Object.values(observations ?? {})) {
    if (obs.scoutId !== scoutId) continue;
    counts.set(obs.playerId, (counts.get(obs.playerId) ?? 0) + 1);
    if (!obs.abilityReading) continue;
    const best = bestAbilityByPlayerId.get(obs.playerId);
    if (!best || obs.abilityReading.caConfidence > best.caConfidence) {
      bestAbilityByPlayerId.set(obs.playerId, obs.abilityReading);
    }
  }
  return { countsByPlayerId: counts, bestAbilityByPlayerId };
}

function topObservedPlayers(
  observedCounts: Map<string, number>,
  maxCount: number,
): Array<{ playerId: string; observations: number }> {
  return [...observedCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCount)
    .map(([playerId, observations]) => ({ playerId, observations }));
}

function observedUnsignedYouth(
  observedCounts: Map<string, number>,
  unsignedYouth?: Record<string, UnsignedYouth>,
): Array<{ youth: UnsignedYouth; observations: number }> {
  return Object.values(unsignedYouth ?? {})
    .filter((y) => !y.placed && !y.retired)
    .map((y) => ({
      youth: y,
      observations: observedCounts.get(y.player.id) ?? 0,
    }))
    .filter((entry) => entry.observations > 0)
    .sort((a, b) => b.observations - a.observations);
}

// Automatic planning and match alternatives retain their existing recommendation shortlist.
export const SUGGESTED_MATCH_LIMIT = 5;

/**
 * Build the list of activities the scout can currently schedule.
 *
 * Availability rules:
 * - attendMatch / youthTournament: only if there are upcoming fixtures
 * - networkMeeting: only if the scout has contacts
 * - academyVisit: core Youth Scout access (trial days remain a level-15 perk)
 *   (checked via unlockedPerks array)
 * - trainingVisit: always available
 * - watchVideo / writeReport / study / rest / travel: always available
 * - If fatigue reaches FORCED_REST_FATIGUE_THRESHOLD: only rest is available
 *
 * Youth scouting venue gating:
 * - schoolMatch: always available
 * - grassrootsTournament: requires youth specialization with spec level >= 1
 * - streetFootball: requires any sub-region with familiarity >= 20
 * - academyTrialDay: requires contact of type academyCoach/academyDirector with relationship >= 40
 * - youthFestival: requires careerTier >= 2
 * - followUpSession / parentCoachMeeting / writePlacementReport:
 *   requires at least 1 observation of an unsigned (unplaced) youth player
 */
export function getAvailableActivities(
  scout: Scout,
  week: number,
  fixtures: Fixture[],
  contacts: Contact[],
  subRegions?: Record<string, SubRegion>,
  observations?: Record<string, Observation>,
  unsignedYouth?: Record<string, UnsignedYouth>,
  players?: Record<string, Player>,
  _loanContext?: {
    activeLoans?: LoanDeal[];
    loanRecommendations?: LoanRecommendation[];
    transferWindow?: TransferWindowState;
  },
  youthTournaments?: Record<string, TournamentEvent>,
  reports?: Record<string, ScoutReport>,
  opportunityContext?: {
    currentSeason: number;
    consequenceState?: GameState["consequenceState"];
    hasPlacementRecipient?: (playerId: string) => boolean;
    alumniRecords?: GameState["alumniRecords"];
  },
): Activity[] {
  const activities: Activity[] = [];
  const perkModifiers = resolveScoutPerkModifiers(scout);
  const {
    countsByPlayerId: observedCounts,
    bestAbilityByPlayerId,
  } = collectObservationSummary(observations, scout.id);
  const reportCandidates = topObservedPlayers(
    new Map(
      [...observedCounts.entries()].filter(([playerId]) => players?.[playerId] !== undefined),
    ),
    8,
  );

  // Forced rest when exhausted
  if (isForcedRestRequired(scout.fatigue)) {
    activities.push({
      type: "rest",
      slots: 1,
      description: "Rest and recover — your fatigue is too high to do anything productive.",
    });
    return activities;
  }

  // First-team scouts can choose any unplayed match supplied for this week.
  if (scout.primarySpecialization !== "youth") {
    for (const fixture of fixtures) {
      if (fixture.week !== week || fixture.played) continue;
      activities.push({
        type: "attendMatch",
        slots: ACTIVITY_SLOT_COSTS.attendMatch,
        targetId: fixture.id,
        description: `Attend match: ${fixture.homeClubId} vs ${fixture.awayClubId}`,
      });
    }
  }

  // Video analysis (flexible — no fixture dependency)
  if (scout.primarySpecialization === "youth") {
    activities.push({
      type: "watchVideo",
      slots: ACTIVITY_SLOT_COSTS.watchVideo,
      description: "Watch video footage of youth talent",
      targetPool: [
        { id: "video-academy", name: "Academy Footage", description: "Higher-profile youth with buzz" },
        { id: "video-grassroots", name: "Grassroots Highlights", description: "Broader regional pool from tournaments" },
        { id: "video-school", name: "School Match Recordings", description: "Discover low-visibility gems (14-16)" },
      ],
    });
  } else {
    activities.push({
      type: "watchVideo",
      slots: ACTIVITY_SLOT_COSTS.watchVideo,
      description: "Watch video footage of a target player",
    });
  }

  // Write report (deduplicated — one card, target picker selects player)
  const unsignedForWriting = scout.primarySpecialization === "youth"
    ? observedUnsignedYouth(observedCounts, unsignedYouth) : [];
  const unsignedById = new Map(unsignedForWriting.map(({ youth }) => [youth.player.id, youth.player]));
  const writingPool = [...reportCandidates, ...unsignedForWriting.filter(({ youth }) => !players?.[youth.player.id])
    .map(({ youth, observations: count }) => ({ playerId: youth.player.id, observations: count }))];
  if (writingPool.length > 0) {
    activities.push({
      type: "writeReport",
      slots: ACTIVITY_SLOT_COSTS.writeReport,
      description: "Write a scouting report on an observed player",
      targetPool: writingPool.map((c) => {
        const p = players?.[c.playerId] ?? unsignedById.get(c.playerId);
        const bestAbility = bestAbilityByPlayerId.get(c.playerId);
        return {
          id: c.playerId,
          name: p ? `${p.firstName} ${p.lastName}` : `Player ${c.playerId.slice(0, 6)}`,
          age: p?.age,
          position: p?.position,
          caStars: bestAbility?.perceivedCA,
          paStars: (
            scout.primarySpecialization !== "youth"
            || !p
            || p.age > 20
            || perkModifiers.canSeeYouthProjection
          ) && bestAbility
            ? ([bestAbility.perceivedPALow, bestAbility.perceivedPAHigh] as [number, number])
            : undefined,
          observations: c.observations,
        };
      }),
    });
  }

  // Network meetings (deduplicated — one card, target picker selects contact)
  if (contacts.length > 0) {
    activities.push({
      type: "networkMeeting",
      slots: ACTIVITY_SLOT_COSTS.networkMeeting,
      description: "Meet with a contact in your network",
      targetPool: contacts.slice(0, 4).map((c) => ({
        id: c.id,
        name: c.name,
        contactType: c.type,
        relationship: c.relationship,
        organization: c.organization,
      })),
    });
  }

  // Training visit
  activities.push({
    type: "trainingVisit",
    slots: ACTIVITY_SLOT_COSTS.trainingVisit,
    description: "Visit a club's training ground to observe a player in a controlled setting",
  });

  // Academy visits are part of the base Youth Scout fantasy. A legacy ghost
  // `academy_access` id used to gate this activity even though no such perk
  // exists; private trial days remain the actual level-15 access reward.
  if (scout.primarySpecialization === "youth") {
    activities.push({
      type: "academyVisit",
      slots: ACTIVITY_SLOT_COSTS.academyVisit,
      description: "Visit a club academy to observe youth players",
    });
  }

  // Youth tournament (available in certain weeks — simplified to always-available)
  activities.push({
    type: "youthTournament",
    slots: ACTIVITY_SLOT_COSTS.youthTournament,
    description: "Attend a youth tournament — observe multiple young players",
  });

  // Study
  activities.push({
    type: "study",
    slots: ACTIVITY_SLOT_COSTS.study,
    description: "Study tactics, statistical models, or player profiles",
  });

  // Rest — always available
  activities.push({
    type: "rest",
    slots: 1,
    description: "Take a day off to rest and recover fatigue",
  });

  // ── Youth scouting venue activities ────────────────────────────────────────

  // schoolMatch: always available
  activities.push({
    type: "schoolMatch",
    slots: ACTIVITY_SLOT_COSTS.schoolMatch,
    description: "Watch a school match — observe untapped youth talent in their natural setting",
  });

  // grassrootsTournament: requires discovered local/regional tournament active THIS week
  if (perkModifiers.hasGrassrootsAccess && youthTournaments) {
    const { grassroots } = getTournamentActivities(youthTournaments, week);
    for (const tournament of grassroots) {
      activities.push({
        type: "grassrootsTournament",
        slots: ACTIVITY_SLOT_COSTS.grassrootsTournament,
        targetId: tournament.id,
        description: `Scout ${tournament.name}`,
      });
    }
  }

  // streetFootball: requires any sub-region with familiarity >= 20
  const hasLocalFamiliarity =
    subRegions !== undefined &&
    Object.values(subRegions).some((sr) => sr.familiarity >= 20);
  if (perkModifiers.hasGrassrootsAccess && hasLocalFamiliarity) {
    activities.push({
      type: "streetFootball",
      slots: ACTIVITY_SLOT_COSTS.streetFootball,
      description: "Watch street football sessions — hidden gems play where scouts rarely look",
    });
  }

  // academyTrialDay: requires contact of type academyCoach or academyDirector with relationship >= 40
  const hasAcademyContact = contacts.some(
    (c) =>
      (c.type === "academyCoach" || c.type === "academyDirector") &&
      c.relationship >= 40,
  );
  if (perkModifiers.hasTrialDayAccess && hasAcademyContact) {
    activities.push({
      type: "academyTrialDay",
      slots: ACTIVITY_SLOT_COSTS.academyTrialDay,
      description: "Attend an academy trial day — evaluate youth players being assessed by a club",
    });
  }

  // youthFestival: requires discovered national/international tournament active THIS week
  if (scout.careerTier >= 2 && youthTournaments) {
    const { festivals } = getTournamentActivities(youthTournaments, week);
    for (const tournament of festivals) {
      const costStr = tournament.travelCost
        ? ` (est. £${tournament.travelCost.toLocaleString()} travel + accommodation)`
        : "";
      activities.push({
        type: "youthFestival",
        slots: ACTIVITY_SLOT_COSTS.youthFestival,
        targetId: tournament.id,
        description: `Attend ${tournament.name}${costStr}`,
      });
    }
  }

  // agencyShowcase: requires youth specialization and active showcase tournament
  if (scout.primarySpecialization === "youth" && youthTournaments) {
    const showcases = Object.values(youthTournaments).filter(
      t => t.category === "agencyShowcase" && t.startWeek <= week && t.endWeek >= week && t.discovered && !t.attended,
    );
    for (const showcase of showcases) {
      activities.push({
        type: "agencyShowcase",
        slots: ACTIVITY_SLOT_COSTS.agencyShowcase,
        targetId: showcase.id,
        description: `Host ${showcase.name} — your agency's exclusive youth showcase`,
      });
    }
  }

  // followUpSession / parentCoachMeeting / writePlacementReport:
  // requires at least 1 observation of an unsigned (unplaced) youth player
  // Deduplicated — one card per activity type, target picker selects player
  const activeProfessionalCaseOpportunities = opportunityContext
    ? getActiveProfessionalCaseOpportunities({
        consequenceState: opportunityContext.consequenceState,
        currentWeek: week,
        currentSeason: opportunityContext.currentSeason,
      })
    : [];
  // This is the searchable picker's complete source, not a top-five preview.
  const targetedYouth = scout.primarySpecialization === "youth" ? unsignedForWriting : observedUnsignedYouth(observedCounts, unsignedYouth);

  const signedVisits = (opportunityContext?.alumniRecords ?? []).flatMap(alum => {
    const player = players?.[alum.playerId];
    if (!player || alum.currentStatus === "retired") return [];
    return [{ id: player.id, name: `${player.firstName} ${player.lastName}`, age: player.age,
      position: player.position, observations: observedCounts.get(player.id) ?? 0 }];
  });
  if (targetedYouth.length > 0 || activeProfessionalCaseOpportunities.length > 0 || signedVisits.length > 0) {
    const youthPoolByPlayerId = new Map<string, TargetOption>();
    for (const entry of targetedYouth) {
      const p = entry.youth.player;
      const bestAbility = bestAbilityByPlayerId.get(p.id);
      youthPoolByPlayerId.set(p.id, {
        id: p.id,
        name: `${p.firstName} ${p.lastName}`,
        age: p.age,
        position: p.position,
        caStars: bestAbility?.perceivedCA,
        paStars: bestAbility
          ? ([bestAbility.perceivedPALow, bestAbility.perceivedPAHigh] as [number, number])
          : undefined,
        observations: entry.observations,
      });
    }
    for (const opportunity of activeProfessionalCaseOpportunities) {
      if (youthPoolByPlayerId.has(opportunity.playerId)) continue;
      const youth = Object.values(unsignedYouth ?? {}).find((candidate) =>
        candidate.player.id === opportunity.playerId
        && !candidate.placed
        && !candidate.retired,
      );
      if (!youth) continue;
      youthPoolByPlayerId.set(opportunity.playerId, {
        id: youth.player.id,
        name: `${youth.player.firstName} ${youth.player.lastName}`,
        age: youth.player.age,
        position: youth.player.position,
        observations: observedCounts.get(youth.player.id) ?? 0,
      });
    }
    const youthPool = [...youthPoolByPlayerId.values()];
    const visitPool = [...new Map([...youthPool, ...signedVisits].map(target => [target.id, target])).values()];

    activities.push({
      type: "followUpSession",
      slots: ACTIVITY_SLOT_COSTS.followUpSession,
      description: "Follow up on a previously observed youth player",
      targetPool: prioritizeProfessionalCaseTargets(
        visitPool,
        activeProfessionalCaseOpportunities,
        "followUpSession",
      ),
    });
    activities.push({
      type: "parentCoachMeeting",
      slots: ACTIVITY_SLOT_COSTS.parentCoachMeeting,
      description: "Meet the parent or coach of a youth prospect",
      targetPool: prioritizeProfessionalCaseTargets(
        visitPool,
        activeProfessionalCaseOpportunities,
        "parentCoachMeeting",
      ),
    });
    const latestReports = indexLatestPlayerReports(Object.values(reports ?? {}), scout.id);
    const pitchPool = youthPool.filter((target) => {
      const report = latestReports.get(target.id);
      return report && (opportunityContext?.hasPlacementRecipient?.(target.id) ?? report.recommendedAction !== "pass");
    });
    if (pitchPool.length > 0) {
      activities.push({
        type: "writePlacementReport",
        slots: ACTIVITY_SLOT_COSTS.writePlacementReport,
        description: "Pitch a filed youth report to a suitable club",
        targetPool: prioritizeProfessionalCaseTargets(
          pitchPool,
          activeProfessionalCaseOpportunities,
          "writePlacementReport",
        ),
      });
    }
  }

  // ── First-team exclusive activities ─────────────────────────────────────────

  if (scout.primarySpecialization === "firstTeam") {
    // Reserve match — observe fringe/reserve players at scout's club
    if (scout.currentClubId) {
      activities.push({
        type: "reserveMatch",
        slots: ACTIVITY_SLOT_COSTS.reserveMatch,
        description: "Watch a reserve team match — evaluate fringe players and loanees up close",
      });
    }

    // Scouting mission — multi-day deep dive into a league/region
    if (scout.careerTier >= 2) {
      activities.push({
        type: "scoutingMission",
        slots: ACTIVITY_SLOT_COSTS.scoutingMission,
        description: "Embark on a scouting mission — multi-day deep dive across multiple matches in a region",
      });
    }

    // Opposition analysis — study upcoming opponents' players
    if (scout.currentClubId) {
      activities.push({
        type: "oppositionAnalysis",
        slots: ACTIVITY_SLOT_COSTS.oppositionAnalysis,
        description: "Analyze the opposition — evaluate players from upcoming opponents for potential recruitment",
      });
    }

    // Agent showcase — networking event with agents presenting their clients
    if (scout.careerTier >= 3) {
      activities.push({
        type: "agentShowcase",
        slots: ACTIVITY_SLOT_COSTS.agentShowcase,
        description: "Attend an agent showcase — agents present their top clients for your evaluation",
      });
    }

    // Trial match — arrange for a shortlisted player to train with the club
    if (scout.currentClubId && scout.careerTier >= 3) {
      activities.push({
        type: "trialMatch",
        slots: ACTIVITY_SLOT_COSTS.trialMatch,
        description: "Observe a trial match — watch a shortlisted player perform in your club's training setup",
      });
    }

    // Contract negotiation — assist in transfer deal closure
    if (scout.currentClubId && scout.careerTier >= 4) {
      activities.push({
        type: "contractNegotiation",
        slots: ACTIVITY_SLOT_COSTS.contractNegotiation,
        description: "Assist in contract negotiations — leverage your player knowledge to help close a deal",
      });
    }
  }

  // ── Free agent outreach (available to all non-youth scouts) ─────────────────

  if (scout.primarySpecialization !== "youth") {
    activities.push({
      type: "freeAgentOutreach",
      slots: ACTIVITY_SLOT_COSTS.freeAgentOutreach,
      description: "Visit a free agent's training ground — conduct a detailed observation session",
    });
  }

  // ── Data-exclusive activities ───────────────────────────────────────────────

  if (scout.primarySpecialization === "data") {
    // Database query — search statistical databases for matching players
    activities.push({
      type: "databaseQuery",
      slots: ACTIVITY_SLOT_COSTS.databaseQuery,
      description: "Query the statistical database — filter players by position, age, and performance metrics",
    });

    // Deep video analysis — frame-by-frame breakdown with statistical overlay
    activities.push({
      type: "deepVideoAnalysis",
      slots: ACTIVITY_SLOT_COSTS.deepVideoAnalysis,
      description: "Run deep video analysis — systematic clip tagging with statistical overlay for precision reads",
    });

    // Stats briefing — review league-wide statistical summary
    activities.push({
      type: "statsBriefing",
      slots: ACTIVITY_SLOT_COSTS.statsBriefing,
      description: "Review a stats briefing — weekly statistical summary highlighting anomalies and trends",
    });

    // Data conference — attend an analytics conference (networking + learning)
    if (scout.careerTier >= 2) {
      activities.push({
        type: "dataConference",
        slots: ACTIVITY_SLOT_COSTS.dataConference,
        description: "Attend a data conference — learn cutting-edge analytical methods and network with peers",
      });
    }

    // Algorithm calibration — improve your analytical models
    if (scout.specializationLevel >= 3) {
      activities.push({
        type: "algorithmCalibration",
        slots: ACTIVITY_SLOT_COSTS.algorithmCalibration,
        description: "Calibrate your algorithms — refine your statistical models for sharper predictions",
      });
    }

    // Market inefficiency scan — find undervalued players
    if (scout.specializationLevel >= 5) {
      activities.push({
        type: "marketInefficiency",
        slots: ACTIVITY_SLOT_COSTS.marketInefficiency,
        description: "Scan for market inefficiencies — identify players whose stats outstrip their transfer value",
      });
    }

    // Analytics team meeting — manage your data analysts
    if (scout.careerTier >= 3) {
      activities.push({
        type: "analyticsTeamMeeting",
        slots: ACTIVITY_SLOT_COSTS.analyticsTeamMeeting,
        description: "Hold an analytics team meeting — review analyst reports and adjust monitoring assignments",
      });
    }
  }

  // Loan recommendations and monitoring are contextual actions on the player
  // profile and loan dashboard. The old generic calendar cards had no player,
  // destination, or deal attached, so completing them could award progression
  // without creating a recommendation or monitoring report. Their activity
  // types remain readable for legacy saves and observation-session tests, but
  // they are no longer offered as misleading schedule options.

  return activities;
}

// ---------------------------------------------------------------------------
// Insight Point helpers
// ---------------------------------------------------------------------------

/**
 * Maps an activity type to its Insight Point accumulation source.
 * Returns null for activities that generate no IP (rest, travel, study).
 */
function getInsightSource(
  activityType: ActivityType,
): "observation" | "report" | "assignment" | null {
  switch (activityType) {
    case "attendMatch":
    case "watchVideo":
    case "trainingVisit":
    case "reserveMatch":
    case "trialMatch":
    case "scoutingMission":
    case "schoolMatch":
    case "grassrootsTournament":
    case "streetFootball":
    case "academyTrialDay":
    case "youthFestival":
    case "followUpSession":
    case "parentCoachMeeting":
    case "databaseQuery":
    case "deepVideoAnalysis":
    case "algorithmCalibration":
    case "marketInefficiency":
    case "oppositionAnalysis":
    case "agentShowcase":
    case "academyVisit":
    case "youthTournament":
    case "statsBriefing":
    case "dataConference":
    case "contractNegotiation":
    case "freeAgentOutreach":
    case "agencyShowcase":
    case "networkMeeting":
    case "analyticsTeamMeeting":
    case "loanMonitoring":
    case "loanRecommendation":
      return "observation";
    case "writeReport":
    case "writePlacementReport":
      return "report";
    case "assignTerritory":
    case "managerMeeting":
    case "boardPresentation":
    case "reviewNPCReport":
      return "assignment";
    case "rest":
    case "travel":
    case "study":
    case "internationalTravel":
      return null;
    default:
      return null;
  }
}

/**
 * Process a completed week's schedule, returning the effects on the scout.
 *
 * Fatigue mechanics:
 * - Each activity adds fatigue according to ACTIVITY_FATIGUE_COSTS
 * - Endurance attribute reduces fatigue gain: cost × (1 - endurance/40)
 * - Rest activities reduce fatigue by 15
 * - If resulting fatigue > 70: accuracy penalties are flagged
 * - If resulting fatigue > 90: forced rest recorded in output
 *
 * Skill/attribute XP is accumulated from all activities performed.
 * Duplicate activities in multi-slot blocks are counted once only.
 * Optional activity fatigue multipliers are resolved by the authoritative
 * weekly caller from persisted trip and infrastructure choices. Supplying them
 * here prevents a second post-processing path from drifting during fast-forward.
 */
export function processCompletedWeek(
  schedule: WeekSchedule,
  scout: Scout,
  rng: RNG,
  fatigueMultipliers: Partial<Record<ActivityType, number>> = {},
): WeekProcessingResult {
  // Guard against double-processing: if the schedule is already marked
  // completed, return a zero-effect result so XP and fatigue are not doubled.
  if (schedule.completed) {
    return {
      fatigueChange: 0,
      skillXpGained: {},
      attributeXpGained: {},
      matchesAttended: [],
      reportsWritten: [],
      meetingsHeld: [],
      npcReportsReviewed: [],
      managerMeetingExecuted: false,
      boardPresentationExecuted: false,
      academyVisitsExecuted: 0,
      youthTournamentsExecuted: 0,
      trainingVisitsExecuted: 0,
      videoSessionsExecuted: 0,
      reserveMatchesExecuted: 0,
      scoutingMissionsExecuted: 0,
      oppositionAnalysesExecuted: 0,
      agentShowcasesExecuted: 0,
      trialMatchesExecuted: 0,
      contractNegotiationsExecuted: 0,
      databaseQueriesExecuted: 0,
      deepVideoAnalysesExecuted: 0,
      statsBriefingsExecuted: 0,
      dataConferencesExecuted: 0,
      algorithmCalibrationsExecuted: 0,
      marketInefficienciesExecuted: 0,
      analyticsTeamMeetingsExecuted: 0,
      writePlacementReportsExecuted: 0,
      schoolMatchesExecuted: 0,
      grassrootsTournamentsExecuted: 0,
      streetFootballExecuted: 0,
      academyTrialDaysExecuted: 0,
      youthFestivalsExecuted: 0,
      followUpSessionsExecuted: 0,
      parentCoachMeetingsExecuted: 0,
      agencyShowcasesExecuted: 0,
      freeAgentOutreachExecuted: 0,
      loanMonitoringExecuted: 0,
      loanRecommendationsExecuted: 0,
      insightPointsEarned: 0,
    };
  }

  let fatigueChange = 0;
  let bookedTravelExecuted = false;
  for (const slot of schedule.activities) {
    if (slot === null) fatigueChange += EMPTY_DAY_FATIGUE_RECOVERY;
  }

  const instances = getScheduledActivityInstances(schedule);
  const { skillXpGained, attributeXpGained } = resolveWeekActivityXp(
    schedule,
    scout,
  );
  const matchesAttended: string[] = [];
  const reportsWritten: string[] = [];
  const meetingsHeld: string[] = [];
  const npcReportsReviewed: string[] = [];
  let managerMeetingExecuted = false;
  let boardPresentationExecuted = false;
  let academyVisitsExecuted = 0;
  let youthTournamentsExecuted = 0;
  let trainingVisitsExecuted = 0;
  let videoSessionsExecuted = 0;

  // First-team exclusive
  let reserveMatchesExecuted = 0;
  let scoutingMissionsExecuted = 0;
  let oppositionAnalysesExecuted = 0;
  let agentShowcasesExecuted = 0;
  let trialMatchesExecuted = 0;
  let contractNegotiationsExecuted = 0;

  // Data-exclusive
  let databaseQueriesExecuted = 0;
  let deepVideoAnalysesExecuted = 0;
  let statsBriefingsExecuted = 0;
  let dataConferencesExecuted = 0;
  let algorithmCalibrationsExecuted = 0;
  let marketInefficienciesExecuted = 0;
  let analyticsTeamMeetingsExecuted = 0;

  // Youth-exclusive
  let writePlacementReportsExecuted = 0;
  let schoolMatchesExecuted = 0;
  let grassrootsTournamentsExecuted = 0;
  let streetFootballExecuted = 0;
  let academyTrialDaysExecuted = 0;
  let youthFestivalsExecuted = 0;
  let followUpSessionsExecuted = 0;
  let parentCoachMeetingsExecuted = 0;
  let agencyShowcasesExecuted = 0;
  let freeAgentOutreachExecuted = 0;

  // Loan activities
  let loanMonitoringExecuted = 0;
  let loanRecommendationsExecuted = 0;

  // Insight Points
  let totalInsightPoints = 0;

  const endurance = scout.attributes.endurance; // 1–20

  for (const { activity, slotIndexes } of instances) {
    // Fatigue cost, modulated by endurance
    const rawFatigueCost = ACTIVITY_FATIGUE_COSTS[activity.type];
    let actualFatigueCost: number;

    if (rawFatigueCost < 0) {
      // Rest — full recovery regardless of endurance
      actualFatigueCost = rawFatigueCost;
    } else {
      // Endurance reduces fatigue cost: at endurance 40 (max practical) → 0
      const enduranceFactor = 1 - Math.min(0.75, endurance / 40);
      const activityMultiplier = Math.max(
        0,
        fatigueMultipliers[activity.type] ?? 1,
      );
      actualFatigueCost = Math.round(
        rawFatigueCost * enduranceFactor * activityMultiplier,
      );
    }

    fatigueChange += actualFatigueCost;

    // Track what happened
    switch (activity.type) {
      case "attendMatch":
        if (activity.targetId) matchesAttended.push(activity.targetId);
        break;
      case "writeReport":
        if (activity.targetId) reportsWritten.push(activity.targetId);
        break;
      case "networkMeeting":
        if (activity.targetId) meetingsHeld.push(activity.targetId);
        break;

      // ---- Career system activities (Wave 1) ----

      case "reviewNPCReport":
        // targetId is the NPC report ID. Marking it reviewed gives +1 familiarity
        // with the report's country; the store applies the countryReputation update
        // using this list.
        if (activity.targetId) npcReportsReviewed.push(activity.targetId);
        break;

      case "managerMeeting":
        // Signal to the caller that a manager meeting occurred this week.
        // The actual relationship update is performed by the store via
        // processManagerMeeting() so that the RNG sequence stays deterministic.
        managerMeetingExecuted = true;
        break;

      case "boardPresentation":
        // Signal to the caller that a board presentation took place.
        // The caller applies the reputation boost for tier 5 scouts.
        boardPresentationExecuted = true;
        break;

      case "academyVisit":
        academyVisitsExecuted++;
        break;

      case "youthTournament":
        youthTournamentsExecuted++;
        break;

      case "trainingVisit":
        trainingVisitsExecuted++;
        break;

      case "watchVideo":
        videoSessionsExecuted++;
        break;

      case "assignTerritory":
        break;
      case "internationalTravel":
        if (slotIndexes.length === activity.slots && matchesBookedTravel(scout.travelBooking, activity)) {
          bookedTravelExecuted = true;
        }
        break;

      // ---- First-team exclusive activities ----

      case "reserveMatch":
        reserveMatchesExecuted++;
        break;
      case "scoutingMission":
        scoutingMissionsExecuted++;
        break;
      case "oppositionAnalysis":
        oppositionAnalysesExecuted++;
        break;
      case "agentShowcase":
        agentShowcasesExecuted++;
        break;
      case "trialMatch":
        trialMatchesExecuted++;
        break;
      case "contractNegotiation":
        contractNegotiationsExecuted++;
        break;

      // ---- Data-exclusive activities ----

      case "databaseQuery":
        databaseQueriesExecuted++;
        break;
      case "deepVideoAnalysis":
        deepVideoAnalysesExecuted++;
        break;
      case "statsBriefing":
        statsBriefingsExecuted++;
        break;
      case "dataConference":
        dataConferencesExecuted++;
        break;
      case "algorithmCalibration":
        algorithmCalibrationsExecuted++;
        break;
      case "marketInefficiency":
        marketInefficienciesExecuted++;
        break;
      case "analyticsTeamMeeting":
        analyticsTeamMeetingsExecuted++;
        break;

      // ---- Youth-exclusive activities ----

      case "writePlacementReport":
        writePlacementReportsExecuted++;
        break;
      case "schoolMatch":
        schoolMatchesExecuted++;
        break;
      case "grassrootsTournament":
        grassrootsTournamentsExecuted++;
        break;
      case "streetFootball":
        streetFootballExecuted++;
        break;
      case "academyTrialDay":
        academyTrialDaysExecuted++;
        break;
      case "youthFestival":
        youthFestivalsExecuted++;
        break;
      case "followUpSession":
        followUpSessionsExecuted++;
        break;
      case "parentCoachMeeting":
        parentCoachMeetingsExecuted++;
        break;
      case "agencyShowcase":
        agencyShowcasesExecuted++;
        break;
      case "freeAgentOutreach":
        freeAgentOutreachExecuted++;
        break;

      // ---- Loan activities ----

      case "loanMonitoring":
        loanMonitoringExecuted++;
        break;
      case "loanRecommendation":
        loanRecommendationsExecuted++;
        break;

      default:
        break;
    }

    // Accumulate Insight Points for this activity
    const ipSource = getInsightSource(activity.type);
    if (ipSource) {
      const qualityResult = rollActivityQuality(rng, activity.type, scout, scout.careerPath);
      const ipResult = calculateAccumulation(ipSource, qualityResult.tier, scout);
      totalInsightPoints += ipResult.totalEarned;
    }
  }

  return {
    fatigueChange,
    bookedTravelExecuted,
    skillXpGained,
    attributeXpGained,
    matchesAttended,
    reportsWritten,
    meetingsHeld,
    npcReportsReviewed,
    managerMeetingExecuted,
    boardPresentationExecuted,
    academyVisitsExecuted,
    youthTournamentsExecuted,
    trainingVisitsExecuted,
    videoSessionsExecuted,
    // First-team exclusive
    reserveMatchesExecuted,
    scoutingMissionsExecuted,
    oppositionAnalysesExecuted,
    agentShowcasesExecuted,
    trialMatchesExecuted,
    contractNegotiationsExecuted,
    // Data-exclusive
    databaseQueriesExecuted,
    deepVideoAnalysesExecuted,
    statsBriefingsExecuted,
    dataConferencesExecuted,
    algorithmCalibrationsExecuted,
    marketInefficienciesExecuted,
    analyticsTeamMeetingsExecuted,
    // Youth-exclusive
    writePlacementReportsExecuted,
    schoolMatchesExecuted,
    grassrootsTournamentsExecuted,
    streetFootballExecuted,
    academyTrialDaysExecuted,
    youthFestivalsExecuted,
    followUpSessionsExecuted,
    parentCoachMeetingsExecuted,
    agencyShowcasesExecuted,
    freeAgentOutreachExecuted,
    loanMonitoringExecuted,
    loanRecommendationsExecuted,
    insightPointsEarned: totalInsightPoints,
  };
}

// ---------------------------------------------------------------------------
// XP Application
// ---------------------------------------------------------------------------

const SPECIALIZATION_PRACTICE_SKILLS: Record<Specialization, ScoutSkill[]> = {
  youth: [
    "technicalEye",
    "physicalAssessment",
    "psychologicalRead",
    "dataLiteracy",
    "playerJudgment",
    "potentialAssessment",
  ],
  firstTeam: [
    "technicalEye",
    "physicalAssessment",
    "psychologicalRead",
    "tacticalUnderstanding",
    "playerJudgment",
  ],
  regional: [
    "technicalEye",
    "physicalAssessment",
    "psychologicalRead",
    "tacticalUnderstanding",
    "potentialAssessment",
  ],
  data: [
    "dataLiteracy",
    "tacticalUnderstanding",
    "technicalEye",
    "playerJudgment",
  ],
};

function applySpecializationPractice(
  scout: Scout,
  result: WeekProcessingResult,
): Pick<Scout, "specializationLevel" | "specializationXp" | "unlockedPerks"> {
  const relevantSkills = new Set(
    SPECIALIZATION_PRACTICE_SKILLS[scout.primarySpecialization],
  );
  const gainedXp = Object.entries(result.skillXpGained).reduce(
    (total, [skill, xp]) => total + (
      relevantSkills.has(skill as ScoutSkill) ? (xp ?? 0) : 0
    ),
    0,
  );
  let specializationLevel = Math.max(1, scout.specializationLevel ?? 1);
  let specializationXp = Math.max(0, scout.specializationXp ?? 0) + gainedXp;

  while (
    specializationLevel < 20
    && specializationXp >= specializationLevel * 10
  ) {
    specializationXp -= specializationLevel * 10;
    specializationLevel += 1;
  }

  const unlockedPerks = new Set(scout.unlockedPerks ?? []);
  for (const perk of getUnlockedPerks(
    scout.primarySpecialization,
    specializationLevel,
  )) {
    unlockedPerks.add(perk.id);
  }

  return {
    specializationLevel,
    specializationXp: specializationLevel >= 20 ? 0 : specializationXp,
    unlockedPerks: [...unlockedPerks],
  };
}

/**
 * Apply XP gains from a completed week to the scout, producing an updated
 * scout with accumulated XP and any level-ups applied.
 *
 * Level-up threshold: currentLevel * 10 XP. When accumulated XP exceeds
 * the threshold, the skill/attribute increases by 1 and excess XP carries
 * over. Skills and attributes are capped at 20.
 */
export function applyWeekResults(
  scout: Scout,
  result: WeekProcessingResult,
): Scout {
  const skillProgressScout = applyScoutSkillXp(scout, result.skillXpGained);
  const updatedSkills = { ...skillProgressScout.skills };
  const updatedSkillXp = { ...skillProgressScout.skillXp };
  const updatedAttributes = { ...scout.attributes };
  const updatedAttributeXp = { ...scout.attributeXp };

  // Apply attribute XP
  for (const [attr, xp] of Object.entries(result.attributeXpGained) as [ScoutAttribute, number][]) {
    if (!xp) continue;
    const current = updatedAttributes[attr];
    if (current >= 20) continue;

    const accumulated = (updatedAttributeXp[attr] ?? 0) + xp;
    const threshold = current * 10;

    if (accumulated >= threshold) {
      updatedAttributes[attr] = Math.min(20, current + 1);
      updatedAttributeXp[attr] = accumulated - threshold;
    } else {
      updatedAttributeXp[attr] = accumulated;
    }
  }

  // Apply fatigue
  const newFatigue = clamp(scout.fatigue + result.fatigueChange, 0, MAX_FATIGUE);
  const specializationProgress = applySpecializationPractice(scout, result);

  return {
    ...scout,
    skills: updatedSkills,
    skillXp: updatedSkillXp,
    attributes: updatedAttributes,
    attributeXp: updatedAttributeXp,
    fatigue: newFatigue,
    ...specializationProgress,
  };
}

// ---------------------------------------------------------------------------
// Fatigue Hard Consequences
// ---------------------------------------------------------------------------

export interface FatigueConsequences {
  /** If true, scout is forced to rest next week (fatigue >= 85). */
  forcedRest: boolean;
  /** If true, report quality is capped at "good" (fatigue >= 70). */
  qualityCapped: boolean;
  /** If true, scout risks burnout illness (fatigue >= 95). */
  burnoutRisk: boolean;
  /** If true, scout earned a "refreshed" buff from consecutive rest. */
  refreshedBuff: boolean;
  /** Status label for display. */
  status: "normal" | "tired" | "exhausted" | "burnout_risk";
}

/**
 * Evaluate fatigue-based consequences for the current week.
 * Called during advanceWeek to determine restrictions.
 */
export function evaluateFatigueConsequences(
  fatigue: number,
  consecutiveRestWeeks: number,
): FatigueConsequences {
  if (fatigue >= 95) {
    return {
      forcedRest: true,
      qualityCapped: true,
      burnoutRisk: true,
      refreshedBuff: false,
      status: "burnout_risk",
    };
  }
  if (fatigue >= FORCED_REST_FATIGUE_THRESHOLD) {
    return {
      forcedRest: true,
      qualityCapped: true,
      burnoutRisk: false,
      refreshedBuff: false,
      status: "exhausted",
    };
  }
  if (fatigue >= 70) {
    return {
      forcedRest: false,
      qualityCapped: true,
      burnoutRisk: false,
      refreshedBuff: false,
      status: "tired",
    };
  }
  return {
    forcedRest: false,
    qualityCapped: false,
    burnoutRisk: false,
    refreshedBuff: consecutiveRestWeeks >= 2,
    status: "normal",
  };
}

/**
 * Process burnout risk — 50% chance of illness causing 2-week absence
 * and permanent -2 to a random attribute.
 */
export function rollBurnoutIllness(
  scout: Scout,
  rng: { chance: (p: number) => boolean; pick: <T>(arr: T[]) => T },
): { triggered: boolean; affectedAttribute?: string; updatedScout: Scout } {
  if (!rng.chance(0.5)) {
    return { triggered: false, updatedScout: scout };
  }

  const attributes: ScoutAttribute[] = [
    "intuition", "endurance", "adaptability",
    "networking", "persuasion", "memory",
  ];

  const attr = rng.pick(attributes);
  const current = scout.attributes[attr] ?? 1;
  const updatedAttributes = {
    ...scout.attributes,
    [attr]: Math.max(1, current - 2),
  };

  return {
    triggered: true,
    affectedAttribute: attr,
    updatedScout: {
      ...scout,
      attributes: updatedAttributes,
      fatigue: Math.min(100, scout.fatigue), // fatigue stays high during illness
    },
  };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
