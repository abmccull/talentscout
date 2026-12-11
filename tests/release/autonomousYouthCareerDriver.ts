import { canResolveSeasonEvent, getSeasonEventChoiceOptions, getSupportedSeasonEventEffects, seasonEventChoiceBlockReason } from "@/engine/core/seasonEventEffects";
import { canAcceptJobOffer } from "@/engine/career/progression";
import { countPlacementPositionCompetition, getProspectOffers, hasPlacementMandate } from "@/engine/youth/placementOffers";
import { candidateWatches, employerVacancyCandidates, isLiveEmployerVacancy } from "@/engine/youth/employerVacancy";
import { createRNG } from "@/engine/rng";
import { isCareerRecoveryBlockingOffers } from "@/engine/career/recovery";
import { attemptCareerTierAdvancement, canChooseCareerPath } from "@/engine/career/pathChoice";
import { eligibleRetainerOfferReports, eligibleRetainerReports, reportsMatchingRetainerBrief, retainerHasDeliveryWindow } from "@/engine/finance/authoredRetainerDelivery";
import { CLIENT_PITCH_COST, selectShowcaseReport } from "@/engine/finance/clientRelationships";
import { buildYouthRetainerBrief } from "@/engine/finance/retainerBriefs";
import { canIntroduceAtClub, isClubBlacklisted } from "@/engine/network/clubAccess";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { normalizeCountryKey } from "@/lib/country";
import {
  deriveCareerFingerprintAuthority,
  deriveCareerFingerprintProjection,
} from "@/engine/career/fingerprint";
import { COURSE_CATALOG } from "@/engine/career/courses";
import { getActiveSeasonEvents } from "@/engine/core/seasonEvents";
import type {
  Activity,
  ConvictionLevel,
  GameState,
  MarketplaceBid,
  Observation,
  Player,
  QuickScoutPriorities,
  ReportListing,
  RetainerBrief,
  RetainerContract,
  ScoutReport,
  SeasonEvent,
  SeasonEventChoice,
} from "@/engine/core/types";
import type { DecisionOption, DecisionRecord } from "@/engine/consequences/types";
import {
  getFreshReportObservationIds,
  selectLatestReportsByCase,
} from "@/engine/reports/reportAccountability";
import type { DelegationPolicyId, WeeklyIntentId } from "@/engine/core/weeklyStrategy";
import { reconcileInboxActionRequirements } from "@/engine/world/inboxActionAuthority";
import { useGameStore } from "@/stores/gameStore";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { ACTIVITY_SLOT_COSTS, canScheduleActivity, getScheduledActivityInstances, isForcedRestRequired, removeActivity } from "@/engine/core/calendar";
import { addGameWeeks, gameDateOrdinal, gameWeeksBetween, isGameDateAtOrAfter } from "@/engine/core/gameDate";
import { getPlacementPitchOptions } from "@/engine/youth/placement";

const INTENT_ROTATION: WeeklyIntentId[] = [
  "balancedDesk",
  "discoveryBreadth",
  "relationshipCapital",
  "evidenceDepth",
  "assignmentDelivery",
  "speculativeEdge",
];

const DELEGATION_ROTATION: DelegationPolicyId[] = [
  "adaptiveDesk",
  "protectCoverage",
  "protectRelationships",
  "protectEvidence",
];

const COURSE_PRIORITY = [
  "fa_level_1",
  "fa_level_2",
  "fa_level_3",
  "business_fundamentals",
  "advanced_video_analysis",
  "agency_management",
] as const;

const SAFE_OPTION_HINTS = [
  "protect",
  "verify",
  "wait",
  "pass",
  "hold",
  "steady",
  "measured",
  "private",
  "document",
  "support",
  "listen",
  "staged",
  "publish-later",
] as const;

const RISKY_OPTION_HINTS = [
  "exploit",
  "gamble",
  "leak",
  "threaten",
  "public",
  "rush",
  "retaliate",
  "confront",
  "expose",
  "ultimatum",
  "burn",
  "lie",
  "bluff",
  "demand",
  "force",
  "cash-out",
  "callclub",
] as const;

const COMMERCIAL_OPTION_HINTS = [
  "market",
  "bid",
  "exclusive",
  "upgrade",
  "retainer",
  "consulting",
  "agency",
  "sale",
  "sell",
  "revenue",
  "contract",
  "offer",
  "listing",
  "commission",
  "fee",
  "cash",
  "independent",
] as const;

export type AutonomousCareerChooserProfileId =
  | "commercial"
  | "cautious"
  | "aggressive";

interface AutonomousChooserProfile {
  id: AutonomousCareerChooserProfileId;
  intentRotation: readonly WeeklyIntentId[];
  delegationRotation: readonly DelegationPolicyId[];
  safeWeight: number;
  riskyWeight: number;
  commercialWeight: number;
  defaultOptionBonus: number;
  tieBreaker: "first" | "last";
  preferredCareerPath: GameState["scout"]["careerPath"];
  reportListingLimit: number;
  exclusiveUpgradeMultiplier: number;
  lowTierCourseReserve: number;
  highTierCourseReserve: number;
  retainerLimitOffset: number;
}

const AUTONOMOUS_CHOOSER_PROFILES: Record<
  AutonomousCareerChooserProfileId,
  AutonomousChooserProfile
> = {
  commercial: {
    id: "commercial",
    intentRotation: INTENT_ROTATION,
    delegationRotation: DELEGATION_ROTATION,
    safeWeight: 3,
    riskyWeight: -2,
    commercialWeight: 4,
    defaultOptionBonus: 2,
    tieBreaker: "first",
    preferredCareerPath: "independent",
    reportListingLimit: 2,
    exclusiveUpgradeMultiplier: 1.2,
    lowTierCourseReserve: 600,
    highTierCourseReserve: 1_500,
    retainerLimitOffset: 0,
  },
  cautious: {
    id: "cautious",
    intentRotation: [
      "balancedDesk",
      "evidenceDepth",
      "relationshipCapital",
      "assignmentDelivery",
      "discoveryBreadth",
      "evidenceDepth",
    ],
    delegationRotation: [
      "protectRelationships",
      "protectEvidence",
      "protectCoverage",
      "adaptiveDesk",
    ],
    safeWeight: 5,
    riskyWeight: -5,
    commercialWeight: 1,
    defaultOptionBonus: 8,
    tieBreaker: "first",
    preferredCareerPath: "club",
    reportListingLimit: 1,
    exclusiveUpgradeMultiplier: 1.35,
    lowTierCourseReserve: 1_000,
    highTierCourseReserve: 2_500,
    retainerLimitOffset: -1,
  },
  aggressive: {
    id: "aggressive",
    intentRotation: [
      "speculativeEdge",
      "discoveryBreadth",
      "evidenceDepth",
      "assignmentDelivery",
      "relationshipCapital",
      "speculativeEdge",
    ],
    delegationRotation: [
      "adaptiveDesk",
      "protectCoverage",
      "adaptiveDesk",
      "protectEvidence",
    ],
    safeWeight: 1,
    riskyWeight: 2,
    commercialWeight: 2,
    defaultOptionBonus: 0,
    tieBreaker: "last",
    preferredCareerPath: "independent",
    reportListingLimit: 2,
    exclusiveUpgradeMultiplier: 1.05,
    lowTierCourseReserve: 250,
    highTierCourseReserve: 800,
    retainerLimitOffset: 1,
  },
};

export interface AutonomousCareerTelemetry {
  chooserProfile: AutonomousCareerChooserProfileId;
  weeksDriven: number;
  authoredReports: number;
  listedReports: number;
  acceptedMarketplaceBids: number;
  acceptedExclusiveUpgradeBids: number;
  acceptedRetainerOffers: number;
  declinedRetainerOffers: number;
  declinedConsultingOffers: number;
  careerPathChoices: number;
  acceptedJobOffers: number;
  acceptedRenewals: number;
  coursesEnrolled: number;
  openingChoices: number;
  seasonEventChoices: number;
  seasonEventChoicesByLabel: Record<string, number>;
  seasonEventChoiceReceipts: {
    season: number; week: number; type: SeasonEvent["type"]; selected: string | null;
    wordBasedSelection?: string; evidenceWatches: number; hasContact: boolean; priorPosture?: string;
    baselineContextualSelection?: string | null;
    caseDisposition?: NonNullable<SeasonEvent["decisionContext"]>["caseDisposition"];
    deadline?: NonNullable<SeasonEvent["decisionContext"]>["deadline"];
    monthlyCashCosts?: number;
    cash: number; fatigue: number; reputation: number;
    options: Array<Pick<SeasonEventChoice, "label" | "effects" | "commitCost" | "posture"> & { trustDelta?: number }>;
  }[];
  retainerReportsSent: number;
  clientPitchesMade: number;
  employerTrialsBooked: number;
  additionalWorkReceipts: Array<{ season: number; week: number; kind: "reportDelivery" | "pitch" | "academyTrial"; clubId: string;
    contractId?: string; reportId?: string; offered?: boolean; briefId?: string; playerId?: string }>;
  narrativeChoices: number;
  narrativeAcknowledgements: number;
  consequenceChoices: number;
  meaningfulDecisions: number;
  employeesHired: number;
  employeesDismissed: number;
  officeUpgrades: number;
}

