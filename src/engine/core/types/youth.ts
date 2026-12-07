/** Youth prospects, observations, alumni outcomes and academy placements. */

import type {
  ActivityType,
  PlacementPitchPosture,
  PlacementSupportCondition,
  ScoutingQuestionId,
} from "./activities";
import type { CareerSnapshot } from "./discovery";
import type { AgencyPlacementQuote } from "./agencyPlacement";
import type { AttributeDomain, GameDate, Player, PlayerAttribute, Position, WonderkidTier } from "./player";
import type { ConvictionLevel } from "./reports";
import type { ScoutingEvidenceCard, ScoutingEvidenceDecision } from "./scouting";

export type YouthVenueType =
  | "schoolMatch"
  | "grassrootsTournament"
  | "streetFootball"
  | "academyTrialDay"
  | "youthFestival"
  | "followUpSession"
  | "parentCoachMeeting";

export interface TouchlineDecision {
  season: number;
  week: number;
  sessionId: string;
  playerId: string;
  rivalId: string;
  rivalName: string;
  phaseIndex: number;
  choice: "introduction" | "stay";
}

export interface UnsignedYouth {
  /** One local coach's dated account of a drill, carried independently of who later scouts the player. */
  localCoachNote?: GameDate & {
    action: "recover" | "intercept" | "receive" | "finish";
    succeeded: number;
    attempts: number;
  };
  lastTouchlineDecision?: TouchlineDecision;
  id: string;
  player: Player;
  visibility: number;      // 0-100
  buzzLevel: number;       // 0-100
  discoveredBy: string[];  // scout IDs
  regionId: string;        // sub-region ID
  country: string;
  venueAppearances: YouthVenueType[];
  generatedSeason: number;
  sourceLeagueId?: string;
  placed: boolean;
  placedClubId?: string;
  retired: boolean;
}

export type PlacementFamilyPriority = "minutes" | "coaching" | "home";
export type PlacementAdvice = { kind: "recommend"; offerId: string } | { kind: "wait" | "decline" };
export type PlacementMandate = { path: "independent" } | { path: "club"; clubId: string; contractId?: string; briefId?: string } | { path: "unverified" };

export interface PlacementOffer {
  /** Dated independent terms. Null means a new unpaid offer; absent preserves an older offer's settlement. */
  agencyTerms?: { quotes: AgencyPlacementQuote[]; selected: AgencyPlacementQuote["choice"] } | null;
  status: "open" | "signed" | "declined" | "expired" | "withdrawn";
  openedWeek: number;
  openedSeason: number;
  expiresWeek: number;
  expiresSeason: number;
  priority: PlacementFamilyPriority;
  terms: {
    route: "academy" | "seniorBench";
    position: Position;
    competingPlayers: number;
    coachingRating: number;
    domestic: boolean;
    support: string;
    /** Review is binding. Playing time is a projection, never guaranteed. */
    reviewAfterSeasons: 1;
    expectedMinutes: number;
    targetSeason: number;
    wage: number;
  };
  /** First time the scout advised the family to wait; later advice can change. */
  advisedWaitingAt?: GameDate;
  clubReasons?: string[];
  scoreBreakdown?: import("./reports").ClubDecision["scoreBreakdown"];
  advice?: PlacementAdvice & { week: number; season: number };
  reason?: string;
}

export interface PlacementReport {
  signingCredit?: import("./signingCredit").SigningCredit;
  /** Dated family introduction from an expired offer on which the scout advised waiting. */
  familyIntroduction?: PlacementAftercareRecord["familyIntroduction"];
  proposalMandate?: PlacementMandate;
  offer?: PlacementOffer;
  id: string;
  /** Legacy adapter: the authored report and causal case behind this pitch. */
  reportId?: string;
  caseId?: string;
  deliveryId?: string;
  decisionId?: string;
  briefId?: string;
  recruitmentSnapshot?: import("../../world/recruitmentIdentity").HistoricalRecruitmentDoctrineSnapshot;
  unsignedYouthId: string;
  targetClubId: string;
  pitchPosture?: PlacementPitchPosture;
  supportCondition?: PlacementSupportCondition;
  supportCommitment?: import("../../youth/placementSupport").PlacementSupportCommitment;
  scoutId: string;
  conviction: ConvictionLevel;
  clubResponse?: "pending" | "accepted" | "rejected" | "closed" | "trial" | "followUpRequested";
  placementType?: "academyIntake" | "youthContract";
  qualityScore: number;    // 0-100
  week: number;
  season: number;
  /** Club responses cannot resolve before this persisted game date. */
  responseDueWeek?: number;
  responseDueSeason?: number;
}

