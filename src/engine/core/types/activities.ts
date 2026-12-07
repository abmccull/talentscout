/** Scouting activities, scheduling targets, and the decisions attached to a visit. */

import type { ScoutSkill } from "./careerProfile";

/** The question the scout deliberately carries into an observation. */
export type ScoutingQuestionId =
  | "execution"
  | "decisions"
  | "movement"
  | "pressure"
  | "repeatability"
  | "projection";

export type ActivityType =
  | "attendMatch"
  | "watchVideo"
  | "writeReport"
  | "networkMeeting"
  | "trainingVisit"
  | "travel"
  | "study"
  | "rest"
  | "academyVisit"
  | "youthTournament"
  | "reviewNPCReport"
  | "managerMeeting"
  | "boardPresentation"
  | "assignTerritory"
  | "internationalTravel"
  | "schoolMatch"
  | "grassrootsTournament"
  | "streetFootball"
  | "academyTrialDay"
  | "youthFestival"
  | "followUpSession"
  | "placementCheck"
  | "parentCoachMeeting"
  | "writePlacementReport"
  | "agencyShowcase"
  // First-team exclusive activities
  | "reserveMatch"
  | "scoutingMission"
  | "oppositionAnalysis"
  | "agentShowcase"
  | "trialMatch"
  | "contractNegotiation"
  // Data-exclusive activities
  | "databaseQuery"
  | "deepVideoAnalysis"
  | "statsBriefing"
  | "dataConference"
  | "algorithmCalibration"
  | "marketInefficiency"
  | "analyticsTeamMeeting"
  // Free agent activities
  | "freeAgentOutreach"
  // Loan activities
  | "loanMonitoring"
  | "loanRecommendation";

export interface TargetOption {
  id: string;
  name: string;
  /** Generic description for non-player/non-contact options (e.g. video sources) */
  description?: string;
  /** Player metadata (for player-targeted activities) */
  age?: number;
  position?: string;
  caStars?: number;
  paStars?: [number, number];
  observations?: number;
  /** Contact metadata (for network meetings) */
  contactType?: string;
  relationship?: number;
  organization?: string;
}

export interface Activity {
  /** True stops for the owner. False explicitly delegates a fixture, even on manual advance. */
  attendPersonally?: boolean;
  /**
   * Unique schedule instance identifier.
   * Multi-slot activities share the same instanceId across occupied slots.
   */
  instanceId?: string;
  type: ActivityType;
  /** Time cost in day-slots (1 slot = 1 day; 7 slots per week Mon–Sun). */
  slots: number;
  /** ID of the target entity: match, player, contact, etc. */
  targetId?: string;
  /** A dossier's alternative footage booking covers other players in the selected pool. */
  excludeFromFootage?: string;
  /** Case file chosen when booking a focused study or an independent follow-up. */
  scoutPractice?: { skill: ScoutSkill; observationId: string; comparisonObservationId?: string; exercise?: { exerciseId: string; answer: number } };
  /** Player ids on that day's official team sheet, including guests and opposing players. */
  groundRoster?: string[];
  /** Dated, disjoint group matches at the same tournament. Older visits have only the booked pitch. */
  tournamentPitches?: import("../../fieldwork/tournament").TournamentPitchPlan;
  /** People identifiable from the booking's field sheet or organizer. Other shirts remain anonymous. */
  identifiableYouthIds?: string[];
  /** A single school fixture can consume two working days. Both cover the same football. */
  fieldFixtureSourceId?: string;
  /** A named senior brief the owner chose to follow at this official match. */
  seniorCallId?: string;
  /** Known subject the owner booked this official match to revisit. */
  watchQuestionPlayerId?: string;
  /** The receiving club's question at the time the owner booked this match. */
  backingWatch?: {
    caseId: string;
    clubId: string;
    question: import("../../observation/watchQuestionDefinitions").FollowUpQuestionId;
  };
  /** Local practice opponent confirmed when this return visit took its planner slot. */
  returnOpponent?: import("./scouting").PlannedEyeTest["opponent"];
  /** Other one-day visit or footage session available when the scout booked the return. */
  returnAlternative?: Pick<Activity,"type" | "targetId" | "description" | "excludeFromFootage"> & {slots?:number};
  /** Participants identified by the coach when the academy or training visit was arranged. */
  hostIntroductions?: string[];
  /** Dated physical pitch booked for this outing. */
  observationGround?: import("../../world/observationGrounds").GroundSnapshot;
  /** Discovered local competition to visit in person. */
  hiddenLeagueId?: string;
  /** Explicit destination club for placement/loan activities. */
  destinationClubId?: string;
  /** A targeted trial authorized by the scout's current employing academy. */
  employerTrialBriefId?: string;
  /** The original personally witnessed action and the conditions chosen for a return visit. */
  eyeTestFollowUp?: {
    markId: string;
    condition: "underPressure" | "withoutBall" | "repeatEffort" | "open";
    match?: "smallSided" | "fullPitch";
    viewpoint?: "touchline" | "goalEnd";
  };
  /** A named second sighting without a prior claim. A roster identity supplies access, never evidence. */
  fieldVisitReturn?: { sourceSessionId: string; match: "smallSided" | "fullPitch" };
  /** Binds a scheduled day to the private intention it consumed. */
  fieldworkPlanId?: string;
  /** A fixed, named client invitation. Its authoritative date and roster are in the commission. */
  commissionVisitId?: string;
  /** A personal visit arranged from a retained staff referral. */
  staffReferralWatch?: true;
  /** The named subject and fixed Saturday invitation share a source with the agency decision. */
  mandateVisit?: { mandateId: string; visitId: string; role: "keeper" | "winger" };
  /** How the scout frames a youth placement pitch to the destination club. */
  placementPitchPosture?: PlacementPitchPosture;
  /** Safeguard or pathway commitment attached to a youth placement pitch. */
  placementSupportCondition?: PlacementSupportCondition;
  placementSourceReportId?: string;
  /** Binds a completed workday to the player and creditor of a specific case promise. */
  caseObligationId?: string;
  /** Recruitment brief this scheduled work advances. */
  briefId?: string;
  /** Planned primary scouting question for observation work created from case guidance. */
  scoutingQuestionId?: ScoutingQuestionId;
  /** Active case questions preserved on the schedule for later observation setup. */
  scoutingQuestionIds?: ScoutingQuestionId[];
  description: string;
  /** Available targets for player/contact-targeted activities (deduplicated cards). */
  targetPool?: TargetOption[];
}

/** Attendance at one dated event. An identifiable name alone carries no rating or observation. */
export interface FieldVisitRoster {
  id: string;
  activityInstanceId: string;
  activityType: ActivityType;
  fixtureSourceId?: string;
  groundName: string;
  season: number;
  week: number;
  day: number;
  playerIds: string[];
}

export interface WeekSchedule {
  decisionProgress?: import("../weekDecisions").WeekDecisionProgress;
  week: number;
  season: number;
  /**
   * 7 slots representing Monday through Sunday.
   * null = the slot is free / unscheduled.
   */
  activities: (Activity | null)[];
  completed: boolean;
}

export type PlacementPitchPosture = "evidenceLed" | "pathwayLed" | "relationshipLed";

export type PlacementSupportCondition = "none" | "educationPlan" | "playingPathway" | "familySupport";