export interface AutonomousWorldHealthSnapshot {
  season: number;
  activePlayers: number;
  unsignedYouth: number;
  freeAgents: number;
  freeAgentRatio: number;
  activeLoans: number;
  activeLoanRatio: number;
  reports: number;
  observations: number;
  inboxMessages: number;
  financialBalance: number | null;
  listedReports: number;
  pendingMarketplaceBids: number;
  pendingRetainerOffers: number;
  pendingConsultingOffers: number;
  unresolvedActionBacklog: number;
  meaningfulDecisions: number;
  careerTier: number;
  careerPath: GameState["scout"]["careerPath"];
  careerPathChosen: boolean;
  completedCourses: number;
  activeRetainers: number;
  activeConsultingContracts: number;
  careerFingerprintId: string;
  careerFingerprintTitle: string;
  visibleCareerCallbackCount: number;
}

/** A discharged bankruptcy may legitimately end an earned higher-tier career at Tier 1. */
export function hasVerifiedOpeningTierProgression(
  state: Pick<GameState, "scout" | "careerChronology" | "careerRecovery" | "finances">,
  snapshots: readonly Pick<AutonomousWorldHealthSnapshot, "season" | "careerTier">[],
): boolean {
  if (state.scout.careerTier >= 2) return true;
  const qualifiedDates = snapshots.filter((snapshot) => snapshot.careerTier >= 2)
    .map((snapshot) => ({ season: snapshot.season, week: 1 }));
  for (const [tier, date] of Object.entries(state.careerChronology?.tierReachedAt ?? {})) {
    if (Number(tier) >= 2 && date) qualifiedDates.push(date);
  }
  const lastQualified = qualifiedDates.sort((a, b) => b.season - a.season || b.week - a.week)[0];
  const recovery = state.careerRecovery;
  const episodes = [...(recovery?.history ?? []), recovery?.current];
  if (episodes.some((episode) => episode?.kind === "bankruptcy" && episode.previousTier >= 2
    && (!lastQualified || isGameDateAtOrAfter(
      { season: episode.triggeredSeason, week: episode.triggeredWeek }, lastQualified,
    )))) return true;

  // Older episodes rotate out of the eight-entry history. The financial
  // ledger preserves every discharge, including its exact effective date.
  if (!lastQualified || (state.careerChronology?.peakTier ?? 1) < 2) return false;
  return state.finances?.transactions.some((entry) =>
    entry.referenceId === `distress_bankruptcy_${entry.week}_${entry.season}`
    && isGameDateAtOrAfter(entry, lastQualified),
  ) ?? false;
}

interface ReportCandidate {
  playerId: string;
  player: Player;
  observations: Observation[];
  freshObservationIds: string[];
  priorReport?: ScoutReport;
  score: number;
}

function round(value: number, precision = 3): number {
  const scale = 10 ** precision;
  return Math.round(value * scale) / scale;
}

function chooserProfile(
  profileId: AutonomousCareerChooserProfileId = "commercial",
): AutonomousChooserProfile {
  return AUTONOMOUS_CHOOSER_PROFILES[profileId];
}

function createTelemetry(
  profileId: AutonomousCareerChooserProfileId,
): AutonomousCareerTelemetry {
  return {
    chooserProfile: profileId,
    weeksDriven: 0,
    authoredReports: 0,
    listedReports: 0,
    acceptedMarketplaceBids: 0,
    acceptedExclusiveUpgradeBids: 0,
    acceptedRetainerOffers: 0,
    declinedRetainerOffers: 0,
    declinedConsultingOffers: 0,
    careerPathChoices: 0,
    acceptedJobOffers: 0,
    acceptedRenewals: 0,
    coursesEnrolled: 0,
    openingChoices: 0,
    seasonEventChoices: 0,
    seasonEventChoicesByLabel: {},
    seasonEventChoiceReceipts: [],
    retainerReportsSent: 0,
    clientPitchesMade: 0,
    employerTrialsBooked: 0,
    additionalWorkReceipts: [],
    narrativeChoices: 0,
    narrativeAcknowledgements: 0,
    consequenceChoices: 0,
    meaningfulDecisions: 0,
    employeesHired: 0,
    employeesDismissed: 0,
    officeUpgrades: 0,
  };
}

function recordMeaningfulDecision(
  telemetry: AutonomousCareerTelemetry,
  key:
    | "acceptedMarketplaceBids"
    | "acceptedExclusiveUpgradeBids"
    | "acceptedRetainerOffers"
    | "retainerReportsSent"
    | "clientPitchesMade"
    | "employerTrialsBooked"
    | "declinedRetainerOffers"
    | "declinedConsultingOffers"
    | "careerPathChoices"
    | "acceptedJobOffers"
    | "acceptedRenewals"
    | "coursesEnrolled"
    | "openingChoices"
    | "seasonEventChoices"
    | "narrativeChoices"
    | "narrativeAcknowledgements"
    | "consequenceChoices",
): void {
  telemetry[key] += 1;
  telemetry.meaningfulDecisions += 1;
}

function scheduleIndex(state: GameState): number {
  return Math.max(0, (state.currentSeason - 1) * 64 + state.currentWeek - 1);
}

function chooseWeeklyIntent(
  state: GameState,
  telemetry: AutonomousCareerTelemetry,
): WeeklyIntentId {
  const rotation = chooserProfile(telemetry.chooserProfile).intentRotation;
  return rotation[scheduleIndex(state) % rotation.length];
}

function chooseDelegationPolicy(
  state: GameState,
  telemetry: AutonomousCareerTelemetry,
): DelegationPolicyId {
  const rotation = chooserProfile(telemetry.chooserProfile).delegationRotation;
  return rotation[scheduleIndex(state) % rotation.length];
}

function buildPriorities(
  state: GameState,
  telemetry: AutonomousCareerTelemetry,
): QuickScoutPriorities {
  const intent = chooseWeeklyIntent(state, telemetry);
  const observedCounts = new Map<string, number>();
  for (const observation of Object.values(state.observations)) {
    if (observation.scoutId !== state.scout.id) continue;
    observedCounts.set(observation.playerId, (observedCounts.get(observation.playerId) ?? 0) + 1);
  }
  const due = retainerWorkByDeadline(state)[0]?.brief;
  const briefTargets = due ? new Set([...observedCounts.keys()].filter(id => fitsRetainerBrief(state, id, due))) : undefined;
  const targetPlayerIds = [...observedCounts.entries()]
    .sort((left, right) => Number(briefTargets?.has(right[0]) ?? false) - Number(briefTargets?.has(left[0]) ?? false)
      || right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 3)
    .map(([playerId]) => playerId);
  return {
    targetPlayerIds,
    trainWeakSkills: intent === "balancedDesk",
    maintainContacts: intent !== "evidenceDepth" && intent !== "speculativeEdge",
    writeReports: intent !== "discoveryBreadth" && intent !== "relationshipCapital",
  };
}

function scoreText(...parts: Array<string | undefined>): string {
  return parts
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .toLowerCase();
}

function needsBroaderEmploymentPortfolio(state: GameState, profile: AutonomousCareerChooserProfileId): boolean {
  if (profile !== "cautious" || state.scout.careerPath !== "independent" || state.scout.careerPathChosen
    || state.scout.careerTier !== 1 || !state.scout.reportsSubmitted || !state.finances) return false;
  return attemptCareerTierAdvancement(state.scout, state.finances, "independentMilestone", state).decision.blockers.includes("reports");
}

/** A scout preparing for employment can use a genuine day on an under-covered case. */
export function planEmploymentPortfolioFollowUp(state: GameState, profile: AutonomousCareerChooserProfileId, available: Activity[]) {
  if (!needsBroaderEmploymentPortfolio(state, profile) || isWeekPlanningLocked(state)) return;
  const followUp = available.find(activity => activity.type === "followUpSession");
  if (!followUp?.targetPool) return;
  const filed = new Set(Object.values(state.reports).filter(report => report.scoutId === state.scout.id).map(report => report.playerId));
  const youth = new Set(Object.values(state.unsignedYouth).filter(person => !person.placed && !person.retired).map(person => person.player.id));
  const observed = new Map<string, Observation[]>();
  for (const observation of Object.values(state.observations)) {
    if (observation.scoutId !== state.scout.id || filed.has(observation.playerId) || !youth.has(observation.playerId)) continue;
    const prior = observed.get(observation.playerId) ?? [];
    prior.push(observation);
    observed.set(observation.playerId, prior);
  }
  const options = followUp.targetPool.map(target => ({ target, sources: getFreshReportObservationIds(observed.get(target.id) ?? []).length }))
    .filter(option => option.sources > 0 && option.sources < 3)
    .sort((a, b) => b.sources - a.sources || a.target.id.localeCompare(b.target.id));
  const target = options[0]?.target;
  if (!target || state.schedule.activities.some(activity => activity?.type === "followUpSession" && activity.targetId === target.id)) return;
  const activity: Activity = { type: "followUpSession", slots: followUp.slots, targetId: target.id, description: `Follow up on ${target.name}` };
  const replaceDay = state.schedule.activities.findIndex(booked => booked?.type === "followUpSession" && booked.slots === 1
    && !booked.eyeTestFollowUp && !booked.scoutPractice && !booked.caseObligationId && !booked.briefId
    && !booked.scoutingQuestionId && !booked.scoutingQuestionIds?.length && !!booked.targetId && filed.has(booked.targetId));
  const dayIndex = replaceDay >= 0 ? replaceDay : state.schedule.activities.findIndex(booked => !booked);
  if (dayIndex < 0) return;
  const schedule = replaceDay >= 0 ? removeActivity(state.schedule, replaceDay) : state.schedule;
  if (canScheduleActivity(schedule, activity, dayIndex, state.scout)) return { dayIndex, activity };
}