export interface GutFeeling {
  id: string;
  playerId: string;
  narrative: string;
  triggerDomain: AttributeDomain;
  reliability: number;     // 0-1
  /** Noisy tier implied by the instinct; may differ from engine truth. */
  perceivedTier?: WonderkidTier;
  wasAccurate?: boolean;
  /** Terminal result even when incomplete competitive archives preclude grading the hunch. */
  reviewOutcome?: "vindicated" | "missed" | "inconclusive";
  week: number;
  season: number;
}

export interface ReflectionHypothesisRecord {
  id: string;
  playerId: string;
  text: string;
  domain: AttributeDomain;
  state: "open" | "supported" | "contradicted" | "confirmed" | "debunked";
  createdAtWeek: number;
  createdAtSeason?: number;
  lastUpdatedWeek?: number;
  lastUpdatedSeason?: number;
  expectedSignal?: "positive" | "negative";
  /** Evidence accumulated across interactive sessions. Optional for old saves. */
  evidence?: Array<{
    id?: string;
    week: number;
    season?: number;
    direction: "for" | "against";
    description: string;
    strength: "weak" | "moderate" | "strong";
    sourceType?: "observation" | "contactIntel" | "reflection" | "careerOutcome" | "legacy";
    sourceId?: string;
    context?: string;
    independenceKey?: string;
    signal?: "positive" | "negative" | "mixed";
  }>;
}

/** Durable qualitative evidence captured by the scout during a live session. */
export interface ReflectionFlaggedMomentRecord {
  id: string;
  playerId: string;
  phaseIndex: number;
  minute: number;
  description: string;
  reaction: "promising" | "concerning" | "interesting" | "needs_more_data";
  momentType:
    | "technicalAction"
    | "physicalTest"
    | "mentalResponse"
    | "tacticalDecision"
    | "characterReveal";
  attributesHinted: PlayerAttribute[];
  pressureContext: boolean;
  note?: string;
}

export interface ReflectionJournalEntry {
  filedAsRoutine?: true;
  /** Booking linked to this notebook receipt, including visits that generated no observation. */
  activityInstanceId?: string;
  /** Public source information pinned when the scout visited each pitch. */
  fieldSources?: Record<string, { country: string; publishedSheet?: string }>;
  /** Subsequent identification enquiries. The original anonymous note stays as witnessed. */
  fieldIdentifications?: import("../../fieldwork/identificationTypes").FieldIdentification[];
  /** Immutable accounts of the spells actually witnessed. */
  fieldAccounts?: import("../../fieldwork/account").WitnessedFieldAccount[];
  /** Private reconciliation for an anonymous shirt actually seen at a real rostered visit. */
  fieldIdentityIndex?: Record<string,string>;
  recordedForStaff?: boolean;
  filmOpinions?: import("../../finance/colleagueFilm").ColleagueFilmOpinion[];
  /** Named shirts identifiable in the passages attended. Kept separate from personally marked players. */
  fieldworkRoster?: string[];
  /** Original fixture passage indices actually watched or read in full. */
  attendedPassages?: number[];
  watchedDayIndex?: number;
  eyeTestFollowUp?: import("./scouting").EyeTestFollowUpReview;
  watchSourceId?: string;
  eyeTestMarks?: import("./scouting").EyeTestMark[];
  eyeTestClips?: import("../../observation/eyeTestPossessions").EyeTestClip[];
  id: string;
  sessionId: string;
  activityType: ActivityType;
  week: number;
  season: number;
  playerIds: string[];
  notes: string[];
  hypotheses: ReflectionHypothesisRecord[];
  /** Qualitative session evidence. Numeric readings remain authoritative in observations. */
  flaggedMoments?: ReflectionFlaggedMomentRecord[];
  /** Canonical numeric observations generated by this session. */
  observationIds?: string[];
  /** Versioned structured evidence emitted by the observation RPG. */
  evidenceVersion?: 1;
  touchlineDecision?: TouchlineDecision;
  scoutingQuestionId?: ScoutingQuestionId;
  evidenceCards?: ScoutingEvidenceCard[];
  evidenceDecisions?: Record<string, ScoutingEvidenceDecision>;
  gutFeelingId?: string;
  summary?: string;
  createdAt: number;
}

