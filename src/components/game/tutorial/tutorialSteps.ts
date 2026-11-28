/**
 * Tutorial step and sequence definitions.
 *
 * Each step references a `targetSelector` — the value of a `data-tutorial-id`
 * attribute on a DOM element in the game UI. The MentorOverlay component
 * queries `document.querySelector('[data-tutorial-id="<value>"]')` to find
 * the element and spotlight it.
 *
 * Onboarding sequences are composed from 3 layers:
 * 1. Common intro (2 steps) — same for all players
 * 2. Career fork (2 steps) — club vs freelance
 * 3. Specialization mission (4 steps) — unique per spec
 */

import type { Specialization } from "@/engine/core/types";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TutorialStep {
  /** Unique identifier for this step within its sequence. */
  id: string;

  /** The GameScreen on which this step is shown. */
  screen: string;

  /**
   * The value of the `data-tutorial-id` attribute on the target DOM element.
   * The overlay will spotlight whichever element carries this attribute.
   */
  targetSelector: string;

  /** Short heading shown in the popup card. */
  title: string;

  /** Explanatory body text shown beneath the title. */
  description: string;

  /**
   * Which side of the target element the popup card should appear on.
   * The overlay will adjust if the card would overflow the viewport.
   */
  position: "top" | "bottom" | "left" | "right";

  /**
   * Optional: a condition label used by the game engine to auto-advance
   * past this step (e.g. "activityScheduled", "youthActivityScheduled").
   */
  nextStep?: string;
}

export interface TutorialSequence {
  /** Matches the TutorialSequenceId type in tutorialStore.ts. */
  id: string;

  /** Human-readable name (used for debugging / admin tooling). */
  name: string;

  steps: TutorialStep[];
}

// ---------------------------------------------------------------------------
// Shared step fragments — onboarding composition
// ---------------------------------------------------------------------------

const commonIntro: TutorialStep[] = [
  {
    id: "onb-hub",
    screen: "dashboard",
    targetSelector: "dashboard-overview",
    title: "Welcome to Your Hub",
    description:
      "[[reputation]], [[fatigue]], and upcoming matches. Check in each week before planning.",
    position: "right",
  },
  {
    id: "onb-calendar",
    screen: "dashboard",
    targetSelector: "nav-calendar",
    title: "Plan Your Week",
    description:
      "Open Calendar to schedule activities. Each costs day slots \u2014 balance scouting with rest.",
    position: "bottom",
  },
];

const clubFork: TutorialStep[] = [
  {
    id: "onb-club-salary",
    screen: "dashboard",
    targetSelector: "dashboard-club-header",
    title: "Your Employer",
    description:
      "Employed with a weekly salary. Your manager issues [[directive]]s \u2014 priorities you should fulfil to build trust.",
    position: "bottom",
  },
  {
    id: "onb-club-inbox",
    screen: "dashboard",
    targetSelector: "nav-inbox",
    title: "Check Your Inbox",
    description:
      "Manager directives and club messages arrive here. Fulfilling directives builds club trust and job security.",
    position: "bottom",
  },
];

const freelanceFork: TutorialStep[] = [
  {
    id: "onb-free-finances",
    screen: "dashboard",
    targetSelector: "dashboard-finances",
    title: "Your Finances",
    description:
      "Freelance scouts start with £2,000 on Normal or £4,000 on Casual. Keep enough aside for monthly expenses while you find buyers for your reports.",
    position: "bottom",
  },
  {
    id: "onb-free-marketplace",
    screen: "dashboard",
    targetSelector: "dashboard-finances",
    title: "Earning Income",
    description:
      "No salary means you earn by selling reports and placing youth at clubs. As you grow, you\u2019ll unlock the Finances screen to list reports on the marketplace.",
    position: "bottom",
  },
];

// ---------------------------------------------------------------------------
// Specialization missions
// ---------------------------------------------------------------------------