function profileChoiceScore(
  text: string,
  profileId: AutonomousCareerChooserProfileId,
): number {
  const profile = chooserProfile(profileId);
  let score = 0;
  for (const hint of SAFE_OPTION_HINTS) {
    if (text.includes(hint)) score += profile.safeWeight;
  }
  for (const hint of RISKY_OPTION_HINTS) {
    if (text.includes(hint)) score += profile.riskyWeight;
  }
  for (const hint of COMMERCIAL_OPTION_HINTS) {
    if (text.includes(hint)) score += profile.commercialWeight;
  }
  return score;
}

export function chooseAutonomousOptionIndex(
  choices: Array<{ label?: string; description?: string; effect?: string }>,
  profileId: AutonomousCareerChooserProfileId = "commercial",
): number {
  if (choices.length === 0) return 0;
  const profile = chooserProfile(profileId);
  let bestIndex = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const [index, choice] of choices.entries()) {
    const score = profileChoiceScore(
      scoreText(choice.label, choice.description, choice.effect),
      profileId,
    );
    const beatsTie = score === bestScore
      && profile.tieBreaker === "last"
      && index > bestIndex;
    if (score > bestScore || beatsTie) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestIndex;
}

export function chooseAutonomousDecisionOption(
  decision: DecisionRecord,
  profileId: AutonomousCareerChooserProfileId,
): DecisionOption {
  const profile = chooserProfile(profileId);
  let best = decision.options[0];
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestIndex = 0;
  for (const [index, option] of decision.options.entries()) {
    const score = profileChoiceScore(
      scoreText(option.id, option.label, ...option.knownTradeoffs),
      profileId,
    ) + (
      decision.defaultOptionId === option.id
        ? profile.defaultOptionBonus
        : 0
    );
    const beatsTie = score === bestScore
      && profile.tieBreaker === "last"
      && index > bestIndex;
    if (score > bestScore || beatsTie) {
      best = option;
      bestScore = score;
      bestIndex = index;
    }
  }
  return best;
}

function clearWeekSchedule(): void {
  const store = useGameStore.getState();
  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    store.unscheduleActivity(dayIndex);
  }
}

/** Choose from the same academy shortlist the planner shows, using public need. */
export function chooseAutonomousPlacementDestination(state: GameState, playerId: string): string | undefined {
  const options = getPlacementPitchOptions(state, playerId);
  if (!options) return undefined;
  const { youth, clubs: eligible } = options;
  const needsPosition = (clubId: string) => Object.values(state.youthRecruitmentBriefs ?? {}).some((brief) =>
    brief.clubId === clubId && brief.status === "open" && brief.maxAge >= youth.player.age
    && (brief.expiresSeason > state.currentSeason ||
      (brief.expiresSeason === state.currentSeason && brief.expiresWeek > state.currentWeek))
    && brief.requiredPositions.some((position) => position === youth.player.position || youth.player.secondaryPositions.includes(position)));
  const provenClients = new Set((state.finances?.clientRelationships ?? [])
    .filter(client => client.status === "active" && client.totalReportsDelivered > 0).map(client => client.clubId));
  const ranked = eligible.map(club => {
    const competing = countPlacementPositionCompetition(state, club, youth.player.position);
    const score = (needsPosition(club.id) ? 35 : 0) + club.youthAcademyRating + (provenClients.has(club.id) ? 2 : 0)
      - Math.min(8, competing) * (youth.player.age >= 16 ? 5 : 2);
    const tie = createRNG([state.seed, youth.player.id, club.id, "same-route-fit"].join("/")).next();
    return { id: club.id, score, tie };
  });
  return ranked.sort((a, b) => b.score - a.score || b.tie - a.tie)[0]?.id;
}

/** Finish an already selected pitch; never create additional work or add resources. */
export function completeScheduledPlacementDestinations(): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state || isWeekPlanningLocked(state)) return;
  for (const { activity, dayIndex } of getScheduledActivityInstances(state.schedule)) {
    if (activity.type !== "writePlacementReport" || !activity.targetId || activity.destinationClubId) continue;
    const destinationClubId = chooseAutonomousPlacementDestination(state, activity.targetId);
    if (!destinationClubId) continue;
    store.scheduleActivity({ ...activity, destinationClubId }, dayIndex);
    const placed = useGameStore.getState().gameState?.schedule.activities[dayIndex];
    if (!placed || placed.instanceId !== activity.instanceId || placed.destinationClubId !== destinationClubId) {
      throw new Error([
        `Autonomous placement destination could not preserve its scheduled activity at S${state.currentSeason} W${state.currentWeek}, day ${dayIndex + 1}.`,
        `Expected ${activity.instanceId} at ${destinationClubId}, found ${placed?.instanceId ?? "empty"} at ${placed?.destinationClubId ?? "none"}.`,
        `Fatigue ${state.scout.fatigue}, recovery ${state.finances?.bankruptcyRecoveryCooldown ?? 0}, calendar completed ${state.schedule.completed}.`,
      ].join(" "));
    }
  }
}

function ensureScheduledWork(): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state) return;
  if (state.schedule.activities.some((activity) => activity !== null)) return;
  const restActivity: Activity = {
    type: "rest",
    slots: 1,
    description: "Autonomous recovery day",
  };
  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    store.scheduleActivity(restActivity, dayIndex);
  }
}

export function ensureCourseStudyScheduled(): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state?.finances?.activeEnrollment) return;
  if (state.schedule.activities.some((activity) => activity?.type === "study")) return;

  const studyDay = state.schedule.activities.length - 1;
  store.unscheduleActivity(studyDay);
  store.scheduleActivity({
    type: "study",
    slots: 1,
    description: "Autonomous course study",
  }, studyDay);
}

function chooseDayInteraction(
  activity: Activity | null,
  observations: Array<{ playerId: string }>,
): { optionId: "scan" | "focus" | "network"; focusedPlayerIds?: string[] } {
  if (!activity) return { optionId: "scan" };
  const focusedPlayerIds = observations.slice(0, 2).map((entry) => entry.playerId);
  switch (activity.type) {
    case "networkMeeting":
    case "parentCoachMeeting":
    case "agentShowcase":
    case "contractNegotiation":
      return { optionId: "network" };
    case "writeReport":
    case "writePlacementReport":
    case "followUpSession":
    case "deepVideoAnalysis":
    case "oppositionAnalysis":
    case "academyVisit":
      return { optionId: "focus", focusedPlayerIds };
    case "rest":
    case "study":
      return { optionId: "scan" };
    default:
      return focusedPlayerIds.length > 0
        ? { optionId: "focus", focusedPlayerIds }
        : { optionId: "scan" };
  }
}

function compareReportRecency(left: ScoutReport, right: ScoutReport): number {
  return left.submittedSeason - right.submittedSeason
    || left.submittedWeek - right.submittedWeek
    || (left.revision ?? 1) - (right.revision ?? 1)
    || left.id.localeCompare(right.id);
}

function getReportCandidates(state: GameState): ReportCandidate[] {
  const grouped = new Map<string, Observation[]>();
  for (const observation of Object.values(state.observations)) {
    if (observation.scoutId !== state.scout.id) continue;
    const bucket = grouped.get(observation.playerId) ?? [];
    bucket.push(observation);
    grouped.set(observation.playerId, bucket);
  }

  const unsignedYouthByPlayerId = new Map(
    Object.values(state.unsignedYouth ?? {}).map((entry) => [entry.player.id, entry] as const),
  );
  const latestGeneralReportByPlayerId = new Map<string, ScoutReport>();
  for (const report of Object.values(state.reports)) {
    if (report.scoutId !== state.scout.id || report.briefId !== undefined) continue;
    const current = latestGeneralReportByPlayerId.get(report.playerId);
    if (!current || compareReportRecency(report, current) > 0) {
      latestGeneralReportByPlayerId.set(report.playerId, report);
    }
  }
  const candidates: ReportCandidate[] = [];
  for (const [playerId, observations] of grouped.entries()) {
    const player = state.players[playerId]
      ?? state.retiredPlayers?.[playerId]
      ?? state.unsignedYouth[playerId]?.player
      ?? unsignedYouthByPlayerId.get(playerId)?.player;
    if (!player) continue;
    const priorReport = latestGeneralReportByPlayerId.get(playerId);
    const freshObservationIds = getFreshReportObservationIds(observations, priorReport);
    const minimumFresh = priorReport ? 2 : 3;
    if (freshObservationIds.length < minimumFresh || observations.length < 3) continue;
    const unsignedYouth = unsignedYouthByPlayerId.get(playerId);
    const score = freshObservationIds.length * 12
      + observations.length * 5
      + (unsignedYouth?.buzzLevel ?? 0)
      + (priorReport ? 0 : 10);
    candidates.push({
      playerId,
      player,
      observations: [...observations].sort((left, right) =>
        left.season - right.season
        || left.week - right.week
        || left.id.localeCompare(right.id)
      ),
      freshObservationIds,
      priorReport,
      score,
    });
  }

  return candidates.sort((left, right) => right.score - left.score || left.playerId.localeCompare(right.playerId));
}

