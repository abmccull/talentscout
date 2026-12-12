"use client";

import { getSpecTier3Label } from "@/engine/finance/specializationIncome";
import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useGameStore } from "@/stores/gameStore";
import { useTutorialStore } from "@/stores/tutorialStore";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card";
import {
  OpeningModeSelector,
  type VeteranOpeningMode,
} from "@/components/game/new-game/OpeningModeSelector";
import { GuidedHourChoice } from "@/components/game/new-game/GuidedHourChoice";
import type { Specialization, NewGameConfig, ScoutSkill, DifficultyLevel } from "@/engine/core/types";
import { DIFFICULTY_DESCRIPTIONS } from "@/engine/core/difficulty";
import { getCountryData, getCountryOptions, getSecondaryCountryOptions } from "@/data/index";
import {
  IS_DEMO,
  IS_YOUTH_EARLY_ACCESS,
  YOUTH_EARLY_ACCESS_ALLOWED_SPECS,
} from "@/lib/demo";
import {
  BASE_SKILLS,
  SKILL_MINIMUMS,
  ALLOCATION_MAX,
  BONUS_POINTS,
  validateSkillAllocations,
} from "@/engine/scout/creation";
import { ScreenBackground } from "@/components/ui/screen-background";
import { TacticalAmbientBackdrop } from "@/components/game/TacticalAmbientBackdrop";
import { CastPortrait, getMentorPortraitId } from "@/components/game/CastPortrait";
import { ScoutCardSurface, type ScoutCardValues } from "@/components/game/new-game/ScoutCardSignOverlay";
import {
  CUSTOM_SETUP_REQUEST_KEY,
  YOUTH_INSTINCT_PRESETS,
  markPendingScoutCard,
} from "@/components/game/new-game/scoutCardPresets";
import { ChevronLeft, ChevronRight, Radio, SlidersHorizontal, Sparkles } from "lucide-react";
import {
  readLegacyProfile,
  getAvailablePerks,
  hasCompletedCareer,
  MAX_ACTIVE_PERKS,
} from "@/engine/career/legacy";
import { getLatestCareerSignatureSummary } from "@/engine/career/legacySignature";
import {
  DEFAULT_SCOUT_DOCTRINE_ID,
  DEFAULT_SCOUT_FLAW_ID,
  DEFAULT_SCOUT_ORIGIN_ID,
  SCOUT_DOCTRINES,
  SCOUT_FLAWS,
  SCOUT_ORIGINS,
  type ScoutDoctrineId,
  type ScoutFlawId,
  type ScoutOriginId,
} from "@/engine/run";

// ---------------------------------------------------------------------------
// Static data
// ---------------------------------------------------------------------------

const SPECIALIZATIONS: {
  id: Specialization;
  name: string;
  tagline: string;
  desc: string;
  playstyle: string;
  exclusiveFeatures: string[];
  exclusiveActivities: string[];
  /** For specs whose depth comes from systemic bonuses rather than unique activities. */
  systemBonuses?: string[];
  keyStrength: string;
}[] = [
  {
    id: "youth",
    name: "Youth Scout",
    tagline: "The long game",
    desc: "Find the wonderkids before anyone else. Visit academies, attend youth tournaments, and project which 16-year-olds will become world-class players.",
    playstyle: "Patient, intuitive gameplay. You won't see results for seasons — but when your discovery becomes a star, nothing beats it.",
    exclusiveFeatures: [
      "Academy visits & youth tournament scouting",
      "Gut feelings — intuitive reads on young talent",
      "Player placement — recommend youth to clubs",
      "Alumni tracking — watch your discoveries grow",
      "Venue discovery — find hidden training grounds",
      "Home country scouting advantage",
    ],
    exclusiveActivities: [
      "Academy Visit",
      "Youth Tournament",
      "School Match",
      "Grassroots Tournament",
      "Academy Trial Day",
      "Youth Festival",
      "Follow-Up Session",
      "Parent Coach Meeting",
      "Write Placement Report",
    ],
    keyStrength: "Potential Assessment — the best at projecting a player's ceiling",
  },
  {
    id: "firstTeam",
    name: "First Team Scout",
    tagline: "High stakes, immediate impact",
    desc: "Your manager needs a left-back who fits the system, is under 28, and costs less than £20M. Find them — or your job is on the line.",
    playstyle: "High-pressure, results-driven gameplay. Your manager sets transfer targets and you must deliver players who fit the tactical system and perform immediately.",
    exclusiveFeatures: [
      "Manager directives — fulfil specific transfer briefs",
      "Club response pipeline — see your picks signed or rejected",
      "System fit analysis — tactical compatibility scoring",
      "Transfer tracker — monitor your signings' performance",
      "Trial matches — prove a player's quality in-house",
      "Contract negotiation assists",
    ],
    exclusiveActivities: ["Reserve Match", "Scouting Mission", "Opposition Analysis", "Agent Showcase", "Trial Match", "Contract Negotiation"],
    keyStrength: "Player Judgment — the best at assessing current ability level",
  },
  {
    id: "regional",
    name: "Regional Expert",
    tagline: "Know every pitch, every prospect",
    desc: "Deep knowledge of a specific region gives you connections and insights no outsider can match. You find hidden gems before the big clubs even know they exist.",
    playstyle: "Network-focused gameplay. Your local contacts, cultural expertise, and regional reputation open doors that other scouts can't access.",
    exclusiveFeatures: [
      "Regional reputation & territory bonuses",
      "Stronger local contact network",
      "Hidden gem discovery advantage",
      "Choose your starting region",
      "Cross-league transfer insights",
      "Cultural scouting expertise",
    ],
    exclusiveActivities: [],
    systemBonuses: [
      "Scouting accuracy +25% in your home region",
      "Contact relationships build 2x faster locally",
      "Sub-region familiarity unlocks hidden venues",
      "Higher hidden gem discovery rate",
      "Cross-league intel from regional contacts",
    ],
    keyStrength: "Balanced skills — strong generalist with deep regional knowledge",
  },
  {
    id: "data",
    name: "Data Scout",
    tagline: "Numbers reveal what eyes miss",
    desc: "Query statistical databases, detect anomalies in player data, and make predictions about who's about to break out — or break down.",
    playstyle: "Analytical, systems-driven gameplay. You manage an analytics team, build statistical profiles, and earn 'Oracle' status by making accurate predictions.",
    exclusiveFeatures: [
      "Database queries — filter players by statistical criteria",
      "Statistical profiling with percentile rankings",
      "Prediction system — forecast breakouts, declines & transfers",
      "Oracle status — earn prestige through prediction accuracy",
      "Analytics team — hire & manage NPC data analysts",
      "Market inefficiency scanner",
    ],
    exclusiveActivities: ["Database Query", "Deep Video Analysis", "Stats Briefing", "Data Conference", "Algorithm Calibration", "Market Inefficiency Scan", "Analytics Team Meeting"],
    keyStrength: "Data Literacy — the best at interpreting statistics and spotting anomalies",
  },
];

/** Income focus descriptions per spec, shown during specialization selection. */
const SPEC_INCOME_INFO: Record<Specialization, { focus: string }> = {
  youth: {
    focus: "Placement Fees +50% | Report Sales -25%",
  },
  firstTeam: {
    focus: "Transfer Bonuses +50% | Placement Fees -25%",
  },
  regional: {
    focus: "Report Sales +50% | Transfer Bonuses -25%",
  },
  data: {
    focus: "Consulting Fees +50% | Placement Fees -25%",
  },
};

const NATIONALITY_OPTIONS: string[] = [
  "English",
  "Spanish",
  "German",
  "French",
  "Brazilian",
  "Argentine",
  "Italian",
  "Dutch",
  "Portuguese",
  "Belgian",
  // Secondary regions
  "American",
  "Mexican",
  "Canadian",
  "Nigerian",
  "Ghanaian",
  "Ivorian",
  "Egyptian",
  "South African",
  "Senegalese",
  "Cameroonian",
  "Japanese",
  "South Korean",
  "Saudi",
  "Chinese",
  "Australian",
  "New Zealander",
];

interface StartingClub {
  id: string;
  name: string;
}

/** Read exactly the top-flight clubs the world generator will create, including local mods. */
export async function loadStartingClubGroups(keys: string[]): Promise<Record<string, StartingClub[]>> {
  const groups = await Promise.all(keys.map(async (key) => {
    const country = await getCountryData(key);
    const clubs = country.secondary ? [] : country.leagues.filter((league) => league.tier === 1)
      .flatMap((league) => league.clubs.map(({ id, name }) => ({ id, name })));
    return [key, clubs] as const;
  }));
  return Object.fromEntries(groups);
}

const COUNTRY_OPTIONS = getCountryOptions();
const SECONDARY_OPTIONS = getSecondaryCountryOptions();

/** Group secondary countries by region for the info panel. */
const SECONDARY_REGIONS = (() => {
  const grouped: Record<string, { name: string; clubCount: number }[]> = {};
  for (const c of SECONDARY_OPTIONS) {
    if (!grouped[c.region]) grouped[c.region] = [];
    grouped[c.region].push({ name: c.name, clubCount: c.clubCount });
  }
  return Object.entries(grouped).map(([name, countries]) => ({ name, countries }));
})();

// ---------------------------------------------------------------------------
// Wizard step definitions
// ---------------------------------------------------------------------------

const FULL_GAME_STEPS = [
  { id: 1, label: "Identity" },
  { id: 2, label: "Specialization" },
  { id: 3, label: "Skills" },
  { id: 4, label: "Position" },
  { id: 5, label: "World" },
  { id: 6, label: "Review" },
] as const;

const YOUTH_EA_STEPS = [
  { id: 1, label: "Identity" },
  { id: 3, label: "Skills" },
  { id: 5, label: "World" },
  { id: 6, label: "Review" },
] as const;

type YouthSkillPresetId = "potential" | "technical" | "character" | "balanced" | "custom";

