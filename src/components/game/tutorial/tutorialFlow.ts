/** Routing and advance conditions shared by the store and the mentor overlay. */
import type { Specialization } from "@/engine/core/types";
import type { StepPresentation } from "./tutorialPresentation";

export interface TutorialStepRoute {
  id: keyof StepPresentation;
  screen: string;
  nextStep?: string;
}

export interface TutorialFlow {
  id: string;
  name: string;
  steps: TutorialStepRoute[];
}

// Shared step fragments — onboarding composition
// ---------------------------------------------------------------------------

const commonIntro: TutorialStepRoute[] = [
  { id: "onb-hub", screen: "dashboard" },
  { id: "onb-calendar", screen: "dashboard" },
];

const clubFork: TutorialStepRoute[] = [
  { id: "onb-club-salary", screen: "dashboard" },
  { id: "onb-club-inbox", screen: "dashboard" },
];

const freelanceFork: TutorialStepRoute[] = [
  { id: "onb-free-finances", screen: "dashboard" },
  { id: "onb-free-marketplace", screen: "dashboard" },
];

// ---------------------------------------------------------------------------
// Specialization missions
// ---------------------------------------------------------------------------

const youthMission: TutorialStepRoute[] = [
  { id: "youth-1", screen: "calendar", nextStep: "youthActivityScheduled" },
  { id: "youth-2", screen: "dashboard" },
  { id: "youth-3", screen: "youthScouting" },
  { id: "youth-4", screen: "youthScouting" },
];

const firstTeamMission: TutorialStepRoute[] = [
  { id: "ft-1", screen: "dashboard" },
  { id: "ft-2", screen: "calendar", nextStep: "activityScheduled" },
  { id: "ft-3", screen: "dashboard" },
  { id: "ft-4", screen: "dashboard" },
];

const regionalMission: TutorialStepRoute[] = [
  { id: "reg-1", screen: "dashboard" },
  { id: "reg-2", screen: "calendar", nextStep: "activityScheduled" },
  { id: "reg-3", screen: "dashboard" },
  { id: "reg-4", screen: "dashboard" },
];

const dataMission: TutorialStepRoute[] = [
  { id: "data-1", screen: "calendar", nextStep: "dataActivityScheduled" },
  { id: "data-2", screen: "dashboard" },
  { id: "data-3", screen: "dashboard" },
  { id: "data-4", screen: "calendar" },
];

// ---------------------------------------------------------------------------
// Aha moment sequences (1 step each)
// ---------------------------------------------------------------------------

const ahaMomentYouth: TutorialFlow = {
  id: "ahaMoment:youth",
  name: "Youth Placed!",
  steps: [
    { id: "aha-youth", screen: "inbox" },
  ],
};

const ahaMomentFirstTeam: TutorialFlow = {
  id: "ahaMoment:firstTeam",
  name: "Your Report Changed the Conversation",
  steps: [
    { id: "aha-firstTeam", screen: "inbox" },
  ],
};

const ahaMomentRegional: TutorialFlow = {
  id: "ahaMoment:regional",
  name: "Regional Knowledge Paid Off",
  steps: [
    { id: "aha-regional", screen: "matchSummary" },
  ],
};

const ahaMomentData: TutorialFlow = {
  id: "ahaMoment:data",
  name: "Anomaly Validated!",
  steps: [
    { id: "aha-data", screen: "inbox" },
  ],
};

// ---------------------------------------------------------------------------
// Onboarding sequence composer
// ---------------------------------------------------------------------------

const MISSIONS: Record<Specialization, TutorialStepRoute[]> = {
  youth: youthMission,
  firstTeam: firstTeamMission,
  regional: regionalMission,
  data: dataMission,
};

const SPEC_LABELS: Record<Specialization, string> = {
  youth: "Youth Scout",
  firstTeam: "First Team Scout",
  regional: "Regional Expert",
  data: "Data Scout",
};