function attributeSummary(
  observations: Observation[],
): { strengths: string[]; weaknesses: string[] } {
  const aggregate = new Map<string, { total: number; count: number }>();
  for (const observation of observations) {
    for (const reading of observation.attributeReadings) {
      const current = aggregate.get(reading.attribute) ?? { total: 0, count: 0 };
      current.total += reading.perceivedValue;
      current.count += 1;
      aggregate.set(reading.attribute, current);
    }
  }

  const ranked = [...aggregate.entries()]
    .map(([attribute, value]) => ({
      attribute,
      average: value.total / Math.max(1, value.count),
      count: value.count,
    }))
    .sort((left, right) => right.average - left.average || right.count - left.count);

  const strengths = ranked.slice(0, 3).map((entry) => entry.attribute.replace(/([A-Z])/g, " $1").trim());
  const weaknesses = [...ranked]
    .reverse()
    .slice(0, 2)
    .map((entry) => entry.attribute.replace(/([A-Z])/g, " $1").trim());

  return {
    strengths: strengths.length > 0 ? strengths : ["Competitive mentality", "Technical base"],
    weaknesses: weaknesses.length > 0 ? weaknesses : ["Needs another live sample"],
  };
}

function buildReportSubmission(candidate: ReportCandidate): {
  conviction: ConvictionLevel;
  summary: string;
  strengths: string[];
  weaknesses: string[];
} {
  const { strengths, weaknesses } = attributeSummary(candidate.observations);
  const conviction: ConvictionLevel = candidate.observations.length >= 6
    ? "strongRecommend"
    : "recommend";
  return {
    conviction,
    summary: `${candidate.player.firstName} ${candidate.player.lastName} now has ${candidate.observations.length} direct observations across varied contexts. The evidence base is strong enough for a professional recommendation and a clear next-action conversation.`,
    strengths,
    weaknesses,
  };
}

function authorReports(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  let state = store.gameState;
  if (!state) return;

  const activeAgencyStaff = (state.finances?.employees ?? []).filter((emp) => !emp.onLeave).length;
  const maxReportsThisWeek = state.scout.careerPathChosen ? 2 + Math.min(2, activeAgencyStaff) : 1;
  const ready = getReportCandidates(state);
  const due = retainerWorkByDeadline(state)[0]?.brief;
  if (due) {
    const current = state;
    const inBrief = new Set(ready.filter(candidate => fitsRetainerBrief(current, candidate.playerId, due)).map(candidate => candidate.playerId));
    ready.sort((a, b) => Number(inBrief.has(b.playerId)) - Number(inBrief.has(a.playerId)));
  }
  const clubScoutId = state.scout.id;
  const clubSeason = state.currentSeason;
  const needsClubFreshCases = state.scout.careerPath === "club"
    && Object.values(state.reports).filter(
      (report) => report.scoutId === clubScoutId
        && report.submittedSeason === clubSeason
        && (report.revision ?? 1) === 1,
    ).length < 8;
  if (needsBroaderEmploymentPortfolio(state, telemetry.chooserProfile) || needsClubFreshCases) {
    ready.sort((a, b) => Number(!!a.priorReport) - Number(!!b.priorReport));
  }
  const candidates = ready.slice(0, maxReportsThisWeek);
  for (const candidate of candidates) {
    const beforeCount = Object.keys(state.reports).length;
    const submission = buildReportSubmission(candidate);
    store.startReport(candidate.playerId);
    store.submitReport(
      submission.conviction,
      submission.summary,
      submission.strengths,
      submission.weaknesses,
    );
    state = useGameStore.getState().gameState;
    if (!state) return;
    if (Object.keys(state.reports).length > beforeCount) {
      telemetry.authoredReports += 1;
    }
  }
}

/** A dedicated case policy can file its chosen target using the same evidence gates and prose. */
export function authorAutonomousReportForPlayer(
  playerId: string,
  telemetry: AutonomousCareerTelemetry,
): ScoutReport | undefined {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state) return undefined;
  const candidate = getReportCandidates(state).find((entry) => entry.playerId === playerId);
  if (!candidate) return undefined;
  const beforeIds = new Set(Object.keys(state.reports));
  const submission = buildReportSubmission(candidate);
  store.startReport(candidate.playerId);
  store.submitReport(submission.conviction, submission.summary, submission.strengths, submission.weaknesses);
  const filed = Object.values(useGameStore.getState().gameState?.reports ?? {}).find((report) =>
    report.playerId === playerId && report.scoutId === state.scout.id && !beforeIds.has(report.id));
  if (filed) telemetry.authoredReports += 1;
  return filed;
}

function listingPriceForReport(report: ScoutReport): number {
  return Math.max(200, Math.round(report.qualityScore * 10));
}

export function listFreshReports(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state || !state.finances || state.scout.careerPath !== "independent") return;
  const profile = chooserProfile(telemetry.chooserProfile);

  const listings = state.finances.reportListings ?? [];
  // The weekly shop window showcases fresh report versions. A sale on an
  // earlier listing permanently disqualifies that version from relisting.
  const alreadyListedReportIds = new Set(listings.map((listing) => listing.reportId));
  const latestReports = selectLatestReportsByCase(Object.values(state.reports))
    .filter((report) => report.scoutId === state.scout.id)
    .filter((report) => report.qualityScore >= 45)
    .filter((report) => !alreadyListedReportIds.has(report.id));

  let opened = 0;
  for (const report of latestReports) {
    if (opened === profile.reportListingLimit) break;
    store.listReportForSale(
      report.id,
      listingPriceForReport(report),
      false,
      report.intendedClubId,
    );
    const activeListing = useGameStore.getState().gameState?.finances?.reportListings
      .some((listing) => listing.reportId === report.id && listing.status === "active");
    if (activeListing) {
      opened += 1;
      telemetry.listedReports += 1;
    }
  }

  if (store.pendingListingReportId) {
    store.dismissPendingListing();
  }
}

function chooseBestPendingBid(
  listing: ReportListing,
  telemetry: AutonomousCareerTelemetry,
): {
  bid: MarketplaceBid;
  exclusiveUpgrade: boolean;
} | null {
  const profile = chooserProfile(telemetry.chooserProfile);
  const pending = listing.bids.filter((bid) => bid.status === "pending");
  if (pending.length === 0) return null;

  const standard = pending
    .filter((bid) => !bid.isExclusiveUpgrade)
    .sort((left, right) => right.amount - left.amount || left.id.localeCompare(right.id))[0];
  const upgrade = pending
    .filter((bid) => bid.isExclusiveUpgrade)
    .sort((left, right) => right.amount - left.amount || left.id.localeCompare(right.id))[0];

  if (
    upgrade
    && (!standard || upgrade.amount >= standard.amount * profile.exclusiveUpgradeMultiplier)
  ) {
    return { bid: upgrade, exclusiveUpgrade: true };
  }
  if (standard) {
    return { bid: standard, exclusiveUpgrade: false };
  }
  if (upgrade) {
    return { bid: upgrade, exclusiveUpgrade: true };
  }
  return null;
}

export function resolveCommercialInbox(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state || !state.finances) return;

  const listingIdsWithPendingBids = state.finances.reportListings
    .filter((listing) => listing.bids.some((bid) => bid.status === "pending"))
    .map((listing) => listing.id);
  for (const listingId of listingIdsWithPendingBids) {
    // Non-exclusive listings can receive several simultaneously valid buyers.
    // Refresh after each store action and drain the bounded queue; accepting
    // only one bid per listing allowed supply to outpace the certification
    // player's weekly inbox review.
    for (let decisionCount = 0; decisionCount < 64; decisionCount += 1) {
      const currentState = useGameStore.getState().gameState;
      const currentListing = currentState?.finances?.reportListings.find(
        (listing) => listing.id === listingId,
      );
      if (!currentListing) break;
      const pendingBefore = currentListing.bids.filter((bid) => bid.status === "pending").length;
      const choice = chooseBestPendingBid(currentListing, telemetry);
      if (!choice) break;
      if (choice.exclusiveUpgrade) {
        store.acceptExclusiveUpgradeBid(choice.bid.id);
      } else {
        store.acceptMarketplaceBid(choice.bid.id);
      }
      const refreshedListing = useGameStore.getState().gameState?.finances?.reportListings.find(
        (listing) => listing.id === listingId,
      );
      const pendingAfter = refreshedListing?.bids.filter(
        (bid) => bid.status === "pending",
      ).length ?? 0;
      if (pendingAfter >= pendingBefore) break;
      recordMeaningfulDecision(telemetry, choice.exclusiveUpgrade ? "acceptedExclusiveUpgradeBids" : "acceptedMarketplaceBids");
    }
  }
}

function fitsRetainerBrief(state: GameState, playerId: string, brief: RetainerBrief): boolean {
  const person = resolvePlayerEntity(state, playerId);
  if (!person || person.isRetired || !brief.targetPositions.includes(person.player.position)
    || person.player.age < brief.ageRange[0] || person.player.age > brief.ageRange[1]) return false;
  if (!brief.country) return true;
  const club = state.clubs[person.player.clubId];
  const country = person.unsignedYouth?.country ?? (club && state.leagues[club.leagueId]?.country);
  return normalizeCountryKey(country) === normalizeCountryKey(brief.country);
}