const YOUTH_SKILL_PRESETS: Array<{
  id: Exclude<YouthSkillPresetId, "custom">;
  name: string;
  description: string;
  scoutingEdge: string;
  originId: ScoutOriginId;
  flawId: ScoutFlawId;
  doctrineId: ScoutDoctrineId;
  allocations: Partial<Record<ScoutSkill, number>>;
}> = [
  {
    id: "potential",
    name: "Projection Specialist",
    description: "Best at estimating ceilings and revising long-term potential calls.",
    scoutingEdge: "Spot long-term potential before a young player's technique and confidence fully develop.",
    originId: "academy-apprentice",
    flawId: "stubborn-convictions",
    doctrineId: "evidence-first",
    allocations: { potentialAssessment: 5, psychologicalRead: 2, playerJudgment: 1 },
  },
  {
    id: "technical",
    name: "Technical Spotter",
    description: "Finds unusual technique early, with less emphasis on physical evidence.",
    scoutingEdge: "Pick out disguised touches, passing detail, and technical habits others overlook.",
    originId: "former-player",
    flawId: "unknown-quantity",
    doctrineId: "move-before-market",
    allocations: { technicalEye: 5, playerJudgment: 2, potentialAssessment: 1 },
  },
  {
    id: "character",
    name: "Character Reader",
    description: "Prioritizes mentality, temperament, and responses to pressure.",
    scoutingEdge: "Read mentality, temperament, and how players respond when the pressure changes.",
    originId: "grassroots-organizer",
    flawId: "fragile-network",
    doctrineId: "relationships-first",
    allocations: { psychologicalRead: 6, potentialAssessment: 1, playerJudgment: 1 },
  },
  {
    id: "balanced",
    name: "Field Investigator",
    description: "A flexible evidence-gatherer with no dominant blind spot.",
    scoutingEdge: "Build broader evidence profiles with fewer blind spots, though certainty develops more slowly.",
    originId: "academy-apprentice",
    flawId: "travel-worn",
    doctrineId: "evidence-first",
    allocations: {
      technicalEye: 2,
      physicalAssessment: 1,
      psychologicalRead: 1,
      tacticalUnderstanding: 1,
      dataLiteracy: 1,
      playerJudgment: 1,
      potentialAssessment: 1,
    },
  },
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function NewGameScreen() {
  const setScreen = useGameStore((state) => state.setScreen);
  const startNewGame = useGameStore((state) => state.startNewGame);
  const startNewGamePlus = useGameStore((state) => state.startNewGamePlus);
  const guidedSessionCompleted = useTutorialStore((state) => state.guidedSessionCompleted);
  const tutorialsDismissed = useTutorialStore((state) => state.dismissed);
  const isExperiencedYouthPlayer = IS_YOUTH_EARLY_ACCESS
    && (guidedSessionCompleted || tutorialsDismissed);

  // Legacy profile (read once on mount)
  const legacyProfile = useMemo(() => readLegacyProfile(), []);
  const isNewGamePlusAvailable = hasCompletedCareer(legacyProfile);
  const availablePerks = useMemo(() => getAvailablePerks(legacyProfile), [legacyProfile]);
  const signatureSummary = useMemo(
    () => getLatestCareerSignatureSummary(legacyProfile),
    [legacyProfile],
  );

  // New Game+ state
  const [isNewGamePlusMode, setIsNewGamePlusMode] = useState(false);
  const [selectedPerkIds, setSelectedPerkIds] = useState<string[]>([]);
  const [isStarting, setIsStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const startInFlightRef = useRef(false);
  const [openingMode, setOpeningMode] = useState<"auto" | VeteranOpeningMode>(() =>
    isExperiencedYouthPlayer ? "dynamic" : "auto",
  );
  const effectiveOpeningMode: "auto" | VeteranOpeningMode = isExperiencedYouthPlayer
    ? openingMode === "auto" ? "dynamic" : openingMode
    : openingMode === "desk" ? "desk" : "auto";
  const [guideFirstHour, setGuideFirstHour] = useState(!isExperiencedYouthPlayer);
  const showGuidedHourChoice = IS_YOUTH_EARLY_ACCESS
    && (effectiveOpeningMode === "auto" || effectiveOpeningMode === "tutorial");

  const togglePerk = (perkId: string) => {
    setSelectedPerkIds((prev) => {
      if (prev.includes(perkId)) {
        return prev.filter((id) => id !== perkId);
      }
      if (prev.length >= MAX_ACTIVE_PERKS) return prev;
      return [...prev, perkId];
    });
  };

  // Wizard navigation
  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [showCustomSetup, setShowCustomSetup] = useState(() => {
    if (!IS_YOUTH_EARLY_ACCESS) return true;
    if (isExperiencedYouthPlayer) return true;
    if (typeof window === "undefined") return false;
    try {
      const requested = window.sessionStorage.getItem(CUSTOM_SETUP_REQUEST_KEY) === "1";
      if (requested) window.sessionStorage.removeItem(CUSTOM_SETUP_REQUEST_KEY);
      return requested;
    } catch {
      return false;
    }
  });

  // Identity — pre-filled realistic defaults so primary CTA is never blocked
  const [firstName, setFirstName] = useState("Sam");
  const [lastName, setLastName] = useState("Mercer");
  const [age, setAge] = useState(28);
  const [nationality, setNationality] = useState<string>("English");
  const [avatarId, setAvatarId] = useState(1);

  // Specialization
  const [specialization, setSpecializationRaw] = useState<Specialization>("youth");
  const setSpecialization = (spec: Specialization) => {
    const nextSpecialization =
      IS_YOUTH_EARLY_ACCESS && !YOUTH_EARLY_ACCESS_ALLOWED_SPECS.includes(spec)
        ? "youth"
        : spec;
    setSpecializationRaw(nextSpecialization);
    setSkillAllocations({});
    setSelectedSkillPreset("custom");
  };

  // Skill allocations — default to Eye for Talent so Scout Card is immediately ready
  const defaultPreset = YOUTH_SKILL_PRESETS[0]!;
  const [skillAllocations, setSkillAllocations] = useState<Partial<Record<ScoutSkill, number>>>(() =>
    IS_YOUTH_EARLY_ACCESS ? { ...defaultPreset.allocations } : {},
  );
  const [selectedSkillPreset, setSelectedSkillPreset] = useState<YouthSkillPresetId>(
    IS_YOUTH_EARLY_ACCESS ? defaultPreset.id : "custom",
  );
  const [originId, setOriginId] = useState<ScoutOriginId>(
    IS_YOUTH_EARLY_ACCESS ? defaultPreset.originId : DEFAULT_SCOUT_ORIGIN_ID,
  );
  const [flawId, setFlawId] = useState<ScoutFlawId>(
    IS_YOUTH_EARLY_ACCESS ? defaultPreset.flawId : DEFAULT_SCOUT_FLAW_ID,
  );
  const [doctrineId, setDoctrineId] = useState<ScoutDoctrineId>(
    IS_YOUTH_EARLY_ACCESS ? defaultPreset.doctrineId : DEFAULT_SCOUT_DOCTRINE_ID,
  );

  const applyYouthPersona = (preset: (typeof YOUTH_SKILL_PRESETS)[number]) => {
    setSelectedSkillPreset(preset.id);
    setSkillAllocations({ ...preset.allocations });
    setOriginId(preset.originId);
    setFlawId(preset.flawId);
    setDoctrineId(preset.doctrineId);
  };

  // Starting position
  const [startingPosition, setStartingPosition] = useState<"freelance" | "club">("freelance");
  const [startingClubId, setStartingClubId] = useState<string>("");

  useEffect(() => {
    if (IS_YOUTH_EARLY_ACCESS) {
      setStartingPosition("freelance");
      setStartingClubId("");
    }
  }, []);

  // Football world
  const [selectedCountries, setSelectedCountries] = useState<string[]>(["england"]);
  const [startingCountry, setStartingCountry] = useState<string>("england");

  const [startingClubGroups, setStartingClubGroups] = useState<Record<string, StartingClub[]>>({});
  const [clubLoadState, setClubLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [clubLoadAttempt, setClubLoadAttempt] = useState(0);
  useEffect(() => {
    if (IS_YOUTH_EARLY_ACCESS || startingPosition !== "club") return;
    let current = true;
    setClubLoadState("loading");
    loadStartingClubGroups(selectedCountries).then((groups) => {
      if (!current) return;
      setStartingClubGroups(groups);
      const available = Object.values(groups).flat();
      setStartingClubId(previous => available.some(club => club.id === previous) ? previous : "");
      setClubLoadState("ready");
    }).catch(() => {
      if (!current) return;
      setStartingClubGroups({});
      setStartingClubId("");
      setClubLoadState("error");
    });
    return () => { current = false; };
  }, [selectedCountries, startingPosition, clubLoadAttempt]);

  // World settings
  const [seed, setSeed] = useState(() => Math.random().toString(36).substring(2, 10));
  const [seedWasEdited, setSeedWasEdited] = useState(false);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("normal");

  const availableSpecializations = IS_YOUTH_EARLY_ACCESS
    ? SPECIALIZATIONS.filter((spec) => YOUTH_EARLY_ACCESS_ALLOWED_SPECS.includes(spec.id))
    : SPECIALIZATIONS;
  const comingSoonSpecializations = IS_YOUTH_EARLY_ACCESS
    ? SPECIALIZATIONS.filter((spec) => !YOUTH_EARLY_ACCESS_ALLOWED_SPECS.includes(spec.id))
    : [];
  const effectiveSpecialization: Specialization = IS_YOUTH_EARLY_ACCESS
    ? YOUTH_EARLY_ACCESS_ALLOWED_SPECS[0]
    : specialization;
  const effectiveStartingPosition: "freelance" | "club" = IS_YOUTH_EARLY_ACCESS
    ? "freelance"
    : startingPosition;
  const steps = IS_YOUTH_EARLY_ACCESS ? YOUTH_EA_STEPS : FULL_GAME_STEPS;
  const currentStepIndex = Math.max(
    0,
    steps.findIndex((candidate) => candidate.id === step),
  );
  const lastStepId = steps[steps.length - 1]?.id ?? 6;

  const totalClubs = COUNTRY_OPTIONS
    .filter((c) => selectedCountries.includes(c.key))
    .reduce((sum, c) => sum + c.clubCount, 0);

  const handleToggleCountry = (key: string) => {
    if (key === "england") return;
    if (startingCountry === key) setStartingCountry("england");
    if (startingClubGroups[key]?.some(club => club.id === startingClubId)) {
      setStartingClubId("");
    }
    setSelectedCountries(previous => previous.includes(key)
      ? previous.filter(country => country !== key)
      : [...previous, key]);
  };

  const SKILL_DESCRIPTIONS: Record<ScoutSkill, string> = {
    technicalEye: "Reading technical attributes",
    physicalAssessment: "Evaluating physical traits",
    psychologicalRead: "Assessing mental and hidden attributes",
    tacticalUnderstanding: "Analysing tactical attributes",
    dataLiteracy: "Interpreting statistics",
    playerJudgment: "Gauging overall current ability",
    potentialAssessment: "Projecting a player's ceiling",
  };

  const base = BASE_SKILLS[effectiveSpecialization];
  const mins = SKILL_MINIMUMS[effectiveSpecialization];
  const skills = Object.keys(base) as ScoutSkill[];
  const totalUsed = skills.reduce((sum, skill) => sum + (skillAllocations[skill] ?? 0), 0);
  const remaining = BONUS_POINTS - totalUsed;
  const skillAllocationValidation = validateSkillAllocations(
    effectiveSpecialization,
    skillAllocations,
  );
  const skillAllocationMessage =
    totalUsed < BONUS_POINTS
      ? `Assign all ${BONUS_POINTS} bonus skill points to continue. ${remaining} point${remaining === 1 ? "" : "s"} remaining.`
      : totalUsed > BONUS_POINTS
        ? `Remove ${totalUsed - BONUS_POINTS} bonus skill point${totalUsed - BONUS_POINTS === 1 ? "" : "s"} so you are using exactly ${BONUS_POINTS}.`
        : skillAllocationValidation.reason
          ? `Fix your skill allocation before continuing. ${skillAllocationValidation.reason}.`
          : `All ${BONUS_POINTS} bonus skill points assigned.`;

  const startRequirements: string[] = [];
  if (firstName.trim() === "") startRequirements.push("Enter a first name.");
  if (lastName.trim() === "") startRequirements.push("Enter a last name.");
  if (!skillAllocationValidation.valid) startRequirements.push(skillAllocationMessage);
  if (!SCOUT_ORIGINS.some((definition) => definition.id === originId)) {
    startRequirements.push("Choose a valid scout origin.");
  }
  if (!SCOUT_FLAWS.some((definition) => definition.id === flawId)) {
    startRequirements.push("Choose a valid scout flaw.");
  }
  if (!SCOUT_DOCTRINES.some((definition) => definition.id === doctrineId)) {
    startRequirements.push("Choose a valid scouting doctrine.");
  }
  if (IS_YOUTH_EARLY_ACCESS && startingClubId !== "") {
    startRequirements.push("Club starts are disabled in Youth Early Access.");
  }
  if (effectiveStartingPosition === "club" && (startingClubId === "" || clubLoadState !== "ready")) {
    startRequirements.push("Choose a starting club or switch back to Freelance Scout.");
  }

  const canStart = startRequirements.length === 0;
  const canQuickStart = IS_YOUTH_EARLY_ACCESS
    && firstName.trim() !== ""
    && lastName.trim() !== ""
    && selectedSkillPreset !== "custom"
    && canStart;
  const startRequirementMessage = canStart
    ? "All requirements met. Ready to begin."
    : `Before you can begin: ${startRequirements.join(" ")}`;

  const launchWithConfig = async (config: NewGameConfig) => {
    if (startInFlightRef.current) return;
    startInFlightRef.current = true;
    setIsStarting(true);
    setStartError(null);
    try {
      if (isNewGamePlusMode && selectedPerkIds.length > 0) {
        await startNewGamePlus(config, selectedPerkIds);
      } else {
        await startNewGame(config);
      }
    } catch (error) {
      console.error("[NewGame] Career creation failed:", error);
      setStartError(
        error instanceof Error
          ? error.message
          : "Career creation failed. Your existing saves are unchanged.",
      );
    } finally {
      startInFlightRef.current = false;
      setIsStarting(false);
    }
  };

  const handleStart = async () => {
    if (!canStart || startInFlightRef.current) return;
    markPendingScoutCard(false);
    await launchWithConfig({
      scoutFirstName: firstName.trim(),
      scoutLastName: lastName.trim(),
      scoutAge: age,
      specialization: effectiveSpecialization,
      difficulty,
      worldSeed: seed,
      worldSeedSource: seedWasEdited ? "explicit" : "generated",
      selectedCountries,
      nationality,
      avatarId,
      skillAllocations,
      originId,
      flawId,
      doctrineIds: [doctrineId],
      openingMode: effectiveOpeningMode,
      guideFirstHour: showGuidedHourChoice ? guideFirstHour : false,
      ...(effectiveSpecialization === "regional" && { startingCountry }),
      ...(effectiveStartingPosition === "club" && startingClubId && { startingClubId }),
    });
  };

  const handleInstantColdOpen = async () => {
    if (startInFlightRef.current) return;
    const preset = YOUTH_INSTINCT_PRESETS[0]!;
    markPendingScoutCard(true);
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("medium"))
      .catch(() => {});
    await launchWithConfig({
      scoutFirstName: "Sam",
      scoutLastName: "Mercer",
      scoutAge: 28,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: seed,
      worldSeedSource: "generated",
      selectedCountries: ["england"],
      nationality: "English",
      avatarId: 1,
      skillAllocations: { ...preset.allocations },
      originId: preset.originId,
      flawId: preset.flawId,
      doctrineIds: [preset.doctrineId],
      openingMode: "auto",
      guideFirstHour: false,
    });
  };

  const handleScoutCardSubmit = async (values: ScoutCardValues) => {
    const preset = YOUTH_INSTINCT_PRESETS.find((p) => p.id === values.presetId) ?? YOUTH_INSTINCT_PRESETS[0]!;
    setFirstName(values.firstName);
    setLastName(values.lastName);
    setAvatarId(values.avatarId);
    setAge(values.age);
    setNationality(values.nationality);
    setSelectedSkillPreset(preset.id);
    setSkillAllocations({ ...preset.allocations });
    setOriginId(preset.originId);
    setFlawId(preset.flawId);
    setDoctrineId(preset.doctrineId);
    markPendingScoutCard(false);

    await launchWithConfig({
      scoutFirstName: values.firstName,
      scoutLastName: values.lastName,
      scoutAge: values.age,
      specialization: effectiveSpecialization,
      difficulty,
      worldSeed: seed,
      worldSeedSource: seedWasEdited ? "explicit" : "generated",
      selectedCountries,
      nationality: values.nationality,
      avatarId: values.avatarId,
      skillAllocations: { ...preset.allocations },
      originId: preset.originId,
      flawId: preset.flawId,
      doctrineIds: [preset.doctrineId],
      openingMode: effectiveOpeningMode,
      guideFirstHour: showGuidedHourChoice ? guideFirstHour : false,
    });
  };

  // ---------------------------------------------------------------------------
  // Wizard navigation helpers
  // ---------------------------------------------------------------------------

  function canAdvance(s: number): boolean {
    switch (s) {
      case 1: return firstName.trim() !== "" && lastName.trim() !== "";
      case 2: return true;
      case 3: return skillAllocationValidation.valid
        && SCOUT_ORIGINS.some((definition) => definition.id === originId)
        && SCOUT_FLAWS.some((definition) => definition.id === flawId)
        && SCOUT_DOCTRINES.some((definition) => definition.id === doctrineId);
      case 4: return effectiveStartingPosition === "freelance" || (startingClubId !== "" && clubLoadState === "ready");
      case 5: return true;
      case 6: return canStart;
      default: return false;
    }
  }

  function goNext() {
    if (!canAdvance(step)) return;
    setDirection("forward");
    const nextStep = steps[currentStepIndex + 1];
    if (nextStep) setStep(nextStep.id);
  }

  function goBack() {
    setDirection("back");
    const previousStep = steps[currentStepIndex - 1];
    if (previousStep) setStep(previousStep.id);
  }

  function goToStep(target: number) {
    if (!steps.some((candidate) => candidate.id === target)) return;
    setDirection(target > step ? "forward" : "back");
    setStep(target);
  }

  function formatSkillName(skill: string): string {
    return skill.replace(/([A-Z])/g, " $1").trim().replace(/^\w/, (c) => c.toUpperCase());
  }

  // ---------------------------------------------------------------------------
  // Review helpers
  // ---------------------------------------------------------------------------

  const specInfo = SPECIALIZATIONS.find((s) => s.id === effectiveSpecialization)!;
  const selectedOrigin = SCOUT_ORIGINS.find((definition) => definition.id === originId)!;
  const selectedFlaw = SCOUT_FLAWS.find((definition) => definition.id === flawId)!;
  const selectedDoctrine = SCOUT_DOCTRINES.find((definition) => definition.id === doctrineId)!;
  const selectedYouthPreset = YOUTH_SKILL_PRESETS.find(
    (preset) => preset.id === selectedSkillPreset,
  );
  const startingClubName = Object.values(startingClubGroups).flat()
    .find(club => club.id === startingClubId)?.name;
  const roleSummary =
    effectiveStartingPosition === "freelance"
      ? "Freelance Youth Scout"
      : "Club Scout";

  const worldCountryNames = selectedCountries
    .map((k) => COUNTRY_OPTIONS.find((c) => c.key === k)?.name ?? k)
    .join(", ");

  // ---------------------------------------------------------------------------
  // Render — Play-First Incoming Tip & 1-Screen Sign Your Scout Card
  // ---------------------------------------------------------------------------

  if (IS_YOUTH_EARLY_ACCESS && step === 1 && !showCustomSetup) {
    return (
      <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-[var(--background)] text-[var(--foreground)]">
        <TacticalAmbientBackdrop />
        <main
          aria-labelledby="cold-open-tip-heading"
          className="relative z-10 mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-between px-4 pb-[calc(1.5rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-[calc(0.75rem+var(--safe-top,env(safe-area-inset-top)))] sm:px-6"
        >
          {/* Top navigation bar */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setScreen("mainMenu")}
              aria-label="Back to Menu"
              className="atelier-glass-icon flex h-11 w-11 items-center justify-center transition"
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setShowCustomSetup(true)}
              className="atelier-pill inline-flex min-h-10 items-center gap-1.5 px-3.5 text-xs font-semibold transition hover:border-[var(--primary)]/50 hover:text-white"
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              Custom setup
            </button>
          </div>

          {/* Center dramatic incoming tip */}
          <div className="my-auto py-6">
            <div className="mb-4 flex items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.15em] text-[#f0d39a]">
                <Radio size={12} className="animate-pulse text-[var(--accent)]" aria-hidden="true" />
                Incoming Scout Tip · 10:42 AM
              </span>
            </div>

            <div className="atelier-card-active p-6 text-center">
              <div className="mx-auto mb-4 flex justify-center">
                <CastPortrait
                  entityId={getMentorPortraitId("Tommy Reyes")}
                  name="Tommy Reyes"
                  role="contact"
                  size={84}
                  className="rounded-full ring-2 ring-[var(--primary)]/80 shadow-[0_0_24px_rgba(184,220,159,0.3)]"
                />
              </div>
              <p className="dossier-eyebrow">Tommy Reyes · Local Touchline</p>
              <h1 id="cold-open-tip-heading" className="mt-2 text-3xl font-extrabold tracking-tight text-white">
                &ldquo;Get down here.&rdquo;
              </h1>
              <p className="mx-auto mt-3 max-w-xs text-base leading-relaxed text-[#d7e2d9]">
                Nobody from an academy is watching this fixture yet. Come see the talent before the big clubs do.
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <span className="atelier-pill inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-[var(--primary)]">
                  <Sparkles size={12} aria-hidden="true" />
                  Live Pitch · First Look
                </span>
                <span className="atelier-pill px-3 py-1 text-xs font-semibold">
                  Sign badge after the call
                </span>
              </div>
            </div>

            {startError && (
              <p role="alert" className="mt-3 rounded-2xl border border-rose-400/40 bg-rose-950/85 p-3 text-center text-xs text-rose-100">
                {startError}
              </p>
            )}
          </div>

          {/* Single thumb-zone CTA */}
          <div className="pt-2">
            <button
              type="button"
              onClick={() => void handleInstantColdOpen()}
              disabled={isStarting}
              className="atelier-cta flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl px-6 text-sm font-extrabold uppercase tracking-[0.06em] text-[var(--primary-foreground)] transition disabled:opacity-55"
            >
              <span>{isStarting ? "Heading to the Touchline…" : "Head to the Touchline"}</span>
              {!isStarting && <ChevronRight size={19} aria-hidden="true" />}
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (IS_YOUTH_EARLY_ACCESS && step === 1 && showCustomSetup) {
    return (
      <ScoutCardSurface
        eyebrow={isExperiencedYouthPlayer ? "New Career Setup" : "Scout Registration"}
        title="Sign Your Scout Card"
        subtitle={effectiveOpeningMode === "desk" ? "Begin directly at the Scouting Desk." : "Pick your name and touchline instinct."}
        ctaLabel={
          effectiveOpeningMode === "dynamic"
            ? "Follow the New Lead"
            : effectiveOpeningMode === "desk"
              ? "Open Scouting Desk"
              : "Start My Career"
        }
        isSubmitting={isStarting}
        initialValues={{
          firstName,
          lastName,
          avatarId,
          age,
          nationality,
          presetId: selectedSkillPreset === "custom" ? "potential" : selectedSkillPreset,
        }}
        onBack={() => {
          if (!isExperiencedYouthPlayer) {
            setShowCustomSetup(false);
          } else {
            setScreen("mainMenu");
          }
        }}
        onSubmit={(values) => void handleScoutCardSubmit(values)}
        extraSlot={
          <details className="atelier-card group overflow-hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs font-bold uppercase tracking-[0.14em] text-[#b8c6bb]">
              <span className="flex items-center gap-2">
                <SlidersHorizontal size={14} className="text-[var(--accent)]" aria-hidden="true" />
                Advanced &amp; Veteran Options
              </span>
              <span className="text-[var(--primary)] group-open:hidden">Expand</span>
              <span className="hidden text-[var(--muted-foreground)] group-open:inline">Hide</span>
            </summary>
            <div className="space-y-4 border-t border-[var(--border)] px-4 py-4">
              {isExperiencedYouthPlayer && effectiveOpeningMode !== "auto" && (
                <OpeningModeSelector
                  value={effectiveOpeningMode}
                  onChange={(next) => {
                    setOpeningMode(next);
                    if (next === "tutorial") setGuideFirstHour(true);
                  }}
                />
              )}

              {!isExperiencedYouthPlayer && (
                <label className="flex min-h-10 cursor-pointer items-center gap-3 text-xs font-semibold text-[#d5dfd7]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--primary)]"
                    checked={effectiveOpeningMode === "desk"}
                    onChange={(event) => setOpeningMode(event.target.checked ? "desk" : "auto")}
                  />
                  Skip opening match and start at the Desk
                </label>
              )}

              {showGuidedHourChoice && (
                <GuidedHourChoice value={guideFirstHour} onChange={setGuideFirstHour} />
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="custom-difficulty" className="mb-1 block text-[11px] font-semibold text-[var(--muted-foreground)]">
                    Difficulty
                  </label>
                  <select
                    id="custom-difficulty"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                    className="min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712]/80 px-2.5 text-xs font-semibold text-white"
                  >
                    <option value="casual" className="bg-[#111914]">Casual</option>
                    <option value="normal" className="bg-[#111914]">Normal</option>
                    <option value="hard" className="bg-[#111914]">Hard</option>
                    <option value="ironman" className="bg-[#111914]">Ironman</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="custom-seed" className="mb-1 block text-[11px] font-semibold text-[var(--muted-foreground)]">
                    World Seed
                  </label>
                  <input
                    id="custom-seed"
                    type="text"
                    value={seed}
                    onChange={(e) => {
                      setSeed(e.target.value);
                      setSeedWasEdited(true);
                    }}
                    className="min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712]/80 px-2.5 font-mono text-xs text-white"
                  />
                </div>
              </div>

              {isNewGamePlusAvailable && (
                <div className="rounded-xl border border-[var(--accent)]/35 bg-[var(--accent)]/10 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#f0d39a]">New Game+ Perks</span>
                    <button
                      type="button"
                      onClick={() => setIsNewGamePlusMode(!isNewGamePlusMode)}
                      className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                        isNewGamePlusMode
                          ? "bg-[var(--accent)] text-[#1a150b]"
                          : "border border-[var(--accent)]/40 text-[#f0d39a]"
                      }`}
                    >
                      {isNewGamePlusMode ? "Active" : "Enable"}
                    </button>
                  </div>
                  {isNewGamePlusMode && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {availablePerks.filter((p) => p.isUnlocked).map((perk) => {
                        const isSelected = selectedPerkIds.includes(perk.id);
                        return (
                          <button
                            key={perk.id}
                            type="button"
                            onClick={() => togglePerk(perk.id)}
                            className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                              isSelected
                                ? "border-[var(--accent)] bg-[var(--accent)]/15 text-white"
                                : "border-[var(--border)] bg-black/20 text-[#b8c6bb]"
                            }`}
                          >
                            <span className="block font-bold">{perk.name}</span>
                            <span className="mt-0.5 block text-[11px] text-[var(--muted-foreground)]">{perk.description}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={goNext}
                className="w-full rounded-xl border border-[var(--border)] py-2.5 text-center text-xs font-bold text-[var(--primary)] transition hover:border-[var(--primary)]/50 hover:bg-[var(--primary)]/10"
              >
                Fine-tune skills, doctrine &amp; countries &rarr;
              </button>

              {startError && (
                <p role="alert" className="rounded-xl border border-rose-400/40 bg-rose-950/85 p-2.5 text-xs text-rose-100">
                  {startError}
                </p>
              )}
            </div>
          </details>
        }
      />
    );
  }

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[var(--background)]">
      <TacticalAmbientBackdrop />
      <ScreenBackground src="/images/backgrounds/menu-bg-2.png" opacity={0.92} />
      <main
        aria-labelledby="new-game-heading"
        className="relative z-10 flex min-h-0 flex-1 flex-col"
      >
      {/* Top bar — safe-area padded so it never touches OS clock/battery */}
      <div className="px-4 pt-[calc(0.75rem+var(--safe-top,env(safe-area-inset-top)))] sm:px-8 sm:pt-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <button
            onClick={() => setScreen("mainMenu")}
            className="atelier-pill flex min-h-10 items-center gap-1.5 px-3 text-xs font-semibold transition hover:border-[var(--primary)]/50 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
          >
            &larr; Menu
          </button>
          <h1 id="new-game-heading" className="font-editorial text-xl tracking-tight text-[var(--foreground)] sm:text-2xl">
            Create Your Scout
          </h1>
        </div>
      </div>

      {/* Progress bar — Youth EA default path is name + instinct + Take the call. */}
      {!(IS_YOUTH_EARLY_ACCESS && step === 1) && (
      <div className="px-8 pt-6 pb-2">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center justify-between">
            {steps.map((s, i) => {
              const isCompleted = i < currentStepIndex;
              const isCurrent = i === currentStepIndex;
              const isFuture = i > currentStepIndex;

              return (
                <div key={s.id} className="flex items-center flex-1 last:flex-none">
                  {/* Dot */}
                  <button
                    onClick={() => isCompleted && goToStep(s.id)}
                    disabled={!isCompleted}
                    aria-current={isCurrent ? "step" : undefined}
                    aria-label={`${s.label}${
                      isCompleted ? " — completed" : isCurrent ? " — current step" : " — upcoming"
                    }`}
                    className={`
                      relative flex items-center justify-center rounded-full transition-all shrink-0
                      h-11 w-11
                      ${isCurrent ? "bg-[color:var(--primary)] text-[color:var(--primary-foreground)]" : ""}
                      ${isCompleted ? "border-2 border-[color:var(--success)] text-[color:var(--success)] cursor-pointer hover:bg-[color:var(--success)]/10" : ""}
                      ${isFuture ? "border-2 border-zinc-600 text-zinc-400 cursor-default" : ""}
                    `}
                  >
                    {isCompleted ? (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <span className={`text-xs font-bold ${isCurrent ? "text-white" : ""}`}>{i + 1}</span>
                    )}
                  </button>

                  {/* Connecting line */}
                  {i < steps.length - 1 && (
                    <div className={`flex-1 h-0.5 mx-2 ${i < currentStepIndex ? "bg-[color:var(--success)]" : "bg-zinc-800"}`} />
                  )}
                </div>
              );
            })}
          </div>
          {/* Step labels */}
          <div className="hidden sm:flex items-center justify-between mt-2">
            {steps.map((s, i) => (
              <div key={s.id} className={`text-xs text-center flex-1 last:flex-none ${i === currentStepIndex ? "text-[color:var(--primary)] font-medium" : "text-zinc-400"}`}>
                {i < steps.length - 1 ? (
                  <span className="inline-block" style={{ width: "calc(100% - 1rem)" }}>{s.label}</span>
                ) : (
                  <span className="inline-block w-8 text-center">{s.label}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      )}

      {/* Step content */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className={IS_YOUTH_EARLY_ACCESS && step === 1 ? "mx-auto max-w-6xl" : "mx-auto max-w-4xl"}>
          <div
            key={step}
            className={direction === "forward" ? "animate-[slideInRight_300ms_ease-out]" : "animate-[slideInLeft_300ms_ease-out]"}
          >
            {step === 1 && (
              <>
                {/* New Game+ banner (only shown when legacy profile exists) */}
                {isNewGamePlusAvailable && (
                  <Card className={`mb-6 transition-all ${isNewGamePlusMode ? "border-amber-500/60 bg-amber-950/30" : "border-zinc-700/40 bg-zinc-900/30"}`}>
                    <CardContent className="pt-6">
                      <div className="flex gap-4 items-start">
                        <div
                          className={`mt-0.5 flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${
                            isNewGamePlusMode ? "bg-amber-500/20" : "bg-zinc-700/20"
                          }`}
                          aria-hidden="true"
                        >
                          <svg className={`w-5 h-5 ${isNewGamePlusMode ? "text-amber-400" : "text-zinc-500"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.04.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.563.563 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z" />
                          </svg>
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-1">
                            <h2 className={`font-semibold ${isNewGamePlusMode ? "text-amber-300" : "text-zinc-400"}`}>
                              New Game+ Available
                            </h2>
                            <button
                              onClick={() => setIsNewGamePlusMode(!isNewGamePlusMode)}
                              className={`px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                                isNewGamePlusMode
                                  ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                                  : "bg-zinc-700/30 text-zinc-400 hover:bg-zinc-700/50"
                              }`}
                            >
                              {isNewGamePlusMode ? "NG+ Active" : "Enable NG+"}
                            </button>
                          </div>
                          <p className="text-sm text-zinc-400 leading-relaxed">
                            {legacyProfile && legacyProfile.completedCareers.length > 0
                              ? `${legacyProfile.completedCareers.length} career${legacyProfile.completedCareers.length > 1 ? "s" : ""} completed. ${legacyProfile.legacyPerks.length} perk${legacyProfile.legacyPerks.length !== 1 ? "s" : ""} unlocked.`
                              : "Complete a career to unlock legacy perks."}
                          </p>
                          {signatureSummary && (
                            <p className="mt-2 text-xs leading-relaxed text-amber-200/80">
                              Most recent identity: <span className="font-semibold">{signatureSummary.signatureTitle}</span>.
                              {" "}This is narrative only. Perks remain the only gameplay carryover into New Game+.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Perk selection (only when NG+ mode is active) */}
                      {isNewGamePlusMode && (
                        <div className="mt-4 border-t border-amber-800/30 pt-4">
                          <div className="flex items-center justify-between mb-3">
                            <p className="text-xs font-semibold text-amber-300/80">
                              Select up to {MAX_ACTIVE_PERKS} legacy perks
                            </p>
                            <p className="text-xs text-zinc-500">
                              {selectedPerkIds.length}/{MAX_ACTIVE_PERKS} selected
                            </p>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {availablePerks.map((perk) => {
                              const isSelected = selectedPerkIds.includes(perk.id);
                              const isFull = selectedPerkIds.length >= MAX_ACTIVE_PERKS && !isSelected;
                              return (
                                <button
                                  key={perk.id}
                                  onClick={() => perk.isUnlocked && !isFull && togglePerk(perk.id)}
                                  disabled={!perk.isUnlocked || (isFull && !isSelected)}
                                  className={`cursor-pointer rounded-lg border p-3 text-left transition ${
                                    !perk.isUnlocked
                                      ? "cursor-not-allowed border-zinc-800/50 opacity-40"
                                      : isSelected
                                        ? "border-amber-500/60 bg-amber-500/10"
                                        : isFull
                                          ? "cursor-not-allowed border-zinc-700/40 opacity-50"
                                          : "border-zinc-700/40 hover:border-zinc-600"
                                  }`}
                                >
                                  <div className="flex items-start gap-2">
                                    <div className={`mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center ${
                                      isSelected ? "border-amber-500 bg-amber-500" : "border-zinc-600"
                                    }`}>
                                      {isSelected && (
                                        <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                        </svg>
                                      )}
                                    </div>
                                    <div>
                                      <p className={`text-sm font-medium ${perk.isUnlocked ? "text-zinc-200" : "text-zinc-500"}`}>
                                        {perk.name}
                                      </p>
                                      <p className="text-xs text-zinc-500 mt-0.5">
                                        {perk.isUnlocked ? perk.description : `Locked: ${perk.unlockedBy.replace(/_/g, " ")}`}
                                      </p>
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {/* Career history summary */}
                          {legacyProfile && legacyProfile.completedCareers.length > 0 && (
                            <div className="mt-3 rounded-lg border border-zinc-700/40 bg-zinc-900/50 p-3">
                              <p className="text-xs font-semibold text-zinc-400 mb-2">Career History</p>
                              <div className="space-y-1.5">
                                {legacyProfile.completedCareers.slice(0, 5).map((career, i) => (
                                  <div
                                    key={`career-${i}`}
                                    className="rounded-md border border-zinc-800/70 bg-black/10 px-3 py-2 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-zinc-300">{career.scoutName}</span>
                                      <span className="text-zinc-500">
                                        Tier {career.finalTier} &middot; {career.seasonsPlayed}s &middot; {career.specialization} &middot; Score {career.legacyScoreTotal}
                                      </span>
                                    </div>
                                    {career.signature && (
                                      <div className="mt-1.5">
                                        <p className="font-medium text-amber-300/90">{career.signature.title}</p>
                                        <p className="mt-0.5 leading-relaxed text-zinc-500">
                                          {career.signature.summary}
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

                {/* The Youth EA quick start below is the orientation. */}
                {!IS_YOUTH_EARLY_ACCESS && <Card className="mb-6 border-emerald-800/40 bg-emerald-950/30">
                  <CardContent className="pt-6">
                    <div className="flex gap-4 items-start">
                      <div
                        className="mt-0.5 flex-shrink-0 w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center"
                        aria-hidden="true"
                      >
                        <svg className="w-5 h-5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z" />
                        </svg>
                      </div>
                      <div>
                        <h2 className="font-semibold text-[color:var(--primary)] mb-1">Your scouting career starts here</h2>
                        <p className="text-sm text-zinc-300 leading-relaxed">
                          You are a football scout building your career from the ground up. Scout matches,
                          observe players, write reports, and build your reputation — until the biggest
                          clubs come calling.
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>}

                <div className={IS_YOUTH_EARLY_ACCESS ? "grid items-start gap-8 lg:grid-cols-[minmax(240px,0.65fr)_minmax(0,1.35fr)] lg:gap-12" : ""}>
                <section className="min-w-0 border-t border-[color:var(--border)] pt-5" aria-labelledby="scout-identity-heading">
                  <div className="mb-5 flex items-center gap-4">
                    <Image
                      src={`/images/avatars/scout-${avatarId}.png`}
                      alt="Your selected scout portrait"
                      width={72}
                      height={72}
                      unoptimized
                      className="h-18 w-18 shrink-0 rounded object-cover"
                    />
                    <div>
                      <p className="dossier-eyebrow">Scout registration</p>
                      <h2 id="scout-identity-heading" className="font-editorial mt-1 text-2xl text-[color:var(--foreground)]">Your Identity</h2>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="scout-first-name" className="mb-1 block text-sm text-zinc-400">First Name</label>
                      <input
                        id="scout-first-name"
                        type="text"
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        className="min-h-11 w-full rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-white focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                        placeholder="Sam"
                        autoComplete="given-name"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label htmlFor="scout-last-name" className="mb-1 block text-sm text-zinc-400">Last Name</label>
                      <input
                        id="scout-last-name"
                        type="text"
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        className="min-h-11 w-full rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-white focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                        placeholder="Mercer"
                        autoComplete="family-name"
                      />
                    </div>
                    <details className="group col-span-2 border-y border-[color:var(--border)]" open={!IS_YOUTH_EARLY_ACCESS}>
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium text-[color:var(--muted-foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
                        <span>{IS_YOUTH_EARLY_ACCESS ? "Customize age, nationality, and portrait" : "Scout details"}</span>
                        <span className="text-xs text-emerald-300 group-open:hidden">Optional</span>
                        <span className="hidden text-xs text-zinc-500 group-open:inline">Hide</span>
                      </summary>
                      <div className="grid gap-4 border-t border-[color:var(--border)] py-4 sm:grid-cols-2 lg:grid-cols-1">
                        <div>
                          <label htmlFor="scout-age" className="mb-1 block text-sm text-zinc-400">Age</label>
                          <input
                            id="scout-age"
                            type="number"
                            value={age}
                            onChange={(e) => {
                              const v = parseInt(e.target.value) || 28;
                              setAge(Math.max(22, Math.min(65, v)));
                            }}
                            min={22}
                            max={65}
                            className="min-h-11 w-full rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-white focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                          />
                        </div>
                        <div>
                          <label htmlFor="scout-nationality" className="mb-1 block text-sm text-zinc-400">Nationality</label>
                          <select
                            id="scout-nationality"
                            value={nationality}
                            onChange={(e) => setNationality(e.target.value)}
                            className="min-h-11 w-full rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-white focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                          >
                            {NATIONALITY_OPTIONS.map((nat) => (
                              <option key={nat} value={nat}>{nat}</option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-1">
                          <span className="mb-2 block text-sm text-zinc-400">Your Portrait</span>
                          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 lg:grid-cols-3">
                            {[1, 2, 3, 4, 5, 6].map((id) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setAvatarId(id)}
                                className={`overflow-hidden rounded-full border-2 transition-all ${
                                  avatarId === id
                                    ? "border-emerald-500 ring-2 ring-emerald-500/40"
                                    : "border-zinc-700 hover:border-zinc-500"
                                }`}
                                aria-label={`Choose portrait ${id}`}
                                aria-pressed={avatarId === id}
                              >
                                <Image
                                  src={`/images/avatars/scout-${id}.png`}
                                  alt=""
                                  width={64}
                                  height={64}
                                  unoptimized
                                  className="h-16 w-16 object-cover"
                                  draggable={false}
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </details>
                  </div>
                </section>

                {IS_YOUTH_EARLY_ACCESS && (
                  <section className="min-w-0 border-t border-[color:var(--border)] pt-5">
                    <div className="mb-6">
                      <div>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--primary)]">
                            {isExperiencedYouthPlayer
                              ? "Start your next scouting career"
                              : "Your first scouting assignment"}
                          </p>
                          <h2 className="font-editorial mt-2 text-3xl leading-tight text-[color:var(--foreground)]">
                            {isExperiencedYouthPlayer
                              ? "Choose how this career begins."
                              : effectiveOpeningMode === "desk" ? "Plan your first week." : "A trusted contact has spotted someone."}
                          </h2>
                          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-zinc-300">
                            {isExperiencedYouthPlayer
                              ? "Follow a fresh lead, plan your first week yourself, or replay the guided school-match assignment."
                              : effectiveOpeningMode === "desk"
                                ? "Open the Youth Desk to choose a client brief or book your first scouting visit."
                                : "A school match is underway. Watch the player your contact noticed, then decide whether to return."}
                          </p>
                        </div>

                      </div>
                    </div>
                    <div className="space-y-6">
                      {isExperiencedYouthPlayer && effectiveOpeningMode !== "auto" && (
                        <OpeningModeSelector
                          value={effectiveOpeningMode}
                          onChange={(next) => {
                            setOpeningMode(next);
                            if (next === "tutorial") setGuideFirstHour(true);
                          }}
                        />
                      )}

                      {!isExperiencedYouthPlayer && (
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                          <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]"
                            checked={effectiveOpeningMode === "desk"}
                            onChange={event => setOpeningMode(event.target.checked ? "desk" : "auto")} />
                          Start at the Youth Desk and plan my own week
                        </label>
                      )}

                      {showGuidedHourChoice && (
                        <GuidedHourChoice value={guideFirstHour} onChange={setGuideFirstHour} />
                      )}

                      <fieldset>
                        <legend className="text-sm font-semibold text-white">Choose your scouting style</legend>
                        <p className="mt-1 text-xs text-zinc-400">
                          Choose the strengths you bring to the touchline. You can customize them before starting.
                        </p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {YOUTH_SKILL_PRESETS.map((preset) => {
                            const isSelected = selectedSkillPreset === preset.id;
                            return (
                              <button
                                key={`quick-${preset.id}`}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => applyYouthPersona(preset)}
                                className={`min-h-24 rounded border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ring)] ${
                                  isSelected
                                    ? "border-[color:var(--primary)] bg-[color:var(--surface-selected)]"
                                    : "border-[color:var(--border)] bg-[color:var(--surface)] hover:bg-[color:var(--surface-interactive)]"
                                }`}
                              >
                                <span className="flex items-center justify-between gap-3">
                                  <span className="font-semibold text-white">{preset.name}</span>
                                  <span
                                    aria-hidden="true"
                                    className={`h-3 w-3 rounded-full border ${isSelected ? "border-[color:var(--primary)] bg-[color:var(--primary)]" : "border-zinc-500"}`}
                                  />
                                </span>
                                <span className="mt-1 block text-sm leading-6 text-[color:var(--muted-foreground)]">{preset.description}</span>
                                <span className="mt-2 block text-xs leading-5 text-[color:var(--primary)]">
                                  Your edge: {preset.scoutingEdge}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </fieldset>

                      <div className="border-t border-[color:var(--border)] pt-4">
                        <p className="sr-only">
                          {selectedYouthPreset ? `${selectedYouthPreset.name} selected` : "Choose a scouting instinct"}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                          {effectiveOpeningMode === "desk"
                            ? "Begin at the Desk and plan your first week yourself."
                            : effectiveOpeningMode === "dynamic"
                              ? "Follow a fresh lead unique to this career, gather evidence, and make a recommendation with lasting consequences."
                              : effectiveOpeningMode === "tutorial"
                                ? guideFirstHour
                                  ? "Replay the school-match assignment with the mentor highlighting each click."
                                  : "Replay the school-match assignment without the mentor lock."
                                : guideFirstHour
                                  ? "Your mentor will guide the first assignment through the end of the week."
                                  : "The first assignment is yours to explore. Navigation stays open."}
                        </p>
                        <p id="quick-start-requirements" className="mt-2 text-xs text-zinc-400" role="status" aria-live="polite">
                          {startError ?? (isStarting
                            ? "Generating clubs, players, contacts, and your opening assignment…"
                            : firstName.trim() === "" || lastName.trim() === ""
                            ? "Enter your name, then choose a scouting instinct."
                            : selectedSkillPreset === "custom"
                              ? "Choose one of the four scouting instincts above."
                              : effectiveOpeningMode === "desk" ? "Ready to open your Youth Desk." : "Ready. Take the call below, or customize your scout first.")}
                        </p>
                      </div>
                    </div>
                  </section>
                )}
                </div>
              </>
            )}

            {step === 2 && (
              <Card>
                <CardHeader>
                  <h2 className="font-semibold leading-none tracking-tight">Choose Your Path</h2>
                  <CardDescription>
                    Choose your scouting focus. This shapes your career path and which clubs want you.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {IS_YOUTH_EARLY_ACCESS && (
                    <div className="rounded-lg border border-emerald-800/40 bg-emerald-950/20 px-4 py-3 text-sm text-emerald-200">
                      Youth Early Access is live. Start as a Youth Scout now. First Team Scout,
                      Regional Expert, and Data Scout are coming in a later build.
                    </div>
                  )}
                  {IS_DEMO && (
                    <div className="rounded-lg border border-amber-800/40 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-300">
                      Demo mode is active. Career length is capped at 2 seasons and only the Rescue Job scenario is available.
                    </div>
                  )}
                  <div className={IS_YOUTH_EARLY_ACCESS ? "grid grid-cols-1 gap-4" : "grid grid-cols-2 gap-4"}>
                    {availableSpecializations.map((spec) => {
                      const isSelected = effectiveSpecialization === spec.id;
                      return (
                        <button
                          key={spec.id}
                          onClick={() => setSpecialization(spec.id)}
                          aria-pressed={isSelected}
                          className={`cursor-pointer rounded-lg border p-4 text-left transition ${
                            isSelected
                              ? "border-emerald-500 bg-emerald-500/10"
                              : "border-[var(--border)] hover:border-zinc-600"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <h3 className="font-semibold text-white">{spec.name}</h3>
                            <span className="text-[10px] uppercase tracking-wider text-zinc-500">{spec.tagline}</span>
                          </div>
                          <p className="mb-3 text-sm text-zinc-400">{spec.desc}</p>

                          {isSelected && (
                            <div className="mt-3 space-y-3 border-t border-zinc-800 pt-3">
                              <div>
                                <p className="text-xs font-semibold text-zinc-300 mb-1">How it plays</p>
                                <p className="text-xs text-zinc-500 leading-relaxed">{spec.playstyle}</p>
                              </div>
                              <div>
                                <p className="text-xs font-semibold text-zinc-300 mb-1.5">Exclusive features</p>
                                <ul className="space-y-1">
                                  {spec.exclusiveFeatures.map((f) => (
                                    <li key={f} className="flex items-start gap-1.5 text-xs text-zinc-400">
                                      <span className="mt-1 w-1 h-1 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                                      {f}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                              {spec.exclusiveActivities.length > 0 && (
                                <div>
                                  <p className="text-xs font-semibold text-zinc-300 mb-1.5">
                                    Exclusive activities
                                    {spec.exclusiveActivities.length > 5 && (
                                      <span className="ml-1.5 font-normal text-zinc-500">— some unlock with progression</span>
                                    )}
                                  </p>
                                  <div className="flex flex-wrap gap-1">
                                    {spec.exclusiveActivities.map((a) => (
                                      <span key={a} className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">{a}</span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {spec.systemBonuses && (
                                <div>
                                  <p className="text-xs font-semibold text-zinc-300 mb-1.5">System bonuses</p>
                                  <ul className="space-y-1">
                                    {spec.systemBonuses.map((b) => (
                                      <li key={b} className="flex items-start gap-1.5 text-xs text-zinc-400">
                                        <span className="mt-1 w-1 h-1 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
                                        {b}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              <div className="rounded bg-emerald-950/40 border border-emerald-900/30 px-2.5 py-1.5">
                                <p className="text-[10px] text-emerald-400">
                                  <span className="font-semibold">Key strength:</span>{" "}
                                  <span className="text-emerald-300">{spec.keyStrength}</span>
                                </p>
                              </div>
                              <div className="rounded-md border border-[var(--border)] bg-[var(--muted)] p-2">
                                <p className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-1">
                                  Income Focus
                                </p>
                                <p className="text-xs text-emerald-400">{SPEC_INCOME_INFO[spec.id].focus}</p>
                                <p className="text-[10px] text-blue-400 mt-0.5">Tier 3: {getSpecTier3Label(spec.id)}</p>
                              </div>
                            </div>
                          )}

                          {!isSelected && (
                            <div className="flex flex-wrap gap-1.5">
                              {spec.exclusiveActivities.length > 0 ? (
                                <>
                                  {spec.exclusiveActivities.slice(0, 3).map((a) => (
                                    <span key={a} className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">{a}</span>
                                  ))}
                                  {spec.exclusiveActivities.length > 3 && (
                                    <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-500">
                                      +{spec.exclusiveActivities.length - 3} more
                                    </span>
                                  )}
                                </>
                              ) : spec.systemBonuses ? (
                                <>
                                  {spec.systemBonuses.slice(0, 2).map((b) => (
                                    <span key={b} className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">{b}</span>
                                  ))}
                                  <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-500">
                                    +{spec.systemBonuses.length - 2} more
                                  </span>
                                </>
                              ) : null}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {IS_YOUTH_EARLY_ACCESS && comingSoonSpecializations.length > 0 && (
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-4">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold text-zinc-200">Coming Later</h3>
                        <span className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">
                          Full game modes
                        </span>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {comingSoonSpecializations.map((spec) => (
                          <div
                            key={spec.id}
                            className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-3"
                          >
                            <p className="font-semibold text-white">{spec.name}</p>
                            <p className="mt-1 text-xs uppercase tracking-wider text-zinc-500">
                              {spec.tagline}
                            </p>
                            <p className="mt-2 text-xs leading-relaxed text-zinc-400">{spec.desc}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {step === 3 && (
              <Card>
                <CardHeader>
                  <h2 className="font-semibold leading-none tracking-tight">Customize Your Skills</h2>
                  <CardDescription>
                    Choose the background, weakness, and philosophy that shape this career, then allocate {BONUS_POINTS} bonus skill points.
                    <span className="ml-2 inline-flex items-center gap-1.5 text-emerald-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" aria-hidden="true" />
                      {specInfo.name}
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <section
                    aria-labelledby="career-dna-heading"
                    className="mb-5 rounded-lg border border-zinc-700/70 bg-zinc-950/40 p-4"
                  >
                    <h3 id="career-dna-heading" className="text-sm font-semibold text-white">
                      Career DNA
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                      These are permanent run conditions. Origins change your starting strengths,
                      flaws impose real liabilities, and doctrines alter the ongoing football world.
                    </p>
                    <div className="mt-4 grid gap-3 lg:grid-cols-3">
                      <fieldset className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                        <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                          Origin
                        </legend>
                        <label htmlFor="scout-origin" className="mb-1 block text-sm font-medium text-white">
                          Where you learned the trade
                        </label>
                        <select
                          id="scout-origin"
                          value={originId}
                          onChange={(event) => setOriginId(event.target.value as ScoutOriginId)}
                          aria-describedby="scout-origin-detail"
                          className="min-h-11 w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        >
                          {SCOUT_ORIGINS.map((definition) => (
                            <option key={definition.id} value={definition.id}>{definition.name}</option>
                          ))}
                        </select>
                        <div id="scout-origin-detail" className="mt-2 space-y-2">
                          <p className="text-xs leading-relaxed text-zinc-300">{selectedOrigin.description}</p>
                          <ul className="list-disc space-y-1 pl-4">
                            {selectedOrigin.playerFacingEffects.map((effect) => (
                              <li key={effect} className="text-xs leading-relaxed text-emerald-300">{effect}</li>
                            ))}
                          </ul>
                        </div>
                      </fieldset>

                      <fieldset className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                        <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
                          Flaw
                        </legend>
                        <label htmlFor="scout-flaw" className="mb-1 block text-sm font-medium text-white">
                          What makes the job harder
                        </label>
                        <select
                          id="scout-flaw"
                          value={flawId}
                          onChange={(event) => setFlawId(event.target.value as ScoutFlawId)}
                          aria-describedby="scout-flaw-detail"
                          className="min-h-11 w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                        >
                          {SCOUT_FLAWS.map((definition) => (
                            <option key={definition.id} value={definition.id}>{definition.name}</option>
                          ))}
                        </select>
                        <div id="scout-flaw-detail" className="mt-2 space-y-2">
                          <p className="text-xs leading-relaxed text-zinc-300">{selectedFlaw.description}</p>
                          <ul className="list-disc space-y-1 pl-4">
                            {selectedFlaw.playerFacingEffects.map((effect) => (
                              <li key={effect} className="text-xs leading-relaxed text-amber-300">{effect}</li>
                            ))}
                          </ul>
                        </div>
                      </fieldset>

                      <fieldset className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
                        <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-sky-300">
                          Doctrine
                        </legend>
                        <label htmlFor="scout-doctrine" className="mb-1 block text-sm font-medium text-white">
                          How you approach uncertainty
                        </label>
                        <select
                          id="scout-doctrine"
                          value={doctrineId}
                          onChange={(event) => setDoctrineId(event.target.value as ScoutDoctrineId)}
                          aria-describedby="scout-doctrine-detail"
                          className="min-h-11 w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                        >
                          {SCOUT_DOCTRINES.map((definition) => (
                            <option key={definition.id} value={definition.id}>{definition.name}</option>
                          ))}
                        </select>
                        <div id="scout-doctrine-detail" className="mt-2 space-y-2">
                          <p className="text-xs leading-relaxed text-zinc-300">{selectedDoctrine.description}</p>
                          <ul className="list-disc space-y-1 pl-4">
                            {selectedDoctrine.playerFacingEffects.map((effect) => (
                              <li key={effect} className="text-xs leading-relaxed text-sky-300">{effect}</li>
                            ))}
                          </ul>
                        </div>
                      </fieldset>
                    </div>
                  </section>
                  <div className="space-y-3">
                    {IS_YOUTH_EARLY_ACCESS && (
                      <fieldset className="space-y-2 rounded-lg border border-zinc-700/70 bg-zinc-950/40 p-3">
                        <legend className="px-1 text-sm font-semibold text-white">Starting scouting style</legend>
                        <p className="text-xs leading-relaxed text-zinc-300">
                          Presets only allocate the same eight visible points. Choose one, then customize freely.
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {YOUTH_SKILL_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              aria-pressed={selectedSkillPreset === preset.id}
                              onClick={() => applyYouthPersona(preset)}
                              className={`min-h-11 rounded-lg border p-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                                selectedSkillPreset === preset.id
                                  ? "border-emerald-500 bg-emerald-500/10"
                                  : "border-zinc-700 bg-zinc-900/60 hover:border-zinc-500"
                              }`}
                            >
                              <span className="block text-sm font-semibold text-white">{preset.name}</span>
                              <span className="mt-1 block text-xs leading-relaxed text-zinc-300">{preset.description}</span>
                            </button>
                          ))}
                          <button
                            type="button"
                            aria-pressed={selectedSkillPreset === "custom"}
                            onClick={() => setSelectedSkillPreset("custom")}
                            className={`min-h-11 rounded-lg border p-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                              selectedSkillPreset === "custom"
                                ? "border-emerald-500 bg-emerald-500/10"
                                : "border-zinc-700 bg-zinc-900/60 hover:border-zinc-500"
                            }`}
                          >
                            <span className="block text-sm font-semibold text-white">Custom</span>
                            <span className="mt-1 block text-xs text-zinc-300">Build your own emphasis point by point.</span>
                          </button>
                        </div>
                      </fieldset>
                    )}
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-zinc-300">Remaining Points</span>
                      <span className={`text-sm font-bold ${remaining === 0 ? "text-emerald-400" : "text-amber-400"}`}>
                        {remaining} / {BONUS_POINTS}
                      </span>
                    </div>
                    <p
                      className={`text-xs ${skillAllocationValidation.valid ? "text-emerald-400" : "text-amber-400"}`}
                      role="status"
                      aria-live="polite"
                    >
                      {skillAllocationMessage}
                    </p>

                    {skills.map((skill) => {
                      const baseVal = base[skill];
                      const bonus = skillAllocations[skill] ?? 0;
                      const current = baseVal + bonus;
                      const canDecrease = bonus > 0 && current - 1 >= mins[skill];
                      const canIncrease = remaining > 0 && current < ALLOCATION_MAX;

                      return (
                        <div key={skill} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <div className="flex-1 min-w-0">
                              <span className="text-sm text-zinc-300">{formatSkillName(skill)}</span>
                              <span className="ml-2 text-[10px] text-zinc-300">{SKILL_DESCRIPTIONS[skill]}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                onClick={() => {
                                  setSelectedSkillPreset("custom");
                                  setSkillAllocations((prev) => ({
                                    ...prev,
                                    [skill]: Math.max(0, bonus - 1),
                                  }));
                                }}
                                disabled={!canDecrease}
                                className={`h-11 w-11 rounded text-sm font-bold border transition ${
                                  canDecrease
                                    ? "border-zinc-600 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                                    : "border-zinc-700 text-zinc-400 cursor-not-allowed"
                                }`}
                                aria-label={`Decrease ${skill}`}
                              >
                                −
                              </button>
                              <span className="w-8 text-center text-sm font-mono font-bold text-white">{current}</span>
                              <button
                                onClick={() => {
                                  setSelectedSkillPreset("custom");
                                  setSkillAllocations((prev) => ({
                                    ...prev,
                                    [skill]: bonus + 1,
                                  }));
                                }}
                                disabled={!canIncrease}
                                className={`h-11 w-11 rounded text-sm font-bold border transition ${
                                  canIncrease
                                    ? "border-zinc-600 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                                    : "border-zinc-700 text-zinc-400 cursor-not-allowed"
                                }`}
                                aria-label={`Increase ${skill}`}
                              >
                                +
                              </button>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-[#27272a] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-500 transition-all"
                                style={{ width: `${(current / 20) * 100}%` }}
                              />
                            </div>
                            <span className="w-16 shrink-0 text-[10px] text-zinc-300">
                              (base {baseVal}{bonus > 0 ? ` +${bonus}` : ""})
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {step === 4 && (
              <Card>
                <CardHeader>
                  <h2 className="font-semibold leading-none tracking-tight">Starting Position</h2>
                  <CardDescription>How do you want to begin your career?</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {IS_YOUTH_EARLY_ACCESS && (
                    <div className="rounded-lg border border-emerald-800/40 bg-emerald-950/20 px-4 py-3 text-sm text-emerald-200">
                      Youth Early Access starts as a Freelance Youth Scout only. Club-employed starts are coming later once that career branch is verified.
                    </div>
                  )}
                  <div className={IS_YOUTH_EARLY_ACCESS ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
                    {/* Freelance option */}
                    <button
                      onClick={() => {
                        setStartingPosition("freelance");
                        setStartingClubId("");
                      }}
                      aria-pressed={effectiveStartingPosition === "freelance"}
                      className={`cursor-pointer rounded-lg border p-4 text-left transition ${
                        effectiveStartingPosition === "freelance"
                          ? "border-emerald-500 bg-emerald-500/10"
                          : "border-[var(--border)] hover:border-zinc-600"
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <span
                          className={`inline-flex w-4 h-4 rounded-full border-2 items-center justify-center flex-shrink-0 ${
                            effectiveStartingPosition === "freelance"
                              ? "border-emerald-500 bg-emerald-500"
                              : "border-zinc-500"
                          }`}
                          aria-hidden="true"
                        >
                          {effectiveStartingPosition === "freelance" && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                          )}
                        </span>
                        <h3 className="font-semibold text-white">Freelance Scout</h3>
                      </div>
                      <p className="text-sm text-zinc-400">
                        Start independent. Sell trusted intelligence and successful placements. Build your reputation from accountable outcomes and
                        wait for club offers to arrive.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">No salary</span>
                        <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">Report fees</span>
                        <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">Full freedom</span>
                      </div>
                    </button>
                    {IS_YOUTH_EARLY_ACCESS && (
                      <div className="rounded-lg border border-dashed border-zinc-700 bg-zinc-950/40 p-4 text-left opacity-80">
                        <div className="mb-2 flex items-center justify-between gap-3">
                          <h3 className="font-semibold text-white">Club Scout</h3>
                          <span className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">
                            Coming later
                          </span>
                        </div>
                        <p className="text-sm text-zinc-400">
                          Club-employed starts are disabled in Youth Early Access while the first-report
                          to marketplace flow stays on one verified career path.
                        </p>
                        {IS_YOUTH_EARLY_ACCESS && (
                          <p className="mt-2 text-xs leading-relaxed text-emerald-200">
                            This build begins on one verified path: Freelance Youth Scout.
                            Identity, Skills, World, and Review are the only setup steps.
                          </p>
                        )}
                      </div>
                    )}
                    {!IS_YOUTH_EARLY_ACCESS && (
                    <button
                      onClick={() => setStartingPosition("club")}
                      aria-pressed={startingPosition === "club"}
                      className={`cursor-pointer rounded-lg border p-4 text-left transition ${
                        startingPosition === "club"
                          ? "border-emerald-500 bg-emerald-500/10"
                          : "border-[var(--border)] hover:border-zinc-600"
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <span
                          className={`inline-flex w-4 h-4 rounded-full border-2 items-center justify-center flex-shrink-0 ${
                            startingPosition === "club"
                              ? "border-emerald-500 bg-emerald-500"
                              : "border-zinc-500"
                          }`}
                          aria-hidden="true"
                        >
                          {startingPosition === "club" && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                          )}
                        </span>
                        <h3 className="font-semibold text-white">Club Scout</h3>
                      </div>
                      <p className="text-sm text-zinc-400">
                        Start employed by a club. Receive a steady salary of GBP 800/week but you must
                        follow the club&apos;s scouting priorities and earn manager trust.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">GBP 800/week salary</span>
                        <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">Club directives</span>
                        <span className="rounded-full bg-[var(--secondary)] px-2 py-0.5 text-xs text-zinc-300">Starter trust</span>
                      </div>
                    </button>
                    )}
                  </div>

                  {/* Club selector */}
                  {!IS_YOUTH_EARLY_ACCESS && effectiveStartingPosition === "club" && (
                    <div>
                      <label htmlFor="starting-club" className="mb-1.5 block text-sm text-zinc-400">
                        Choose your club
                        <span className="ml-1 text-zinc-500 text-xs">(from your selected countries)</span>
                      </label>
                      <select
                        disabled={clubLoadState !== "ready"}
                        id="starting-club"
                        value={startingClubId}
                        onChange={(e) => setStartingClubId(e.target.value)}
                        className="w-full rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-white focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                      >
                        <option value="">{clubLoadState === "loading" ? "Loading clubs..." : "Select a club"}</option>
                        {selectedCountries.map((countryKey) => {
                          const clubs = startingClubGroups[countryKey];
                          const countryLabel = COUNTRY_OPTIONS.find((c) => c.key === countryKey)?.name ?? countryKey;
                          if (!clubs || clubs.length === 0) return null;
                          return (
                            <optgroup key={countryKey} label={countryLabel}>
                              {clubs.map((club) => (
                                <option key={club.id} value={club.id}>{club.name}</option>
                              ))}
                            </optgroup>
                          );
                        })}
                      </select>
                      {clubLoadState === "error" && (
                        <p role="alert" className="mt-1 text-sm">
                          Starting clubs could not be loaded.{" "}
                          <button type="button" className="underline" onClick={() => setClubLoadAttempt((attempt) => attempt + 1)}>Try again</button>
                        </p>
                      )}
                      {clubLoadState === "ready" && startingClubId === "" && (
                        <p className="mt-1 text-xs text-amber-400" role="alert">
                          You must select a club to begin as a Club Scout.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Starting Region — only for Regional specialization */}
                  {effectiveSpecialization === "regional" && (
                    <div className="border-t border-zinc-800 pt-4">
                      <p className="text-sm font-medium text-zinc-300 mb-2">Starting Region</p>
                      <p className="text-xs text-zinc-500 mb-3">Choose which country your Regional Expert begins their career in.</p>
                      <div
                        className="flex flex-wrap gap-2"
                        role="radiogroup"
                        aria-label="Starting region"
                      >
                        {COUNTRY_OPTIONS.filter((c) => selectedCountries.includes(c.key)).map((country) => (
                          <button
                            key={country.key}
                            onClick={() => setStartingCountry(country.key)}
                            aria-pressed={startingCountry === country.key}
                            className={`cursor-pointer rounded-md border px-4 py-2 text-sm transition ${
                              startingCountry === country.key
                                ? "border-emerald-500 bg-emerald-500/10 text-white"
                                : "border-[var(--border)] text-zinc-400 hover:text-white"
                            }`}
                          >
                            {country.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {step === 5 && (
              <Card>
                <CardHeader>
                  <h2 className="font-semibold leading-none tracking-tight">Build Your World</h2>
                  <CardDescription>
                    Choose which countries run full weekly simulation. Global talent pools stay active in every save.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {COUNTRY_OPTIONS.map((country) => {
                      const isSelected = selectedCountries.includes(country.key);
                      const isLocked = country.key === "england";
                      return (
                        <button
                          key={country.key}
                          onClick={() => handleToggleCountry(country.key)}
                          disabled={isLocked}
                          aria-pressed={isSelected}
                          className={`cursor-pointer rounded-lg border p-3 text-left transition ${
                            isSelected
                              ? "border-emerald-500 bg-emerald-500/10"
                              : "border-[var(--border)] hover:border-zinc-600"
                          } ${isLocked ? "cursor-default" : ""}`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <h3 className="font-semibold text-white text-sm">{country.name}</h3>
                            {isLocked && <span className="text-xs text-zinc-300">Home</span>}
                          </div>
                          <p className="text-xs text-zinc-400">
                            {country.leagueCount} league{country.leagueCount !== 1 ? "s" : ""}
                          </p>
                          <p className="text-xs text-zinc-400">{country.clubCount} clubs</p>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-sm text-zinc-400">
                    Total clubs selected:{" "}
                    <span className="font-semibold text-white">{totalClubs}</span>
                  </p>

                  {/* Secondary regions */}
                  <div className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 p-4">
                    <h4 className="text-sm font-semibold text-zinc-300 mb-2">
                      Global Talent Pools
                      <span className="ml-2 text-xs font-normal text-zinc-400">
                        (always active — {SECONDARY_OPTIONS.reduce((sum, c) => sum + c.clubCount, 0)} clubs)
                      </span>
                    </h4>
                    <p className="mb-3 text-xs text-zinc-400">
                      Players from these regions are discoverable, signable, and developable — but leagues do not simulate fixtures.
                    </p>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                      {SECONDARY_REGIONS.map((region) => (
                        <div key={region.name}>
                          <p className="text-xs font-medium text-zinc-400">{region.name}</p>
                          <p className="text-xs text-zinc-400">
                            {region.countries.map((c) => `${c.name} (${c.clubCount})`).join(", ")}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Difficulty */}
                  <div className="mt-6 mb-6">
                    <p className="mb-2 text-sm font-semibold text-zinc-300">Difficulty</p>
                    <div className="grid grid-cols-2 gap-4">
                      {(["casual", "normal", "hard", "ironman"] as const).map((d) => {
                        const info = DIFFICULTY_DESCRIPTIONS[d];
                        return (
                          <button
                            key={d}
                            onClick={() => setDifficulty(d)}
                            className={`cursor-pointer rounded-lg border p-4 text-left transition ${
                              difficulty === d
                                ? "border-emerald-500 bg-emerald-500/10"
                                : "border-[var(--border)] hover:border-zinc-600"
                            }`}
                          >
                            <h3 className="mb-1 font-semibold text-white">{info.name}</h3>
                            <p className="text-sm text-zinc-400">{info.description}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* World seed */}
                  <div>
                    <label htmlFor="world-seed" className="mb-1 block text-sm text-zinc-400">World Seed</label>
                    <input
                      id="world-seed"
                      type="text"
                      value={seed}
                      onChange={(e) => {
                        setSeedWasEdited(true);
                        setSeed(e.target.value);
                      }}
                      className="w-full rounded-md border border-[var(--border)] bg-[var(--muted)] px-3 py-2 text-white focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                    />
                    <p className="mt-1 text-xs text-zinc-400">Same seed = same world. Share with friends.</p>
                  </div>
                </CardContent>
              </Card>
            )}

            {step === 6 && (
              <>
                <h2 className="text-2xl font-bold mb-6">Review &amp; Begin</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Scout identity */}
                  <Card>
                    <CardContent className="pt-5">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold text-zinc-300">Scout</h3>
                        <button onClick={() => goToStep(1)} className="min-h-11 min-w-11 text-xs text-emerald-300 hover:text-emerald-200 cursor-pointer">Edit</button>
                      </div>
                      <div className="flex items-center gap-3">
                        <Image
                          src={`/images/avatars/scout-${avatarId}.png`}
                          alt="Scout portrait"
                          width={48}
                          height={48}
                          unoptimized
                          className="h-12 w-12 rounded-full object-cover"
                        />
                        <div>
                          <p className="text-white font-medium">{firstName} {lastName}</p>
                          <p className="text-sm text-zinc-400">Age {age}, {nationality}</p>
                          {IS_YOUTH_EARLY_ACCESS && (
                            <p className="text-sm text-emerald-300">{roleSummary}</p>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Specialization */}
                  {!IS_YOUTH_EARLY_ACCESS && (
                    <Card>
                      <CardContent className="pt-5">
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="text-sm font-semibold text-zinc-300">Specialization</h3>
                          <button onClick={() => goToStep(2)} className="min-h-11 min-w-11 text-xs text-emerald-300 hover:text-emerald-200 cursor-pointer">Edit</button>
                        </div>
                        <p className="text-white font-medium">{specInfo.name}</p>
                        <p className="text-sm text-zinc-400">{specInfo.tagline}</p>
                      </CardContent>
                    </Card>
                  )}

                  {/* Skills */}
                  <Card>
                    <CardContent className="pt-5">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold text-zinc-300">Skills</h3>
                        <button onClick={() => goToStep(3)} className="min-h-11 min-w-11 text-xs text-emerald-300 hover:text-emerald-200 cursor-pointer">Edit</button>
                      </div>
                      <div className="space-y-1.5">
                        {skills.map((skill) => {
                          const current = base[skill] + (skillAllocations[skill] ?? 0);
                          return (
                            <div key={skill} className="flex items-center gap-2">
                              <span className="w-40 shrink-0 text-xs text-zinc-400">{formatSkillName(skill)}</span>
                              <div className="flex-1 h-1 rounded-full bg-zinc-800 overflow-hidden">
                                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(current / 20) * 100}%` }} />
                              </div>
                              <span className="text-xs font-mono text-zinc-300 w-6 text-right">{current}</span>
                            </div>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>

                  {/* Run-defining scout identity */}
                  <Card>
                    <CardContent className="pt-5">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-zinc-300">Career DNA</h3>
                        <button onClick={() => goToStep(3)} className="min-h-11 min-w-11 cursor-pointer text-xs text-emerald-300 hover:text-emerald-200">Edit</button>
                      </div>
                      <dl className="space-y-2 text-sm">
                        <div>
                          <dt className="text-xs uppercase tracking-wider text-zinc-300">Origin</dt>
                          <dd className="font-medium text-white">{selectedOrigin.name}</dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-wider text-zinc-300">Flaw</dt>
                          <dd className="font-medium text-amber-300">{selectedFlaw.name}</dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-wider text-zinc-300">Doctrine</dt>
                          <dd className="font-medium text-sky-300">{selectedDoctrine.name}</dd>
                        </div>
                      </dl>
                    </CardContent>
                  </Card>

                  {/* Position */}
                  {!IS_YOUTH_EARLY_ACCESS && (
                    <Card>
                      <CardContent className="pt-5">
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="text-sm font-semibold text-zinc-300">Position</h3>
                          <button onClick={() => goToStep(4)} className="min-h-11 min-w-11 text-xs text-emerald-300 hover:text-emerald-200 cursor-pointer">Edit</button>
                        </div>
                        <p className="text-white font-medium">
                          {effectiveStartingPosition === "freelance" ? "Freelance Scout" : "Club Scout"}
                        </p>
                        {startingClubName && (
                          <p className="text-sm text-zinc-400">{startingClubName}</p>
                        )}
                        {effectiveSpecialization === "regional" && (
                          <p className="text-sm text-zinc-400">
                            Region: {COUNTRY_OPTIONS.find((c) => c.key === startingCountry)?.name ?? startingCountry}
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {/* World */}
                  <Card>
                    <CardContent className="pt-5">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold text-zinc-300">World</h3>
                        <button onClick={() => goToStep(5)} className="min-h-11 min-w-11 text-xs text-emerald-300 hover:text-emerald-200 cursor-pointer">Edit</button>
                      </div>
                      <p className="text-white font-medium">{worldCountryNames}</p>
                      <p className="text-sm text-zinc-400">{totalClubs} clubs</p>
                    </CardContent>
                  </Card>

                  {/* Settings */}
                  <Card>
                    <CardContent className="pt-5">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold text-zinc-300">Difficulty</h3>
                        <button onClick={() => goToStep(5)} className="min-h-11 min-w-11 text-xs text-emerald-300 hover:text-emerald-200 cursor-pointer">Edit</button>
                      </div>
                      <p className="text-white font-medium">{difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} difficulty</p>
                      <p className="text-sm text-zinc-400">Seed: {seed}</p>
                    </CardContent>
                  </Card>

                  {/* Returning-player opening */}
                  {IS_YOUTH_EARLY_ACCESS && isExperiencedYouthPlayer && effectiveOpeningMode !== "auto" && (
                    <Card>
                      <CardContent className="pt-5">
                        <div className="mb-3 flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-zinc-300">Career Opening</h3>
                          <button
                            type="button"
                            onClick={() => goToStep(1)}
                            className="min-h-11 min-w-11 cursor-pointer text-xs text-emerald-300 hover:text-emerald-200"
                          >
                            Edit
                          </button>
                        </div>
                        <p className="font-medium text-white">
                          {effectiveOpeningMode === "dynamic"
                            ? "Follow a fresh lead"
                            : effectiveOpeningMode === "desk"
                              ? "Plan the week yourself"
                              : "Replay guided assignment"}
                        </p>
                        <p className="mt-1 text-sm text-zinc-400">
                          {effectiveOpeningMode === "dynamic"
                            ? "Begin with a new lead shaped by this career's contacts, venues, pressures, and deadlines."
                            : effectiveOpeningMode === "desk"
                              ? "Begin at the Desk with your first week open for planning."
                              : "Return to the guided school-match assignment for your first judgment."}
                        </p>
                      </CardContent>
                    </Card>
                  )}

                  {/* New Game+ carryover (only shown when NG+ mode is active) */}
                  {isNewGamePlusMode && (selectedPerkIds.length > 0 || signatureSummary) && (
                    <Card className="sm:col-span-2 border-amber-800/40 bg-amber-950/20">
                      <CardContent className="pt-5">
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="text-sm font-semibold text-amber-300">New Game+ Carryover</h3>
                          <button onClick={() => goToStep(1)} className="min-h-11 min-w-11 text-xs text-amber-300 hover:text-amber-200 cursor-pointer">Edit</button>
                        </div>
                        {signatureSummary && (
                          <div className="mb-3 rounded-lg border border-amber-500/20 bg-black/15 p-3">
                            <p className="text-xs font-semibold text-amber-200">
                              Latest legacy identity &middot; {signatureSummary.signatureTitle}
                            </p>
                            <p className="mt-1 text-sm text-zinc-200">{signatureSummary.finalChapterTitle}</p>
                            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                              {signatureSummary.finalChapterSummary} This does not use a perk slot or change starting mechanics.
                            </p>
                          </div>
                        )}
                        {selectedPerkIds.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {selectedPerkIds.map((perkId) => {
                              const perk = availablePerks.find((p) => p.id === perkId);
                              return perk ? (
                                <span
                                  key={perkId}
                                  className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300"
                                >
                                  {perk.name}
                                </span>
                              ) : null;
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bottom navigation */}
      <div className="border-t border-[var(--border)] bg-[#0a100c]/92 px-4 pb-[calc(0.85rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-3 backdrop-blur-xl sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          {currentStepIndex > 0 ? (
            <Button variant="outline" onClick={goBack} className="min-h-11 cursor-pointer">
              Back
            </Button>
          ) : (
            <div />
          )}

          <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
            {IS_YOUTH_EARLY_ACCESS && step === 1 && canQuickStart ? (
              <>
                <Button
                  onClick={handleStart}
                  disabled={isStarting}
                  aria-describedby="quick-start-requirements"
                  className="order-2 min-h-11 cursor-pointer"
                >
                  {isStarting
                    ? "Creating your football world…"
                    : effectiveOpeningMode === "dynamic"
                      ? "Follow the new lead"
                      : effectiveOpeningMode === "desk"
                        ? "Start at the Desk"
                        : effectiveOpeningMode === "tutorial"
                          ? "Replay guided assignment"
                          : "Take the call"}
                </Button>
                <button
                  type="button"
                  onClick={goNext}
                  className="order-1 min-h-11 text-sm text-[color:var(--muted-foreground)] underline-offset-4 transition hover:text-[color:var(--foreground)] hover:underline"
                >
                  Customize scout first
                </button>
              </>
            ) : step !== lastStepId ? (
              <Button onClick={goNext} disabled={!canAdvance(step)} className="min-h-11 cursor-pointer">
                Continue
              </Button>
            ) : (
              <button
                type="button"
                onClick={handleStart}
                disabled={!canStart || isStarting}
                aria-describedby="start-requirements"
                className={`min-h-11 cursor-pointer rounded-md px-8 py-2 text-sm font-semibold shadow transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--ring)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 ${
                  isNewGamePlusMode
                    ? "bg-gradient-to-r from-amber-500 to-yellow-400 text-zinc-950 hover:from-amber-400 hover:to-yellow-300"
                    : "bg-[color:var(--primary)] text-[color:var(--primary-foreground)] hover:bg-[color:var(--primary)]/90"
                }`}
              >
                {isStarting
                  ? "Creating your football world…"
                  : isNewGamePlusMode
                    ? "Begin New Game+"
                    : "Begin Career"}
              </button>
            )}
            {step === lastStepId && (
              <p
                id="start-requirements"
                role="status"
                aria-live="polite"
                className={`max-w-md text-right text-xs ${startError || !canStart ? "text-amber-300" : "text-zinc-300"}`}
              >
                {startError ?? (isStarting ? "Generating clubs, players, contacts, and your opening assignment…" : startRequirementMessage)}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Animation keyframes */}
      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(30px); }
          to { transform: translateX(0); }
        }
        @keyframes slideInLeft {
          from { transform: translateX(-30px); }
          to { transform: translateX(0); }
        }
      `}</style>
      </main>
    </div>
  );
}