function buildOnboardingSequence(
  spec: Specialization,
  career: "club" | "freelance",
): TutorialFlow {
  const fork = career === "club" ? clubFork : freelanceFork;
  return {
    id: `onboarding:${spec}:${career}`,
    name: `${SPEC_LABELS[spec]} Onboarding (${career})`,
    steps: [...commonIntro, ...fork, ...MISSIONS[spec]],
  };
}

// Generate all 8 onboarding sequences.
const SPECS: Specialization[] = ["youth", "firstTeam", "regional", "data"];
const CAREERS = ["club", "freelance"] as const;

const onboardingSequences: TutorialFlow[] = SPECS.flatMap((spec) =>
  CAREERS.map((career) => buildOnboardingSequence(spec, career)),
);

// ---------------------------------------------------------------------------
// Legacy sequences (unchanged)
// ---------------------------------------------------------------------------

const firstReport: TutorialFlow = {
  id: "firstReport",
  name: "Writing Your First Report",
  steps: [
    { id: "fr-1", screen: "reportWriter" },
    { id: "fr-2", screen: "reportWriter" },
    { id: "fr-3", screen: "reportWriter" },
    { id: "fr-4", screen: "reportWriter", nextStep: "reportSubmitted" },
  ],
};

const careerProgression: TutorialFlow = {
  id: "careerProgression",
  name: "Career Progression",
  steps: [
    { id: "cp-1", screen: "career" },
    { id: "cp-2", screen: "career" },
    { id: "cp-3", screen: "calendar" },
  ],
};

const firstMatch: TutorialFlow = {
  id: "firstMatch",
  name: "Your First Match",
  steps: [
    { id: "fm-1", screen: "match" },
    { id: "fm-2", screen: "match" },
    { id: "fm-3", screen: "match" },
    { id: "fm-4", screen: "match" },
    { id: "fm-5", screen: "match" },
    { id: "fm-6", screen: "match" },
    { id: "fm-7", screen: "match" },
    { id: "fm-8", screen: "match" },
  ],
};

const firstReportWriting: TutorialFlow = {
  id: "firstReportWriting",
  name: "Writing Your First Report",
  steps: [
    { id: "frw-1", screen: "reportWriter" },
    { id: "frw-2", screen: "reportWriter" },
    { id: "frw-3", screen: "reportWriter" },
    { id: "frw-4", screen: "reportWriter" },
    { id: "frw-5", screen: "reportWriter", nextStep: "reportSubmitted" },
  ],
};

// ---------------------------------------------------------------------------
// Travel tutorial sequence
// ---------------------------------------------------------------------------

const firstTravel: TutorialFlow = {
  id: "firstTravel",
  name: "International Travel",
  steps: [
    { id: "travel-1", screen: "internationalView" },
    { id: "travel-2", screen: "internationalView", nextStep: "countryClicked" },
    { id: "travel-3", screen: "internationalView" },
    { id: "travel-4", screen: "internationalView" },
    { id: "travel-5", screen: "internationalView" },
  ],
};

// ---------------------------------------------------------------------------
// Contextual mini-tutorials (Phase 4A)
// ---------------------------------------------------------------------------

const equipmentGuide: TutorialFlow = {
  id: "contextual:equipment",
  name: "Equipment Guide",
  steps: [
    { id: "equip-1", screen: "equipment" },
    { id: "equip-2", screen: "equipment" },
    { id: "equip-3", screen: "equipment" },
  ],
};

const npcManagementGuide: TutorialFlow = {
  id: "contextual:npcManagement",
  name: "NPC Scout Management",
  steps: [
    { id: "npc-1", screen: "npcManagement" },
    { id: "npc-2", screen: "npcManagement" },
    { id: "npc-3", screen: "npcManagement" },
  ],
};

const freeAgentGuide: TutorialFlow = {
  id: "contextual:freeAgent",
  name: "Free Agent System",
  steps: [
    { id: "fa-1", screen: "agency" },
    { id: "fa-2", screen: "agency" },
    { id: "fa-3", screen: "agency" },
  ],
};