function retainerWorkByDeadline(state: GameState): RetainerContract[] {
  const date = { season: state.currentSeason, week: state.currentWeek };
  return (state.finances?.retainerContracts ?? []).filter(contract => retainerHasDeliveryWindow(contract, date)
    && contract.reportsDeliveredThisMonth < contract.requiredReportsPerMonth)
    .sort((a, b) => (a.nextSettlementSeason ?? Infinity) - (b.nextSettlementSeason ?? Infinity)
      || (a.nextSettlementWeek ?? Infinity) - (b.nextSettlementWeek ?? Infinity)
      || Number(b.status === "suspended") - Number(a.status === "suspended") || a.id.localeCompare(b.id));
}

export function deliverDueRetainerReports(telemetry: AutonomousCareerTelemetry): void {
  const state = useGameStore.getState().gameState;
  if (state?.scout.careerPath !== "independent" || state.scout.careerPathChosen !== true) return;
  for (const contract of retainerWorkByDeadline(state)) {
    const remaining = contract.requiredReportsPerMonth - contract.reportsDeliveredThisMonth;
    for (let i = 0; i < remaining; i += 1) {
      const current = useGameStore.getState().gameState;
      if (!current) break;
      const report = eligibleRetainerReports(current, contract.id)
        .sort((a, b) => b.qualityScore - a.qualityScore || a.id.localeCompare(b.id))[0];
      if (!report) break;
      useGameStore.getState().deliverRetainerReport(contract.id, report.id);
      const receipt = useGameStore.getState().gameState?.reports[report.id]?.retainerDelivery;
      if (receipt?.contractId !== contract.id || receipt.week !== current.currentWeek || receipt.season !== current.currentSeason) break;
      recordMeaningfulDecision(telemetry, "retainerReportsSent");
      telemetry.additionalWorkReceipts.push({ ...receipt, reportId: report.id, kind: "reportDelivery" });
    }
  }
}

function pitchForServiceableRetainer(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  const finances = state?.finances;
  if (!state || !finances || !state.scout.careerPathChosen || state.scout.careerPath !== "independent"
    || state.scout.careerTier < 2 || (finances.pendingRetainerOffers?.length ?? 0)
    || isForcedRestRequired(state.scout.fatigue)
    || finances.balance < chooserProfile(telemetry.chooserProfile).highTierCourseReserve + CLIENT_PITCH_COST) return;
  const activeRetainers = (finances.retainerContracts ?? []).filter(contract => contract.status !== "cancelled").length;
  const desiredPitchRetainers = telemetry.chooserProfile === "aggressive" && state.scout.careerTier >= 3 ? 2 : 1;
  if (activeRetainers >= desiredPitchRetainers) return;
  const date = { season: state.currentSeason, week: state.currentWeek };
  if (finances.clientPitchHistory?.some(pitch => !isGameDateAtOrAfter(date, pitch.eligibleAt))) return;
  const contacts = Object.values(state.contacts ?? {});
  const shareable = Object.values(state.reports ?? {}).filter(report => report.scoutId === state.scout.id && !report.retainerDelivery
    && !report.creditedClientClubId && !report.staffVacancySource && report.qualityScore >= 60);
  if (!shareable.length) return;
  const clubs = Object.values(state.clubs ?? {}).filter(club => !isClubBlacklisted(finances, club.id))
    .map(club => ({ club, referral: contacts.some(contact => canIntroduceAtClub(contact, club, date)) }))
    .sort((a, b) => Number(b.referral) - Number(a.referral) || a.club.id.localeCompare(b.club.id));
  for (const { club, referral } of clubs) {
    const brief = buildYouthRetainerBrief(club, state.players, club.reputation >= 40 ? 2 : 1);
    if (!shareable.some(report => fitsRetainerBrief(state, report.playerId, brief))
      || !reportsMatchingRetainerBrief(state, club.id, brief).length) continue;
    if (!referral && !selectShowcaseReport(state, club.id)) continue;
    store.pitchToClient(club.id, referral ? "referral" : "showcase");
    const next = useGameStore.getState().gameState?.finances;
    if (!next?.clientPitchHistory?.some(pitch => pitch.clubId === club.id
      && pitch.pitchedAt.week === date.week && pitch.pitchedAt.season === date.season)) return;
    recordMeaningfulDecision(telemetry, "clientPitchesMade");
    telemetry.additionalWorkReceipts.push({ ...date, kind: "pitch", clubId: club.id,
      offered: next.pendingRetainerOffers.some(offer => offer.clubId === club.id) });
    return;
  }
}

function resolveAgencyOffers(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state || !state.finances) return;
  const profile = chooserProfile(telemetry.chooserProfile);

  const finances = state.finances;
  const liveRetainers = finances.retainerContracts.filter((contract) => contract.status !== "cancelled");
  const activeRetainers = liveRetainers.length;
  const activeStaff = (finances.employees ?? []).filter((emp) => !emp.onLeave).length;
  const profileCap = state.scout.careerTier >= 4 ? 3 : state.scout.careerTier >= 3 ? 2 : 1;
  const effectiveOffset = profile.retainerLimitOffset > 0
    ? (activeStaff >= 2 ? profile.retainerLimitOffset : 0)
    : profile.retainerLimitOffset;
  const maxRetainers = Math.max(1, Math.min(3, profileCap + effectiveOffset));
  let accepted = activeRetainers;
  let committedMonthlyReports = liveRetainers.reduce((sum, c) => sum + c.requiredReportsPerMonth, 0);
  const monthlyReportBudget = 8 + activeStaff * 3;

  const independent = state.scout.careerPathChosen === true && state.scout.careerPath === "independent";
  const offers = independent ? (finances.pendingRetainerOffers ?? []).map(contract => ({
    contract, ready: eligibleRetainerOfferReports(state, contract).length,
  })).sort((a, b) => b.ready - a.ready) : [];
  for (const { contract, ready } of offers) {
    const withinWorkload = telemetry.chooserProfile !== "aggressive"
      || accepted === 0
      || committedMonthlyReports + contract.requiredReportsPerMonth <= monthlyReportBudget;
    if (accepted < maxRetainers && ready > 0 && withinWorkload) {
      store.acceptRetainerContract(contract);
      if (useGameStore.getState().gameState?.finances?.retainerContracts.some(current => current.id === contract.id)) {
        accepted += 1;
        committedMonthlyReports += contract.requiredReportsPerMonth;
        recordMeaningfulDecision(telemetry, "acceptedRetainerOffers");
      }
    } else if (accepted >= maxRetainers || !withinWorkload) {
      store.declineRetainerOffer(contract.id);
      if (!useGameStore.getState().gameState?.finances?.pendingRetainerOffers.some(offer => offer.id === contract.id)) {
        recordMeaningfulDecision(telemetry, "declinedRetainerOffers");
      }
    }
  }

  for (const contract of [...(finances.pendingConsultingOffers ?? [])]) {
    store.declineConsultingOffer(contract.id);
    if (!useGameStore.getState().gameState?.finances?.pendingConsultingOffers.some(offer => offer.id === contract.id)) {
      recordMeaningfulDecision(telemetry, "declinedConsultingOffers");
    }
  }
}

function bookOpenAcademyTrial(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (state?.scout.careerPath !== "club" || state.scout.fatigue >= 65 || isWeekPlanningLocked(state)) return;
  const footprint = { type: "academyTrialDay", slots: ACTIVITY_SLOT_COSTS.academyTrialDay, description: "Academy trial" } as const;
  const day = state.schedule.activities.findIndex((_activity, index) =>
    canScheduleActivity(state.schedule, footprint, index, state.scout));
  if (day < 0) return;
  const date = { season: state.currentSeason, week: state.currentWeek };
  for (const brief of Object.values(state.youthRecruitmentBriefs)) {
    if ((brief.employerChoice && brief.employerChoice.kind !== "trial") || !isLiveEmployerVacancy(state, brief)) continue;
    const due = { season: brief.expiresSeason, week: brief.expiresWeek };
    const lead = gameWeeksBetween(state.fixtures, date, due);
    if (lead < 2 || lead > 4) continue;
    const prospect = employerVacancyCandidates(state, brief).find(candidate =>
      (!brief.employerChoice || brief.employerChoice.playerId === candidate.player.id)
      && !brief.employerTrials?.[candidate.player.id] && candidateWatches(state, candidate.player.id).length > 0);
    if (!prospect) continue;
    if (state.finances?.ordinaryFixtureBookings?.some(booking =>
      booking.eventId === prospect.player.id && booking.mode !== "coAttend")) continue;
    store.chooseAcademyCandidate(brief.id, "trial", prospect.player.id);
    const trial = store.getAvailableCalendarActivities().find(activity =>
      activity.type === "academyTrialDay" && activity.employerTrialBriefId === brief.id && activity.targetId === prospect.player.id);
    if (!trial) return;
    store.scheduleActivity(trial, day);
    const current = useGameStore.getState().gameState;
    const booked = current?.schedule.activities[day];
    if (booked?.employerTrialBriefId !== brief.id || booked.targetId !== prospect.player.id
      || current?.youthRecruitmentBriefs[brief.id]?.employerChoice?.playerId !== prospect.player.id) return;
    recordMeaningfulDecision(telemetry, "employerTrialsBooked");
    telemetry.additionalWorkReceipts.push({ ...date, kind: "academyTrial", clubId: brief.clubId,
      briefId: brief.id, playerId: prospect.player.id });
    return;
  }
}

export function reviewActionableInbox(): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state?.inbox?.length) return;

  // The autonomous career represents a player who reviews their inbox every
  // week. Resolvable decisions are handled first; remaining live notices
  // (directives, assignments, access windows, and negotiations) are read and
  // deliberately carried forward instead of accumulating as unseen work.
  for (const message of reconcileInboxActionRequirements(state)
    .filter((candidate) => candidate.actionRequired && !candidate.read)) {
    store.markMessageRead(message.id);
  }
}