const youthMission: TutorialStep[] = [
  {
    id: "youth-1",
    screen: "calendar",
    targetSelector: "calendar-activities",
    title: "Find Unsigned Youth",
    description:
      "Schedule a \u2018School Match\u2019 or \u2018Grassroots Tournament\u2019. These are exclusive to Youth Scouts \u2014 discover raw talent others miss.",
    position: "left",
    nextStep: "youthActivityScheduled",
  },
  {
    id: "youth-2",
    screen: "dashboard",
    targetSelector: "nav-youthScouting",
    title: "Youth Pipeline",
    description:
      "Your Youth Scouting hub shows unsigned youth you\u2019ve discovered. Track buzz, age, and sub-region.",
    position: "bottom",
  },
  {
    id: "youth-3",
    screen: "youthScouting",
    targetSelector: "youth-pipeline-list",
    title: "Place Your Discoveries",
    description:
      "When confident in a prospect, write a [[placement-report]] to recommend them to an academy. Successful placements earn fees.",
    position: "right",
  },
  {
    id: "youth-4",
    screen: "youthScouting",
    targetSelector: IS_YOUTH_EARLY_ACCESS ? "youth-career-summary" : "youth-legacy-score",
    title: "The Long Game",
    description:
      "Track your discoveries after placement. A debut or a first senior goal tells you how a prospect you backed is progressing.",
    position: "bottom",
  },
];

const firstTeamMission: TutorialStep[] = [
  {
    id: "ft-1",
    screen: "dashboard",
    targetSelector: "dashboard-directives",
    title: "Manager Directives",
    description:
      "Your manager needs specific positions filled. Each shows position, age range, and budget. Find matching players.",
    position: "right",
  },
  {
    id: "ft-2",
    screen: "calendar",
    targetSelector: "calendar-activities",
    title: "Attend a Match",
    description:
      "Schedule \u2018Attend Match\u2019 for live talent. You can also use \u2018Reserve Match\u2019 or \u2018Opposition Analysis\u2019 for deeper intel.",
    position: "left",
    nextStep: "activityScheduled",
  },
  {
    id: "ft-3",
    screen: "dashboard",
    targetSelector: "nav-reportHistory",
    title: "Report with Conviction",
    description:
      "After observing, write a report. [[conviction-level]] determines club response strength. A [[table-pound]] stakes your career.",
    position: "bottom",
  },
  {
    id: "ft-4",
    screen: "dashboard",
    targetSelector: "nav-inbox",
    title: "Club Responses",
    description:
      "Check inbox after submitting reports. A strong case can earn interest or a trial, but it cannot manufacture a signing. Deals must still be negotiated and registered before they affect careers, [[reputation]], or bonuses.",
    position: "bottom",
  },
];

const regionalMission: TutorialStep[] = [
  {
    id: "reg-1",
    screen: "dashboard",
    targetSelector: "nav-internationalView",
    title: "Your Territory",
    description:
      "Open International View to see your territory. Sub-regions have [[familiarity]] scores \u2014 higher familiarity = better [[accuracy]].",
    position: "bottom",
  },
  {
    id: "reg-2",
    screen: "calendar",
    targetSelector: "calendar-activities",
    title: "Build Local Knowledge",
    description:
      "Schedule matches in your region. Every activity increases sub-region familiarity. You gain accuracy bonuses others don\u2019t.",
    position: "left",
    nextStep: "activityScheduled",
  },
  {
    id: "reg-3",
    screen: "dashboard",
    targetSelector: "nav-network",
    title: "Your Regional Network",
    description:
      "Your contacts have deeper roots in your territory. High-relationship local contacts share exclusive intel.",
    position: "bottom",
  },
  {
    id: "reg-4",
    screen: "dashboard",
    targetSelector: "nav-finances",
    title: "Retainer Contracts",
    description:
      "Clubs hire Regional Experts on [[retainer]] for territory coverage. Build regional [[reputation]] to attract better offers.",
    position: "bottom",
  },
];