const networkGuide: TutorialFlow = {
  id: "contextual:network",
  name: "Network Basics",
  steps: [
    { id: "net-1", screen: "network" },
    { id: "net-2", screen: "network" },
    { id: "net-3", screen: "network" },
  ],
};

const rivalGuide: TutorialFlow = {
  id: "contextual:rival",
  name: "Rival System",
  steps: [
    { id: "rival-1", screen: "rivals" },
    { id: "rival-2", screen: "rivals" },
  ],
};

// ---------------------------------------------------------------------------
// New aha moments (Phase 4C)
// ---------------------------------------------------------------------------

const ahaMomentEquipment: TutorialFlow = {
  id: "ahaMoment:equipment",
  name: "Equipment Bonus Active!",
  steps: [
    { id: "aha-equipment", screen: "dashboard" },
  ],
};

const ahaMomentNpcReport: TutorialFlow = {
  id: "ahaMoment:npcReport",
  name: "NPC Scout Report!",
  steps: [
    { id: "aha-npc", screen: "inbox" },
  ],
};

const ahaMomentFreeAgent: TutorialFlow = {
  id: "ahaMoment:freeAgent",
  name: "Free Agent Signed!",
  steps: [
    { id: "aha-freeagent", screen: "inbox" },
  ],
};

const ahaMomentSeasonAward: TutorialFlow = {
  id: "ahaMoment:seasonAward",
  name: "Season Award!",
  steps: [
    { id: "aha-award", screen: "dashboard" },
  ],
};

const ahaMomentContactIntel: TutorialFlow = {
  id: "ahaMoment:contactIntel",
  name: "Contact Intel Confirmed!",
  steps: [
    { id: "aha-contact-intel", screen: "network" },
  ],
};

const ahaMomentPerkActivated: TutorialFlow = {
  id: "ahaMoment:perkActivated",
  name: "Perk Activated!",
  steps: [
    { id: "aha-perk", screen: "match" },
  ],
};

// ---------------------------------------------------------------------------
// Weekly mentor check-ins (Phase 5C)
// ---------------------------------------------------------------------------

const weeklyCheckinWeek2: TutorialFlow = {
  id: "mentorCheckin:week2",
  name: "Week 2 Check-in",
  steps: [
    { id: "checkin-w2", screen: "dashboard" },
  ],
};

const weeklyCheckinWeek3: TutorialFlow = {
  id: "mentorCheckin:week3",
  name: "Week 3 Check-in",
  steps: [
    { id: "checkin-w3", screen: "dashboard" },
  ],
};

const weeklyCheckinWeek4: TutorialFlow = {
  id: "mentorCheckin:week4",
  name: "Week 4 Check-in",
  steps: [
    { id: "checkin-w4", screen: "dashboard" },
  ],
};

// ---------------------------------------------------------------------------
// Exported collection
// ---------------------------------------------------------------------------

export const TUTORIAL_FLOWS: TutorialFlow[] = [
  ...onboardingSequences,
  firstReport,
  careerProgression,
  firstMatch,
  firstReportWriting,
  firstTravel,
  ahaMomentYouth,
  ahaMomentFirstTeam,
  ahaMomentRegional,
  ahaMomentData,
  // Phase 4A: Contextual mini-tutorials
  equipmentGuide,
  npcManagementGuide,
  freeAgentGuide,
  networkGuide,
  rivalGuide,
  // Phase 4C: New aha moments
  ahaMomentEquipment,
  ahaMomentNpcReport,
  ahaMomentFreeAgent,
  ahaMomentSeasonAward,
  ahaMomentContactIntel,
  ahaMomentPerkActivated,
  // Phase 5C: Weekly mentor check-ins
  weeklyCheckinWeek2,
  weeklyCheckinWeek3,
  weeklyCheckinWeek4,
];

/** Map for O(1) lookup by id. */
const sequenceMap = new Map<string, TutorialFlow>(
  TUTORIAL_FLOWS.map((s) => [s.id, s]),
);

/** Look up a sequence by its id. Returns undefined if not found. */
export function getTutorialFlow(id: string): TutorialFlow | undefined {
  return sequenceMap.get(id);
}