function chooseCareerPathIfReady(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state || !state.finances) return;
  const preferredPath = chooserProfile(telemetry.chooserProfile).preferredCareerPath;
  if (!state.scout.careerPathChosen) {
    if (!canChooseCareerPath(state.scout, state.finances, state)) return;
    store.chooseCareerPath(preferredPath);
    const scout = useGameStore.getState().gameState?.scout;
    if (scout?.careerPathChosen && scout.careerPath === preferredPath) {
      recordMeaningfulDecision(telemetry, "careerPathChoices");
    }
    return;
  }

  if (preferredPath !== "club" || isCareerRecoveryBlockingOffers(state)) return;
  // An employed cautious scout renews with the current club. A released scout
  // can take a fresh offer at their level when the same Career panel allows it.
  const employed = state.scout.careerPath === "club";
  const contract = state.scout.employmentContract;
  const eligible = state.jobOffers.filter((offer) => {
    if (!canAcceptJobOffer(offer, state.currentWeek, state.currentSeason)) return false;
    if (employed) return Boolean(offer.renewalOfContractId && offer.renewalOfContractId === contract?.id
      && offer.clubId === state.scout.currentClubId);
    return !offer.renewalOfContractId && offer.tier >= state.scout.careerTier;
  });
  const offer = eligible.sort((a, b) => b.contractLength - a.contractLength || b.salary - a.salary
    || a.id.localeCompare(b.id))[0];
  if (!offer) return;

  store.acceptJob(offer.id);
  const result = useGameStore.getState().gameState;
  if (result?.scout.currentClubId === offer.clubId && result.scout.employmentContract?.status === "active"
    && !result.jobOffers.some((pending) => pending.id === offer.id)) {
    recordMeaningfulDecision(telemetry, employed ? "acceptedRenewals" : "acceptedJobOffers");
  }
}

function nextCourseToEnroll(
  state: GameState,
  telemetry: AutonomousCareerTelemetry,
): string | null {
  if (!state.finances || state.finances.activeEnrollment) return null;
  const profile = chooserProfile(telemetry.chooserProfile);
  const completed = new Set(state.finances.completedCourses);
  for (const courseId of COURSE_PRIORITY) {
    if (completed.has(courseId)) continue;
    const course = COURSE_CATALOG.find((candidate) => candidate.id === courseId);
    if (!course) continue;
    if (state.scout.careerTier < course.minTier) continue;
    if (course.prerequisites.some((prerequisite) => !completed.has(prerequisite))) continue;
    const reserve = state.scout.careerTier >= 3
      ? profile.highTierCourseReserve
      : profile.lowTierCourseReserve;
    if ((state.finances.balance ?? 0) < course.cost + reserve) continue;
    return courseId;
  }
  return null;
}

function enrollCourseIfAffordable(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state) return;
  const courseId = nextCourseToEnroll(state, telemetry);
  if (!courseId) return;
  const beforeEnrollment = state.finances?.activeEnrollment?.courseId;
  store.enrollInCourse(courseId);
  const afterState = useGameStore.getState().gameState;
  if (afterState?.finances?.activeEnrollment?.courseId === courseId && beforeEnrollment !== courseId) {
    recordMeaningfulDecision(telemetry, "coursesEnrolled");
  }
}

const SEASON_POLICY_WEIGHTS = {
  commercial: { standing: 4, fatigue: 0.55, trust: 1.35, feeUnit: 28 },
  cautious: { standing: 2.1, fatigue: 1.35, trust: 2.8, feeUnit: 25 },
  aggressive: { standing: 6, fatigue: 0.65, trust: 0.9, feeUnit: 95 },
} as const;

/** Evaluate the displayed terms, including when leaving the calendar unchanged is preferable. */
export function chooseContextualSeasonEvent(
  state: GameState, event: SeasonEvent, profile: AutonomousCareerChooserProfileId,
  scoring: "adaptive" | "previous" = "adaptive",
): { choice: SeasonEventChoice; index: number } | undefined {
  const options = getSeasonEventChoiceOptions(event).filter(({ choice }) => !seasonEventChoiceBlockReason(state, choice));
  if (options.length === 0) return undefined;
  if (!event.decisionContext) return options[chooseAutonomousOptionIndex(options.map(({ choice }) => choice), profile)];

  const weights = SEASON_POLICY_WEIGHTS[profile];
  const { reputation, fatigue } = state.scout;
  const clamp = (value: number) => Math.max(0, Math.min(100, value));
  const cash = state.finances?.balance ?? 0;
  const assessPressure = scoring === "adaptive" && profile !== "cautious";
  const deadline = assessPressure ? event.decisionContext.deadline : undefined;
  const competingWork = deadline && (deadline.kind === "retainer" || !deadline.reportAddressesVacancy);
  const urgency = competingWork ? (profile === "commercial" ? 1.25 : 0.9) : 0;
  const cashCosts = (assessPressure ? event.decisionContext.monthlyCashCosts : undefined) ?? 0;
  const spendableCash = Math.max(0, cash - cashCosts);
  const value = (choice: Pick<SeasonEventChoice, "effects" | "contactTrust" | "commitCost">) => {
    const effects = getSupportedSeasonEventEffects(choice.effects);
    const standing = effects.find(effect => effect.type === "reputationBonus")?.value ?? 0;
    const workload = Math.round((effects.find(effect => effect.type === "fatigueModifier")?.value ?? 0) * 10);
    const endingFatigue = clamp(fatigue + workload);
    const restRisk = Number(isForcedRestRequired(endingFatigue)) - Number(isForcedRestRequired(fatigue));
    const trust = choice.contactTrust;
    const contact = trust && state.contacts[trust.contactId];
    const before = contact ? contact.trustLevel ?? contact.relationship : 0;
    const trustDelta = contact && trust ? clamp(before + trust.delta) - before : 0;
    const cost = choice.commitCost ?? 0;
    const spendingIntoCashCosts = cashCosts > 0 ? Math.max(0, cost - spendableCash) : 0;
    return (clamp(reputation + standing) - reputation) * weights.standing
      - (endingFatigue - fatigue) * (weights.fatigue + fatigue / 90 + urgency)
      - 8 * restRisk
      + trustDelta * weights.trust
      - cost / weights.feeUnit
      - (12 * cost / Math.max(1, cash))
      - spendingIntoCashCosts / weights.feeUnit;
  };
  let best = value({ effects: event.effects ?? [] });
  let result: (typeof options)[number] | undefined;
  for (const option of options) {
    const score = value(option.choice);
    if (score <= best) continue;
    best = score;
    result = option;
  }
  return result;
}

function resolveSeasonEvents(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  for (const event of store.getActiveSeasonEvents()) {
    const state = useGameStore.getState().gameState;
    if (!state || !canResolveSeasonEvent(event, state.currentWeek, state.scout.primarySpecialization)) continue;
    const options = getSeasonEventChoiceOptions(event).filter(({ choice }) => !seasonEventChoiceBlockReason(state, choice));
    const selected = chooseContextualSeasonEvent(state, event, telemetry.chooserProfile);
    if (selected) store.resolveSeasonEvent(event.id, selected.index);
    const persisted = useGameStore.getState().gameState?.seasonEvents.find((candidate) => candidate.id === event.id);
    const committed = selected && persisted?.resolved && persisted.choiceSelected === selected.index ? selected : undefined;
    if (event.decisionContext) telemetry.seasonEventChoiceReceipts.push({
      season: state.currentSeason, week: state.currentWeek, type: event.type,
      selected: committed?.choice.label ?? null,
      wordBasedSelection: options[chooseAutonomousOptionIndex(options.map(({ choice }) => choice), telemetry.chooserProfile)]?.choice.label,
      baselineContextualSelection: chooseContextualSeasonEvent(state, event, telemetry.chooserProfile, "previous")?.choice.label ?? null,
      evidenceWatches: event.decisionContext.evidence?.independentWatches ?? 0,
      hasContact: Boolean(event.decisionContext.contact),
      priorPosture: event.decisionContext.prior?.posture,
      caseDisposition: event.decisionContext.caseDisposition,
      deadline: event.decisionContext.deadline,
      monthlyCashCosts: event.decisionContext.monthlyCashCosts,
      cash: state.finances?.balance ?? 0,
      fatigue: state.scout.fatigue,
      reputation: state.scout.reputation,
      options: options.map(({ choice }) => ({
        label: choice.label, effects: choice.effects, commitCost: choice.commitCost,
        posture: choice.posture, trustDelta: choice.contactTrust?.delta,
      })),
    });
    if (committed) {
      recordMeaningfulDecision(telemetry, "seasonEventChoices");
      const label = `${event.name} · ${committed.choice.label}`;
      telemetry.seasonEventChoicesByLabel[label] = (telemetry.seasonEventChoicesByLabel[label] ?? 0) + 1;
    }
  }
}