export type AlumniMilestoneType =
  | "firstTeamDebut"
  | "firstGoal"
  | "internationalCallUp"
  | "wonderkidStatus"
  | "transfer";

export interface AlumniMilestone {
  /** The fixture, movement, selection or injury that produced the entry. */
  sourceId?: string;
  type: AlumniMilestoneType;
  week: number;
  season: number;
  description: string;
  notified: boolean;
  /** Selection receipt saved when a senior national squad is named. */
  nationalSelection?: AlumniNationalSelection;
}

export interface AlumniNationalSelection {
  country: string;
  position: Position;
  squadPlaceInGroup: number;
  appearances: number;
  minutes: number;
  averageRating: number;
}

// --- F12: Youth Pipeline Tracking types ---

export type AlumniStatus =
  | "academy"
  | "firstTeam"
  | "loaned"
  | "released"
  | "retired"
  | "transferred";

export type AlumniCareerUpdateType =
  | "debut"
  | "firstGoal"
  | "teamOfWeek"
  | "loanMove"
  | "transfer"
  | "released"
  | "internationalCall"
  | "injury"
  | "captaincy";

export interface AlumniCareerUpdate {
  /** The fixture, movement, selection or injury that produced the entry. */
  sourceId?: string;
  week: number;
  season: number;
  type: AlumniCareerUpdateType;
  description: string;
}

export interface AlumniSeasonStats {
  /** Actual tracked senior minutes in this season; absent on older summaries. */
  minutesPlayed?: number;
  /** Dated senior minutes strictly after placement, excluding earlier fixtures from the signing season. */
  postPlacementMinutes?: number;
  season: number;
  appearances: number;
  goals: number;
  assists: number;
  avgRating: number;
  clubId: string;
  /** Canonical participation or an explicitly labelled pre-migration estimate. */
  source?: "canonicalCompetition" | "legacyEstimate";
}

export interface PlacementAftercareRecord {
  managerAtSigning?: string;
  regionAtSigning?: string;
  countryAtSigning?: string;
  familyIntroduction?: { playerId: string; name: string; date: GameDate };
  check?: {
    id: string;
    opened: GameDate;
    reason: "managerChanged" | "competition" | "minutes";
    detail: string;
    closed?: GameDate;
    outcome?: "checked" | "filed";
    author?: string;
    findings?: string;
  };
}

export interface AlumniRecord {
  aftercare?: PlacementAftercareRecord;
  /** Each scout-owned placement has at most three sporting checkpoints and one forecast. */
  learningCredits?: {
    debut?: boolean;
    oneSeason?: boolean;
    twoSeasons?: boolean;
    forecast?: boolean;
    lastReviewedRevisionId?: string;
  };
  id: string;
  caseId?: string;
  placementReportId?: string;
  originatingReportId?: string;
  playerId: string;
  placedClubId: string;
  currentClubId: string;
  milestones: AlumniMilestone[];
  careerSnapshots: CareerSnapshot[];
  placedWeek: number;
  placedSeason: number;
  /** Career update timeline for pipeline tracking (F12). */
  careerUpdates: AlumniCareerUpdate[];
  /** Current career status of the alumni (F12). */
  currentStatus: AlumniStatus;
  /** Season-by-season stats for the alumni (F12). */
  seasonStats: AlumniSeasonStats[];
  /** Whether this alumni graduated to the scout's contact network (F12). */
  becameContact: boolean;
}

export interface LegacyScore {
  youthFound: number;
  firstTeamBreakthroughs: number;
  internationalCapsFromFinds: number;
  totalScore: number;
  // Extended legacy fields
  clubsWorkedAt: number;
  countriesScouted: number;
  careerHighTier: number;
  totalSeasons: number;
  bestDiscoveryName: string;
  bestDiscoveryPA: number;
  scenariosCompleted: number;
}

export interface SubRegion {
  id: string;
  name: string;
  country: string;
  /** Optional canonical country key for migration-safe geography lookups. */
  countryKey?: string;
  familiarity: number;     // 0-100
}
