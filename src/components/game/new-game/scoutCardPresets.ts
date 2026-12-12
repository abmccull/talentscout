import { BASE_SKILLS } from "@/engine/scout/creation";
import type { GameState, ScoutSkill } from "@/engine/core/types";
import {
  computeRunManifestFingerprint,
  formatScoutIdentityBrief,
  formatWorldTraitBrief,
  type ScoutDoctrineId,
  type ScoutFlawId,
  type ScoutOriginId,
} from "@/engine/run";

export type YouthInstinctId = "potential" | "technical" | "character" | "balanced";

export interface YouthInstinctPreset {
  id: YouthInstinctId;
  /** Short, vivid label shown on the 2x2 Scout Card grid. */
  cardTitle: string;
  /** Crisp 3-word edge shown below the title on mobile cards. */
  shortEdge: string;
  /** Legacy preset title for full-setup / review descriptions. */
  name: string;
  description: string;
  scoutingEdge: string;
  originId: ScoutOriginId;
  flawId: ScoutFlawId;
  doctrineId: ScoutDoctrineId;
  allocations: Partial<Record<ScoutSkill, number>>;
}

export const YOUTH_INSTINCT_PRESETS: YouthInstinctPreset[] = [
  {
    id: "potential",
    cardTitle: "Eye for Talent",
    shortEdge: "Spot ceiling faster",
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
    cardTitle: "Pitchside Instinct",
    shortEdge: "Sharper live reads",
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
    cardTitle: "Connector",
    shortEdge: "Warmer club doors",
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
    cardTitle: "Analyst",
    shortEdge: "Cleaner stat clarity",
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

export const RANDOM_SCOUT_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["Sam", "Mercer"],
  ["Jordan", "Hale"],
  ["Jamie", "Rowan"],
  ["Elena", "Vance"],
  ["Liam", "Keller"],
  ["Maya", "Sato"],
  ["Callum", "Reid"],
  ["Nadia", "Benn"],
  ["Theo", "Alvarez"],
  ["Hannah", "Cross"],
  ["Mateo", "Silva"],
  ["Toby", "Ashford"],
];

export const PENDING_SCOUT_CARD_KEY = "ts_pending_scout_card_v1";
export const CUSTOM_SETUP_REQUEST_KEY = "ts_open_custom_setup_v1";

export function markPendingScoutCard(pending: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (pending) {
      window.sessionStorage.setItem(PENDING_SCOUT_CARD_KEY, "1");
    } else {
      window.sessionStorage.removeItem(PENDING_SCOUT_CARD_KEY);
    }
  } catch {
    // sessionStorage unavailable
  }
}

export function isPendingScoutCard(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(PENDING_SCOUT_CARD_KEY) === "1";
  } catch {
    return false;
  }
}

export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "Sam", lastName: "Mercer" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "Mercer" };
  return {
    firstName: parts[0]!,
    lastName: parts.slice(1).join(" "),
  };
}

export function applyScoutCardToGameState(
  state: GameState,
  update: {
    firstName: string;
    lastName: string;
    avatarId: number;
    age: number;
    nationality: string;
    presetId: YouthInstinctId;
  },
): GameState {
  const preset = YOUTH_INSTINCT_PRESETS.find((p) => p.id === update.presetId) ?? YOUTH_INSTINCT_PRESETS[0]!;
  const baseSkills = BASE_SKILLS[state.scout.primarySpecialization];
  const updatedSkills: Record<ScoutSkill, number> = { ...state.scout.skills };
  for (const key of Object.keys(baseSkills) as ScoutSkill[]) {
    updatedSkills[key] = Math.min(20, Math.max(1, baseSkills[key] + (preset.allocations[key] ?? 0)));
  }

  const firstName = update.firstName.trim() || "Sam";
  const lastName = update.lastName.trim() || "Mercer";

  const updatedRunManifest = state.runManifest
    ? (() => {
        const nextManifest = {
          ...state.runManifest,
          originId: preset.originId,
          flawId: preset.flawId,
          doctrineIds: [preset.doctrineId],
        };
        const fingerprint = computeRunManifestFingerprint(nextManifest);
        return {
          ...nextManifest,
          fingerprint,
          runId: `run_${fingerprint}`,
        };
      })()
    : undefined;

  const updatedInbox = state.inbox.map((msg) => {
    if (msg.id === "welcome" && typeof msg.body === "string") {
      return {
        ...msg,
        body: msg.body
          .replace(/^Welcome, [^.!\n]+\./, `Welcome, ${firstName}.`)
          .replace(/^Welcome, [^.!\n]+ Your career/, `Welcome, ${firstName} ${lastName}. Your career`),
      };
    }
    if (updatedRunManifest && msg.id.startsWith("run-conditions-")) {
      const scoutIdentityBrief = formatScoutIdentityBrief(updatedRunManifest);
      return {
        ...msg,
        id: `run-conditions-${updatedRunManifest.fingerprint}`,
        body: [
          "Every TalentScout career has persistent world conditions. These conditions change talent supply, rival pressure, event pacing, and the market for the entire run.",
          "",
          ...(scoutIdentityBrief
            ? ["YOUR SCOUTING DNA", scoutIdentityBrief, ""]
            : []),
          formatWorldTraitBrief(updatedRunManifest.worldTraitIds),
          "",
          `Run fingerprint: ${updatedRunManifest.fingerprint.toUpperCase()}`,
        ].join("\n"),
      };
    }
    return msg;
  });

  return {
    ...state,
    scout: {
      ...state.scout,
      firstName,
      lastName,
      avatarId: update.avatarId,
      age: update.age,
      nationality: update.nationality,
      skills: updatedSkills,
    },
    inbox: updatedInbox,
    ...(updatedRunManifest ? { runManifest: updatedRunManifest } : {}),
  };
}