function resolveNarrativeAndConsequenceChoices(telemetry: AutonomousCareerTelemetry): void {
  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state) return;

  if (state.openingCase?.stage === "decision") {
    store.resolveOpeningDiscoveryChoice("verify");
    recordMeaningfulDecision(telemetry, "openingChoices");
  }

  for (const event of store.getActiveNarrativeEvents()) {
    if (event.selectedChoice !== undefined) continue;
    if (event.choices && event.choices.length > 0) {
      const choiceIndex = chooseAutonomousOptionIndex(
        event.choices,
        telemetry.chooserProfile,
      );
      store.resolveNarrativeEventChoice(event.id, choiceIndex);
      recordMeaningfulDecision(telemetry, "narrativeChoices");
    } else {
      store.acknowledgeNarrativeEvent(event.id);
      recordMeaningfulDecision(telemetry, "narrativeAcknowledgements");
    }
  }

  const refreshed = useGameStore.getState().gameState;
  if (!refreshed) return;
  const offeredDecisions = Object.values(refreshed.consequenceState.decisions)
    .filter((decision) => decision.status === "offered")
    .sort((left, right) => left.id.localeCompare(right.id));
  for (const decision of offeredDecisions) {
    if (refreshed.careerRecovery?.current?.decisionId === decision.id) {
      if (refreshed.careerRecovery.current.status !== "awaitingChoice") continue;
      // The Career panel updates the recovery episode as well as its decision.
      // A step back has an actual cost and requires genuinely quiet weeks.
      store.chooseCareerRecovery("stepBack");
      if (useGameStore.getState().gameState?.careerRecovery?.current?.status === "active") {
        recordMeaningfulDecision(telemetry, "consequenceChoices");
      }
      continue;
    }
    const option = chooseAutonomousDecisionOption(
      decision,
      telemetry.chooserProfile,
    );
    store.resolveConsequenceDecision(decision.id, option.id);
    recordMeaningfulDecision(telemetry, "consequenceChoices");
  }
}

export interface AutonomousCareerWeekTiming {
  stabilizationMs: number;
  schedulingMs: number;
  simulationMs: number;
  totalMs: number;
}

function diagnosticNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

/** Uses only the same family priority and club terms printed in the Prospects comparison. */
export function adviseAutonomousPlacementFamilies(state: GameState, profile: AutonomousCareerChooserProfileId): void {
  const reports = Object.values(state.placementReports ?? {});
  const ids = new Set(reports.filter(report => report.offer?.status === "open").map(report => report.unsignedYouthId));
  for (const youthId of ids) {
    const offers = getProspectOffers(state, youthId);
    if (!offers.length || offers.some(report => report.offer.advice)) continue;
    if (profile === "cautious") {
      const first = offers.map(report => report.offer).sort((a, b) => a.openedSeason - b.openedSeason || a.openedWeek - b.openedWeek)[0];
      const meeting = addGameWeeks(state.fixtures, { season: first.openedSeason, week: first.openedWeek }, 2);
      const deadline = Math.min(gameDateOrdinal(meeting), ...offers.map(({ offer }) =>
        gameDateOrdinal({ season: offer.expiresSeason, week: offer.expiresWeek })));
      const nextWeek = addGameWeeks(state.fixtures, { season: state.currentSeason, week: state.currentWeek }, 1);
      const canCompare = gameDateOrdinal(nextWeek) <= deadline && reports.some(report =>
        report.unsignedYouthId === youthId && report.clubResponse === "pending" && !report.offer
        && report.deliveryId && !offers.some(open => open.targetClubId === report.targetClubId)
        && hasPlacementMandate(state, report)
        && gameDateOrdinal({ season: report.responseDueSeason ?? report.season, week: report.responseDueWeek ?? report.week + 1 }) <= deadline);
      if (canCompare) continue;
    }
    const priority = offers[0].offer.priority;
    const rank = (report: (typeof offers)[number]) => {
      const terms = report.offer.terms;
      if (priority === "minutes") return terms.expectedMinutes - terms.competingPlayers;
      if (priority === "coaching") return terms.coachingRating;
      return terms.domestic ? 2 : terms.support === "Family liaison requested" ? 1 : 0;
    };
    const preferred = [...offers].sort((a, b) => rank(b) - rank(a) || a.targetClubId.localeCompare(b.targetClubId))[0];
    if (state.scout.careerPath === "independent" && preferred.offer.agencyTerms) {
      const desiredTerms = profile === "aggressive" ? "upside" : "guaranteed";
      if (preferred.offer.agencyTerms.selected !== desiredTerms) {
        useGameStore.getState().chooseYouthAgencyTerms(preferred.id, desiredTerms);
      }
    }
    useGameStore.getState().adviseYouthPlacement(youthId, { kind: "recommend", offerId: preferred.id });
  }
}

export async function driveAutonomousYouthCareerWeek(
  telemetry: AutonomousCareerTelemetry,
  options: { planWeek?: (state: GameState) => void; afterSchedule?: () => void; placementAdvice?: "familyPriority" | "deferToFamily" } = {},
): Promise<AutonomousCareerWeekTiming> {
  const startedAtMs = diagnosticNow();
  stabilizeAutonomousCareerState(telemetry);
  const stabilizedAtMs = diagnosticNow();

  const store = useGameStore.getState();
  const state = store.gameState;
  if (!state) {
    throw new Error("Autonomous driver lost game state before scheduling.");
  }

  if (options.placementAdvice !== "deferToFamily") adviseAutonomousPlacementFamilies(state, telemetry.chooserProfile);
  clearWeekSchedule();
  store.setWeeklyIntent(chooseWeeklyIntent(state, telemetry));
  store.setDelegationPolicy(chooseDelegationPolicy(state, telemetry));
  const recovery = state.careerRecovery?.current;
  if (recovery?.status !== "active" || recovery.planId !== "stepBack") {
    if (options.planWeek) {
      options.planWeek(useGameStore.getState().gameState!);
    } else {
      bookOpenAcademyTrial(telemetry);
      store.autoSchedule(buildPriorities(state, telemetry));
      completeScheduledPlacementDestinations();
      ensureCourseStudyScheduled();
      const planned = useGameStore.getState().gameState;
      if (planned && needsBroaderEmploymentPortfolio(planned, telemetry.chooserProfile)) {
        const visit = planEmploymentPortfolioFollowUp(planned, telemetry.chooserProfile, store.getAvailableCalendarActivities());
        if (visit) {
          if (planned.schedule.activities[visit.dayIndex]) store.unscheduleActivity(visit.dayIndex);
          store.scheduleActivity(visit.activity, visit.dayIndex);
        }
      }
    }
  }
  // Dedicated bounded scenarios can choose their next legal calendar action;
  // the ordinary soak uses the unchanged profile schedule and canonical tick.
  options.afterSchedule?.();
  ensureScheduledWork();
  const scheduledAtMs = diagnosticNow();

  const sourceSeason = useGameStore.getState().gameState?.currentSeason;
  const sourceWeek = useGameStore.getState().gameState?.currentWeek;
  store.startWeekSimulation();
  let sim = useGameStore.getState().weekSimulation;
  if (!sim) {
    throw new Error(
      `Autonomous driver failed to start simulation at S${sourceSeason} W${sourceWeek}.`,
    );
  }

  while (sim) {
    if (sim.currentDay >= sim.dayResults.length) break;
    const current = sim.dayResults[sim.currentDay];
    if (current?.interaction && !current.interaction.selectedOptionId) {
      const choice = chooseDayInteraction(current.activity, current.observations);
      store.chooseSimulationInteraction(choice.optionId, choice.focusedPlayerIds);
    }
    await store.advanceDay();
    sim = useGameStore.getState().weekSimulation;
  }

  const advancedState = useGameStore.getState().gameState;
  if (
    !advancedState
    || (
      advancedState.currentSeason === sourceSeason
      && advancedState.currentWeek === sourceWeek
    )
  ) {
    throw new Error(
      `Autonomous driver stalled at S${sourceSeason} W${sourceWeek}.`,
    );
  }

  telemetry.weeksDriven += 1;
  const completedAtMs = diagnosticNow();
  return {
    stabilizationMs: stabilizedAtMs - startedAtMs,
    schedulingMs: scheduledAtMs - stabilizedAtMs,
    simulationMs: completedAtMs - scheduledAtMs,
    totalMs: completedAtMs - startedAtMs,
  };
}