const dataMission: TutorialStep[] = [
  {
    id: "data-1",
    screen: "calendar",
    targetSelector: "calendar-activities",
    title: "Run a Database Query",
    description:
      "Schedule \u2018Database Query\u2019 to mine statistical data. Exclusive to Data Scouts. Surfaces anomalies others can\u2019t see.",
    position: "left",
    nextStep: "dataActivityScheduled",
  },
  {
    id: "data-2",
    screen: "dashboard",
    targetSelector: "dashboard-predictions",
    title: "Prediction Market",
    description:
      "Make predictions about player performance. Correct predictions earn bounties and grow your accuracy rating.",
    position: "right",
  },
  {
    id: "data-3",
    screen: "dashboard",
    targetSelector: "dashboard-data-analysts",
    title: "Build Your Team",
    description:
      "Hire data analysts to generate passive reports. Assign each to a league for continuous monitoring.",
    position: "right",
  },
  {
    id: "data-4",
    screen: "calendar",
    targetSelector: "calendar-activities",
    title: "The Data Loop",
    description:
      "Query \u2192 Flag \u2192 Observe \u2192 Validate. Schedule \u2018Attend Match\u2019 for a flagged player to confirm your statistical read with your own eyes.",
    position: "left",
  },
];

// ---------------------------------------------------------------------------
// Aha moment sequences (1 step each)
// ---------------------------------------------------------------------------

const ahaMomentYouth: TutorialSequence = {
  id: "ahaMoment:youth",
  name: "Youth Placed!",
  steps: [
    {
      id: "aha-youth",
      screen: "inbox",
      targetSelector: "inbox-latest",
      title: "Youth Placed!",
      description:
        "A club accepted your [[placement-report]]. You earned a fee and started tracking their career. If they make a debut, you earn [[legacy-score]]. This is your superpower.",
      position: "right",
    },
  ],
};

const ahaMomentFirstTeam: TutorialSequence = {
  id: "ahaMoment:firstTeam",
  name: "Your Report Changed the Conversation",
  steps: [
    {
      id: "aha-firstTeam",
      screen: "inbox",
      targetSelector: "inbox-latest",
      title: "Your Report Changed the Conversation",
      description:
        "The club put your recommendation into its recruitment process. You earned attention and a next step; now the trial, negotiation, and registered movement decide whether it becomes a signing. This is First Team scouting \u2014 influencing decisions without controlling the outcome.",
      position: "right",
    },
  ],
};

const ahaMomentRegional: TutorialSequence = {
  id: "ahaMoment:regional",
  name: "Regional Knowledge Paid Off",
  steps: [
    {
      id: "aha-regional",
      screen: "matchSummary",
      targetSelector: "match-summary-accuracy",
      title: "Regional Knowledge Paid Off",
      description:
        "Your [[familiarity]] gave you an [[accuracy]] bonus. Others see wider [[confidence]] ranges. Deep [[regional-knowledge]] is your edge.",
      position: "right",
    },
  ],
};

const ahaMomentData: TutorialSequence = {
  id: "ahaMoment:data",
  name: "Anomaly Validated!",
  steps: [
    {
      id: "aha-data",
      screen: "inbox",
      targetSelector: "inbox-latest",
      title: "Anomaly Validated!",
      description:
        "Your [[anomaly-detection]] flag was correct. Live [[observation]] confirms the data. [[prediction]] bounty earned. Flag, observe, validate, profit.",
      position: "right",
    },
  ],
};

// ---------------------------------------------------------------------------
// Onboarding sequence composer
// ---------------------------------------------------------------------------