function investInAgencyGrowth(telemetry: AutonomousCareerTelemetry): void {
  if (telemetry.chooserProfile !== "aggressive") return;
  const store = useGameStore.getState();
  const state = store.gameState;
  const finances = state?.finances;
  if (!state || !finances || !state.scout.careerPathChosen || state.scout.careerPath !== "independent"
    || state.scout.careerTier < 3 || isForcedRestRequired(state.scout.fatigue)
    || (finances.bankruptcyRecoveryCooldown ?? 0) > 0) return;

  // Step 0: Review & sign off hired staff work products so they deliver retainer reports
  // and do not accumulate review debt that degrades agencyHealth.
  const pendingStaffWork = [...(finances.staffWorkProducts ?? [])]
    .filter((item) => item.status === "awaitingReview")
    .sort((a, b) => (b.qualityScore ?? 0) - (a.qualityScore ?? 0));
  for (const product of pendingStaffWork) {
    store.approveStaffWorkProduct(product.id);
  }

  const latestState = useGameStore.getState().gameState;
  const latestFinances = latestState?.finances;
  if (!latestState || !latestFinances) return;

  const activeRetainers = latestFinances.retainerContracts.filter((c) => c.status === "active").length;

  // Downside management: if aggressive payroll leverage pushes cash under £2,500,
  // trim the highest-salary employee (and downsize an empty leased office) before insolvency.
  if (latestFinances.balance < 2_500) {
    if (latestFinances.employees.length > 0) {
      const highestPaid = [...latestFinances.employees].sort((a, b) => b.salary - a.salary)[0];
      if (highestPaid) {
        const beforeCount = latestFinances.employees.length;
        store.fireAgencyEmployee(highestPaid.id);
        if ((useGameStore.getState().gameState?.finances?.employees.length ?? beforeCount) < beforeCount) {
          telemetry.employeesDismissed += 1;
        }
        return;
      }
    } else if (latestFinances.office?.tier && latestFinances.office.tier !== "home") {
      store.upgradeAgencyOffice("home");
      return;
    }
  }

  // Step 1: Upgrade office when cash cushion & recurring client base support lease rent
  const officeTier = latestFinances.office?.tier ?? "home";
  if ((officeTier === "home" || officeTier === "coworking")
    && ((activeRetainers >= 1 && latestFinances.balance >= 9_000) || latestFinances.balance >= 20_000)) {
    store.upgradeAgencyOffice("small");
    if (useGameStore.getState().gameState?.finances?.office?.tier === "small") {
      telemetry.officeUpgrades += 1;
    }
  } else if (officeTier === "small" && latestState.scout.careerTier >= 4
    && latestFinances.employees.length >= 2 && activeRetainers >= 2 && latestFinances.balance >= 32_000) {
    store.upgradeAgencyOffice("professional");
    if (useGameStore.getState().gameState?.finances?.office?.tier === "professional") {
      telemetry.officeUpgrades += 1;
    }
  }

  // Step 2: Reinvest surplus into scouts & analysts backed by retainer revenue
  const refreshed = useGameStore.getState().gameState;
  const updatedFinances = refreshed?.finances;
  if (!refreshed || !updatedFinances) return;
  const currentActiveRetainers = updatedFinances.retainerContracts.filter((c) => c.status === "active").length;
  const maxDesiredStaff = refreshed.scout.careerTier >= 4 ? 3 : 2;
  const openSlots = (updatedFinances.office?.maxEmployees ?? 0) - updatedFinances.employees.length;
  const requiredRetainers = updatedFinances.employees.length === 0 ? 1 : 2;
  const hireCashThreshold = 13_000 + updatedFinances.employees.length * 9_000;
  if (openSlots > 0 && updatedFinances.employees.length < maxDesiredStaff
    && currentActiveRetainers >= requiredRetainers
    && updatedFinances.balance >= hireCashThreshold) {
    const beforeCount = updatedFinances.employees.length;
    const hasAnalyst = updatedFinances.employees.some((emp) => emp.role === "analyst");
    const desiredRole = updatedFinances.employees.length === 1 && !hasAnalyst ? "analyst" : "scout";
    store.hireAgencyEmployee(desiredRole);
    if ((useGameStore.getState().gameState?.finances?.employees.length ?? beforeCount) > beforeCount) {
      telemetry.employeesHired += 1;
    }
  }

  // Step 3: Put any idle agency staff to work in home territory or analysis
  const staffed = useGameStore.getState().gameState;
  if (!staffed?.finances) return;
  const homeRegion = staffed.scout.homeCountry || "england";
  for (const emp of staffed.finances.employees) {
    if (emp.currentAssignment || emp.onLeave || emp.activeTraining) continue;
    if (emp.role === "analyst") {
      store.assignAgencyEmployee(emp.id, {
        type: "analyzeReports",
        assignedWeek: staffed.currentWeek,
        assignedSeason: staffed.currentSeason,
      });
    } else if (emp.role === "scout" || emp.role === "mentee") {
      store.assignAgencyEmployee(emp.id, {
        type: "scoutRegion",
        targetRegion: homeRegion,
        assignedWeek: staffed.currentWeek,
        assignedSeason: staffed.currentSeason,
      });
    }
  }
}

export function stabilizeAutonomousCareerState(
  telemetry: AutonomousCareerTelemetry,
): void {
  resolveSeasonEvents(telemetry);
  resolveNarrativeAndConsequenceChoices(telemetry);
  authorReports(telemetry);
  chooseCareerPathIfReady(telemetry);
  investInAgencyGrowth(telemetry);
  pitchForServiceableRetainer(telemetry);
  resolveAgencyOffers(telemetry);
  deliverDueRetainerReports(telemetry);
  listFreshReports(telemetry);
  resolveCommercialInbox(telemetry);
  enrollCourseIfAffordable(telemetry);
  reviewActionableInbox();
}

function countPendingMarketplaceBids(state: GameState): number {
  return (state.finances?.reportListings ?? []).reduce(
    (sum, listing) => sum + listing.bids.filter((bid) => bid.status === "pending").length,
    0,
  );
}

function countUnresolvedActionBacklog(state: GameState): number {
  const actionableInbox = reconcileInboxActionRequirements(state, 0)
    .filter((message) => message.actionRequired && !message.read)
    .length;
  const seasonEvents = getActiveSeasonEvents(state.seasonEvents, state.currentWeek)
    .filter((event) => canResolveSeasonEvent(event, state.currentWeek, state.scout.primarySpecialization))
    .length;
  const narrativeChoices = state.narrativeEvents.filter((event) =>
    !event.acknowledged
    && event.selectedChoice === undefined
    && (event.choices?.length ?? 0) > 0
  ).length;
  const offeredDecisions = Object.values(state.consequenceState.decisions)
    .filter((decision) => decision.status === "offered")
    .length;
  return actionableInbox
    + seasonEvents
    + narrativeChoices
    + offeredDecisions
    + countPendingMarketplaceBids(state)
    + (state.finances?.pendingRetainerOffers?.length ?? 0)
    + (state.finances?.pendingConsultingOffers?.length ?? 0)
    + (state.openingCase?.stage === "decision" ? 1 : 0);
}

export function collectAutonomousCareerPresentationSignals(
  state: Pick<
    GameState,

    | "careerEraDirectorState"
    | "careerRecovery"
    | "consequenceState"
    | "contacts"
    | "countries"
    | "currentSeason"
    | "currentWeek"
    | "discoveryRecords"
    | "finances"
    | "npcScouts"
    | "performanceReviews"
    | "playerMovementHistory"
    | "regionalKnowledge"
    | "rivalOrganizationState"
    | "runManifest"
    | "scout"
  >,
): {
  careerFingerprintId: string;
  careerFingerprintTitle: string;
  visibleCareerCallbackCount: number;
} {
  const fingerprint = deriveCareerFingerprintProjection(
    deriveCareerFingerprintAuthority(state),
  );
  const discoveredPlayerIds = new Set(
    (state.discoveryRecords ?? []).map((record) => record.playerId),
  );
  const placementCallbacks = (state.discoveryRecords ?? []).filter((record) =>
    record.placementSeason != null && record.placementWeek != null
  ).length;
  const movementCallbacks = (state.playerMovementHistory ?? []).filter((movement) =>
    discoveredPlayerIds.has(movement.playerId)
  ).length;
  return {
    careerFingerprintId: fingerprint.fingerprintId,
    careerFingerprintTitle: fingerprint.title,
    visibleCareerCallbackCount:
      placementCallbacks
      + movementCallbacks
      + (state.performanceReviews?.length ?? 0),
  };
}

export function collectAutonomousWorldHealth(
  state: GameState,
  telemetry: AutonomousCareerTelemetry,
): AutonomousWorldHealthSnapshot {
  const activePlayers = Object.keys(state.players).length;
  const freeAgents = state.freeAgentPool?.agents.length ?? 0;
  const activeLoans = state.activeLoans?.length ?? 0;
  const presentation = collectAutonomousCareerPresentationSignals(state);
  return {
    season: state.currentSeason,
    activePlayers,
    unsignedYouth: Object.keys(state.unsignedYouth ?? {}).length,
    freeAgents,
    freeAgentRatio: round(freeAgents / Math.max(1, activePlayers + freeAgents)),
    activeLoans,
    activeLoanRatio: round(activeLoans / Math.max(1, activePlayers)),
    reports: Object.keys(state.reports).length,
    observations: Object.keys(state.observations).length,
    inboxMessages: state.inbox.length,
    financialBalance: state.finances?.balance ?? null,
    listedReports: state.finances?.reportListings.length ?? 0,
    pendingMarketplaceBids: countPendingMarketplaceBids(state),
    pendingRetainerOffers: state.finances?.pendingRetainerOffers?.length ?? 0,
    pendingConsultingOffers: state.finances?.pendingConsultingOffers?.length ?? 0,
    unresolvedActionBacklog: countUnresolvedActionBacklog(state),
    meaningfulDecisions: telemetry.meaningfulDecisions,
    careerTier: state.scout.careerTier,
    careerPath: state.scout.careerPath,
    careerPathChosen: state.scout.careerPathChosen === true,
    completedCourses: state.finances?.completedCourses.length ?? 0,
    activeRetainers: state.finances?.retainerContracts.filter((contract) => contract.status === "active").length ?? 0,
    activeConsultingContracts: state.finances?.consultingContracts.filter((contract) => contract.status === "active").length ?? 0,
    careerFingerprintId: presentation.careerFingerprintId,
    careerFingerprintTitle: presentation.careerFingerprintTitle,
    visibleCareerCallbackCount: presentation.visibleCareerCallbackCount,
  };
}

export function createAutonomousCareerTelemetry(
  profileId: AutonomousCareerChooserProfileId = "commercial",
): AutonomousCareerTelemetry {
  return createTelemetry(profileId);
}