const MISSIONS: Record<Specialization, TutorialStep[]> = {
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
): TutorialSequence {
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

const onboardingSequences: TutorialSequence[] = SPECS.flatMap((spec) =>
  CAREERS.map((career) => buildOnboardingSequence(spec, career)),
);

// ---------------------------------------------------------------------------
// Legacy sequences (unchanged)
// ---------------------------------------------------------------------------

const firstReport: TutorialSequence = {
  id: "firstReport",
  name: "Writing Your First Report",
  steps: [
    {
      id: "fr-1",
      screen: "reportWriter",
      targetSelector: "report-conviction",
      title: "Conviction Levels",
      description:
        "Choose how strongly you back this player. Higher [[conviction-level]] stakes your [[reputation]] \u2014 be accurate or pay the price.",
      position: "right",
    },
    {
      id: "fr-2",
      screen: "reportWriter",
      targetSelector: "report-attributes",
      title: "Attribute Confidence",
      description:
        "Each attribute shows your [[confidence]] level based on [[observation]]s. Low-confidence attributes carry more risk in your report.",
      position: "bottom",
    },
    {
      id: "fr-3",
      screen: "reportWriter",
      targetSelector: "report-strengths",
      title: "Strengths and Weaknesses",
      description:
        "Highlight what stands out. Your written assessment carries weight \u2014 clubs read between the lines.",
      position: "top",
    },
    {
      id: "fr-4",
      screen: "reportWriter",
      targetSelector: "report-submit",
      title: "Submit and Live with It",
      description:
        "Once submitted, a report is permanent. If the player performs well, your reputation grows. If not, it takes a hit.",
      position: "top",
      nextStep: "reportSubmitted",
    },
  ],
};

const careerProgression: TutorialSequence = {
  id: "careerProgression",
  name: "Career Progression",
  steps: [
    {
      id: "cp-1",
      screen: "career",
      targetSelector: "career-tier-benefits",
      title: "New Tier Benefits",
      description:
        "You\u2019ve reached a new [[career-tier]]. Each tier unlocks access to higher-profile leagues, more club [[contact]]s, and greater weekly budgets.",
      position: "bottom",
    },
    {
      id: "cp-2",
      screen: "career",
      targetSelector: "career-perk-tree",
      title: "Perk Tree",
      description:
        "Spend earned [[perk]] points to specialise your scout. Perks compound over time \u2014 choose a path that suits your playstyle.",
      position: "right",
    },
    {
      id: "cp-3",
      screen: "calendar",
      targetSelector: "calendar-activities",
      title: "New Activities Unlocked",
      description:
        "Your new tier has unlocked additional scouting activities. Check the activity panel to see what\u2019s now available to you.",
      position: "left",
    },
  ],
};

const firstMatch: TutorialSequence = {
  id: "firstMatch",
  name: "Your First Match",
  steps: [
    {
      id: "fm-1",
      screen: "match",
      targetSelector: "match-scoreboard",
      title: "Scoreboard",
      description:
        "This is the match scoreboard. Track the score and current minute as the match unfolds.",
      position: "bottom",
    },
    {
      id: "fm-2",
      screen: "match",
      targetSelector: "match-phase-desc",
      title: "Phase Description",
      description:
        "Each match is broken into 12\u201318 phases. Read the tactical context \u2014 it tells you what kind of play is happening.",
      position: "bottom",
    },
    {
      id: "fm-3",
      screen: "match",
      targetSelector: "match-pitch",
      title: "Pitch View",
      description:
        "Players are shown on the pitch. Larger dots indicate players involved in the current phase.",
      position: "right",
    },
    {
      id: "fm-4",
      screen: "match",
      targetSelector: "match-commentary",
      title: "Commentary",
      description:
        "Events appear here as the phase unfolds. Quality dots next to each event show how well the player performed.",
      position: "top",
    },
    {
      id: "fm-5",
      screen: "match",
      targetSelector: "match-focus-panel",
      title: "Focus a Player",
      description:
        "Click a player on the pitch or use \u2018Add Focus\u2019 to track up to 3 players. Focused players reveal more attributes with better accuracy.",
      position: "left",
    },
    {
      id: "fm-6",
      screen: "match",
      targetSelector: "match-focus-lens",
      title: "Choose a Lens",
      description:
        "Choose a [[focus-lens]] to focus your [[observation]]: Technical, Physical, Mental, Tactical, or General. The lens determines which attributes are deepened.",
      position: "left",
    },
    {
      id: "fm-7",
      screen: "match",
      targetSelector: "match-involved-players",
      title: "Involved Players",
      description:
        "These are the players involved in the current phase. Focused players appear in green \u2014 they get bonus accuracy on their readings.",
      position: "left",
    },
    {
      id: "fm-8",
      screen: "match",
      targetSelector: "match-advance-btn",
      title: "Advance the Match",
      description:
        "Click \u2018Next Phase\u2019 when you\u2019re ready to move on. At the end of the match, all your observations are saved automatically.",
      position: "top",
    },
  ],
};

const firstReportWriting: TutorialSequence = {
  id: "firstReportWriting",
  name: "Writing Your First Report",
  steps: [
    {
      id: "frw-1",
      screen: "reportWriter",
      targetSelector: "report-observation-summary",
      title: "Select a Player",
      description:
        "This shows how many times you\u2019ve observed this player and from which contexts. More [[observation]]s mean higher [[confidence]].",
      position: "bottom",
    },
    {
      id: "frw-2",
      screen: "reportWriter",
      targetSelector: "report-attributes",
      title: "Confidence Display",
      description:
        "These bars show your confidence in each attribute reading. Green means reliable data, amber is moderate, red is uncertain.",
      position: "bottom",
    },
    {
      id: "frw-3",
      screen: "reportWriter",
      targetSelector: "report-conviction",
      title: "Conviction Level",
      description:
        "Choose your [[conviction-level]]. Higher conviction means bigger [[reputation]] stakes \u2014 a [[table-pound]] is your career on the line.",
      position: "right",
    },
    {
      id: "frw-4",
      screen: "reportWriter",
      targetSelector: "report-strengths",
      title: "Strengths & Weaknesses",
      description:
        "Highlight what stood out from your observations. Clubs read these to understand your assessment beyond raw numbers.",
      position: "top",
    },
    {
      id: "frw-5",
      screen: "reportWriter",
      targetSelector: "report-submit",
      title: "Submit Your Report",
      description:
        "Your report goes to the club. Their response depends on [[report-quality]], your [[reputation]], and [[conviction-level]].",
      position: "top",
      nextStep: "reportSubmitted",
    },
  ],
};

// ---------------------------------------------------------------------------
// Travel tutorial sequence
// ---------------------------------------------------------------------------

const firstTravel: TutorialSequence = {
  id: "firstTravel",
  name: "International Travel",
  steps: [
    {
      id: "travel-1",
      screen: "internationalView",
      targetSelector: "travel-world-map",
      title: "The World Map",
      description:
        "This is your world map. Countries are coloured by your [[familiarity]] \u2014 higher familiarity means better scouting [[accuracy]] when you visit.",
      position: "bottom",
    },
    {
      id: "travel-2",
      screen: "internationalView",
      targetSelector: "travel-world-map",
      title: "Click a Country",
      description:
        "Click any country to see intel: familiarity, leagues, clubs, and travel costs. Nearby countries are cheaper and faster to reach.",
      position: "bottom",
      nextStep: "countryClicked",
    },
    {
      id: "travel-3",
      screen: "internationalView",
      targetSelector: "travel-booking-section",
      title: "Booking Travel",
      description:
        "Travel duration and cost depend on distance. Same-continent trips are quick and cheap; intercontinental trips take longer and cost more. While abroad, you can only attend matches in that country.",
      position: "left",
    },
    {
      id: "travel-4",
      screen: "internationalView",
      targetSelector: "travel-familiarity",
      title: "Familiarity Matters",
      description:
        "Your [[familiarity]] with a country affects scouting [[accuracy]]. Submit reports, make [[contact]]s, and find talent abroad to grow familiarity. Low familiarity means wider [[confidence]] ranges on your attribute readings.",
      position: "left",
    },
    {
      id: "travel-5",
      screen: "internationalView",
      targetSelector: "travel-location-hud",
      title: "Coming Home",
      description:
        "When your trip ends, you return home automatically. Plan your calendar around travel \u2014 you\u2019ll need rest days after long trips.",
      position: "bottom",
    },
  ],
};

// ---------------------------------------------------------------------------
// Contextual mini-tutorials (Phase 4A)
// ---------------------------------------------------------------------------

const equipmentGuide: TutorialSequence = {
  id: "contextual:equipment",
  name: "Equipment Guide",
  steps: [
    {
      id: "equip-1",
      screen: "equipment",
      targetSelector: "equipment-loadout",
      title: "Your Loadout",
      description:
        "You have 5 [[equipment-slot]]s: Notebook, Video, Travel, Network, and Analysis. Each item provides passive [[equipment-bonus]]es to your scouting.",
      position: "bottom",
    },
    {
      id: "equip-2",
      screen: "equipment",
      targetSelector: "equipment-shop",
      title: "Upgrade Strategy",
      description:
        "Higher-tier items cost more but compound your edge. Prioritise items that align with your [[specialization]].",
      position: "right",
    },
    {
      id: "equip-3",
      screen: "equipment",
      targetSelector: "equipment-loadout",
      title: "Fill Every Slot",
      description:
        "Empty slots mean missed [[accuracy]] bonuses. Fill every slot before a big scouting week.",
      position: "bottom",
    },
  ],
};

const npcManagementGuide: TutorialSequence = {
  id: "contextual:npcManagement",
  name: "NPC Scout Management",
  steps: [
    {
      id: "npc-1",
      screen: "npcManagement",
      targetSelector: "npc-roster",
      title: "Your Club Scouting Team",
      description:
        "[[npc-scout]]s work territories you assign. They generate reports automatically, freeing you to focus on priority targets.",
      position: "bottom",
    },
    {
      id: "npc-2",
      screen: "npcManagement",
      targetSelector: "npc-territory",
      title: "Territory Assignment",
      description:
        "Assign each scout to a league or region. Their skills affect [[report-quality]] — match their strengths to the right territory.",
      position: "right",
    },
    {
      id: "npc-3",
      screen: "npcManagement",
      targetSelector: "npc-reports",
      title: "Review Their Work",
      description:
        "Check NPC reports regularly. They flag players worth your personal attention. Good scouts save you weeks of searching.",
      position: "left",
    },
  ],
};

const freeAgentGuide: TutorialSequence = {
  id: "contextual:freeAgent",
  name: "Free Agent System",
  steps: [
    {
      id: "fa-1",
      screen: "agency",
      targetSelector: "freeagents-list",
      title: "Free Agent Pool",
      description:
        "Players without a club are available here. No [[transfer-window]] needed — they can be placed any time.",
      position: "bottom",
    },
    {
      id: "fa-2",
      screen: "agency",
      targetSelector: "freeagents-negotiate",
      title: "Negotiate Terms",
      description:
        "When a client is interested, open negotiations. Your [[reputation]] and the player's situation determine your leverage.",
      position: "right",
    },
    {
      id: "fa-3",
      screen: "agency",
      targetSelector: "freeagents-list",
      title: "Hidden Gems",
      description:
        "Some free agents are overlooked talent. Strong [[observation]]s and correct [[conviction-level]]s on free agents build your [[reputation]] fast.",
      position: "bottom",
    },
  ],
};

const networkGuide: TutorialSequence = {
  id: "contextual:network",
  name: "Network Basics",
  steps: [
    {
      id: "net-1",
      screen: "network",
      targetSelector: "network-contacts",
      title: "Your Contacts",
      description:
        "Every [[contact]] you meet is catalogued here. 11 types exist: agents, scouts, club staff, journalists, and more.",
      position: "bottom",
    },
    {
      id: "net-2",
      screen: "network",
      targetSelector: "network-meet",
      title: "Build Relationships",
      description:
        "Schedule meetings to build [[relationship]] scores. High scores unlock exclusive [[intel]] and referrals.",
      position: "right",
    },
    {
      id: "net-3",
      screen: "network",
      targetSelector: "network-intel",
      title: "Intel Network",
      description:
        "Trusted contacts share transfer rumours, player tips, and competitive intelligence. Not all intel is accurate — learn who to trust.",
      position: "left",
    },
  ],
};

const rivalGuide: TutorialSequence = {
  id: "contextual:rival",
  name: "Rival System",
  steps: [
    {
      id: "rival-1",
      screen: "rivals",
      targetSelector: "rivals-list",
      title: "Known Rivals",
      description:
        "[[rival-scout]]s compete for the same targets. Track who they are and what they're watching.",
      position: "bottom",
    },
    {
      id: "rival-2",
      screen: "rivals",
      targetSelector: "rivals-intel",
      title: "Competitive Intelligence",
      description:
        "Your [[contact]] network warns you when rivals are closing in. Use advance warning to move faster on priority targets.",
      position: "right",
    },
  ],
};

// ---------------------------------------------------------------------------
// New aha moments (Phase 4C)
// ---------------------------------------------------------------------------

const ahaMomentEquipment: TutorialSequence = {
  id: "ahaMoment:equipment",
  name: "Equipment Bonus Active!",
  steps: [
    {
      id: "aha-equipment",
      screen: "dashboard",
      targetSelector: "dashboard-overview",
      title: "Equipment Bonus Active!",
      description:
        "Your new gear just improved your [[accuracy]]! [[equipment-bonus]]es compound — fill every [[equipment-slot]] for maximum effect.",
      position: "right",
    },
  ],
};

const ahaMomentNpcReport: TutorialSequence = {
  id: "ahaMoment:npcReport",
  name: "NPC Scout Report!",
  steps: [
    {
      id: "aha-npc",
      screen: "inbox",
      targetSelector: "inbox-latest",
      title: "Your Scout Delivered!",
      description:
        "Your [[npc-scout]] submitted their first report. Review it — they may have found someone worth your personal attention.",
      position: "right",
    },
  ],
};

const ahaMomentFreeAgent: TutorialSequence = {
  id: "ahaMoment:freeAgent",
  name: "Free Agent Signed!",
  steps: [
    {
      id: "aha-freeagent",
      screen: "inbox",
      targetSelector: "inbox-latest",
      title: "Free Agent Signed!",
      description:
        "You discovered and placed a free agent. No [[transfer-window]] needed, no fee — pure [[reputation]] gain.",
      position: "right",
    },
  ],
};

const ahaMomentSeasonAward: TutorialSequence = {
  id: "ahaMoment:seasonAward",
  name: "Season Award!",
  steps: [
    {
      id: "aha-award",
      screen: "dashboard",
      targetSelector: "dashboard-reputation",
      title: "Season Award!",
      description:
        "You won a season award! Your [[reputation]] just got a significant boost. Keep delivering quality work.",
      position: "bottom",
    },
  ],
};

const ahaMomentContactIntel: TutorialSequence = {
  id: "ahaMoment:contactIntel",
  name: "Contact Intel Confirmed!",
  steps: [
    {
      id: "aha-contact-intel",
      screen: "network",
      targetSelector: "network-intel",
      title: "Intel Confirmed!",
      description:
        "Your [[contact]]'s tip was right. Build that [[relationship]] — reliable [[intel]] sources are invaluable.",
      position: "right",
    },
  ],
};

const ahaMomentPerkActivated: TutorialSequence = {
  id: "ahaMoment:perkActivated",
  name: "Perk Activated!",
  steps: [
    {
      id: "aha-perk",
      screen: "match",
      targetSelector: "match-focus-panel",
      title: "Perk Activated!",
      description:
        "Your [[perk]] just kicked in during the match! [[specialization]] perks compound over time — each one makes you better at what you do.",
      position: "left",
    },
  ],
};

// ---------------------------------------------------------------------------
// Weekly mentor check-ins (Phase 5C)
// ---------------------------------------------------------------------------

const weeklyCheckinWeek2: TutorialSequence = {
  id: "mentorCheckin:week2",
  name: "Week 2 Check-in",
  steps: [
    {
      id: "checkin-w2",
      screen: "dashboard",
      targetSelector: "dashboard-overview",
      title: "Good First Week",
      description:
        "Solid start. Now let's talk about building your network. [[contact]]s share [[intel]] and open doors — schedule a meeting when you can.",
      position: "right",
    },
  ],
};

const weeklyCheckinWeek3: TutorialSequence = {
  id: "mentorCheckin:week3",
  name: "Week 3 Check-in",
  steps: [
    {
      id: "checkin-w3",
      screen: "dashboard",
      targetSelector: "dashboard-overview",
      title: "Finding Your Rhythm",
      description:
        "You're getting the hang of it. Time to think about your career path. Check your [[career-tier]] progress and explore your [[perk]] options.",
      position: "right",
    },
  ],
};

const weeklyCheckinWeek4: TutorialSequence = {
  id: "mentorCheckin:week4",
  name: "Week 4 Check-in",
  steps: [
    {
      id: "checkin-w4",
      screen: "dashboard",
      targetSelector: "dashboard-overview",
      title: "Building Momentum",
      description:
        "You've been at this for a month now. Your [[reputation]] is taking shape. Keep submitting quality reports — clubs are starting to notice.",
      position: "right",
    },
  ],
};

// ---------------------------------------------------------------------------
// Exported collection
// ---------------------------------------------------------------------------

export const TUTORIAL_SEQUENCES: TutorialSequence[] = [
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
const sequenceMap = new Map<string, TutorialSequence>(
  TUTORIAL_SEQUENCES.map((s) => [s.id, s]),
);

/** Look up a sequence by its id. Returns undefined if not found. */
export function getSequenceById(id: string): TutorialSequence | undefined {
  return sequenceMap.get(id);
}
