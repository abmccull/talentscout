import type {
  EyeTestMark,
  GameState,
  Observation,
  PlayerAttribute,
  ReflectionJournalEntry,
} from "../core/types";
import { ATTRIBUTE_DOMAINS } from "../core/types";
import { ownsRecordingKit } from "./colleagueFilm";
import { classificationForSkill, skillLabel } from "../fieldwork/tacticalClips";

export const VIDEOGRAPHER_HIRE_PRICE = 450;
export const TAPE_REVIEW_CAMERA_FATIGUE = 8;
export const TAPE_REVIEW_VIDEOGRAPHER_FATIGUE = 5;

export type HindsightTier = 0 | 1 | 2;

export interface HindsightProfile {
  tier: HindsightTier;
  label: string;
  description: string;
  calibratedReads: number;
  nextUnlockHint: string | null;
}

export type CalibrationVerdict =
  | "spotOn"
  | "partial"
  | "misread"
  | "cautious"
  | "ungraded";

export interface MarkCalibrationAudit {
  verdict: CalibrationVerdict;
  headline: string;
  detail: string;
  actualPolarity: "positive" | "negative" | null;
  testedAttribute?: PlayerAttribute;
  polarityMatched: boolean;
  skillMatched: boolean;
}

export function hasAgencyVideographer(state: GameState): boolean {
  return Boolean(state.finances?.videographerHired);
}

export function ownsTapeCapability(state: GameState): boolean {
  return ownsRecordingKit(state) || hasAgencyVideographer(state);
}

export function getTapeReviewFatigueCost(state: GameState): number {
  return hasAgencyVideographer(state)
    ? TAPE_REVIEW_VIDEOGRAPHER_FATIGUE
    : TAPE_REVIEW_CAMERA_FATIGUE;
}

/**
 * Evaluates a scout's live call (Strength / Red Flag + specific football skill)
 * against the hidden clip ground truth. Only surfaced via unlocked Hindsight or Tape Review.
 */
export function evaluateMarkCalibration(mark: EyeTestMark): MarkCalibrationAudit {
  if (mark.clipOutcome === undefined) {
    return {
      verdict: "ungraded",
      headline: "Touchline note recorded",
      detail: "No film calibration benchmark attached to this archived note.",
      actualPolarity: null,
      testedAttribute: mark.clipTestedAttribute,
      polarityMatched: false,
      skillMatched: false,
    };
  }

  const actualPolarity: "positive" | "negative" =
    mark.clipOutcome === 0 ? "positive" : "negative";
  const tested = mark.clipTestedAttribute;
  const tagged = mark.taggedAttribute;
  const testedLabel = skillLabel(tested);
  const taggedLabel = skillLabel(tagged);

  if (mark.reaction === "interesting" || mark.reaction === "needs_more_data") {
    return {
      verdict: "cautious",
      headline: "Marked for re-test",
      detail: tested
        ? `Cautious hold — tape shows this sequence primarily tested ${testedLabel} (${actualPolarity === "positive" ? "executed well" : "exposed a flaw"}).`
        : "Held open for another look under different pressure.",
      actualPolarity,
      testedAttribute: tested,
      polarityMatched: true,
      skillMatched: Boolean(tested && tagged && tested === tagged),
    };
  }

  const calledPositive = mark.reaction === "promising";
  const polarityMatched =
    (calledPositive && actualPolarity === "positive")
    || (!calledPositive && actualPolarity === "negative");

  const exactSkillMatch = Boolean(tested && tagged && tested === tagged);
  const sameDomainMatch = Boolean(
    tested && tagged && ATTRIBUTE_DOMAINS[tested] === ATTRIBUTE_DOMAINS[tagged],
  );
  const skillMatched = exactSkillMatch || sameDomainMatch;

  if (polarityMatched && exactSkillMatch) {
    return {
      verdict: "spotOn",
      headline: `Spot-on read · ${testedLabel}`,
      detail: actualPolarity === "positive"
        ? `Tape confirms a genuine ${testedLabel} strength here.`
        : `Sharp catch — tape confirms a real ${testedLabel} red flag.`,
      actualPolarity,
      testedAttribute: tested,
      polarityMatched: true,
      skillMatched: true,
    };
  }

  if (polarityMatched) {
    return {
      verdict: "partial",
      headline: `Right verdict · Closer to ${testedLabel}`,
      detail: tagged
        ? `You nailed the ${actualPolarity === "positive" ? "strength" : "concern"}, though tape shows it came down to ${testedLabel} more than ${taggedLabel}.`
        : `You nailed the ${actualPolarity === "positive" ? "strength" : "concern"} — tape isolates ${testedLabel} as the key skill.`,
      actualPolarity,
      testedAttribute: tested,
      polarityMatched: true,
      skillMatched,
    };
  }

  return {
    verdict: "misread",
    headline: `Tape disagrees · ${actualPolarity === "positive" ? "Positive" : "Red Flag"} on ${testedLabel}`,
    detail: actualPolarity === "negative"
      ? `On second look, this was actually a ${testedLabel} flaw rather than a strength — revising protects your report accuracy.`
      : `On second look, the player executed ${testedLabel} well here — worth revising before you downgrade them.`,
    actualPolarity,
    testedAttribute: tested,
    polarityMatched: false,
    skillMatched,
  };
}

/**
 * Computes the scout's unlocked Hindsight progression tier based on their
 * Player Judgment skill, career tier, and calibrated film/touchline reads.
 */
export function getScoutHindsightProfile(state: GameState): HindsightProfile {
  const judgment = state.scout.skills.playerJudgment ?? 8;
  const careerTier = state.scout.careerTier ?? 1;
  let calibratedReads = 0;

  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    for (const mark of entry.eyeTestMarks ?? []) {
      if (mark.contextual || mark.clipOutcome === undefined) continue;
      const audit = evaluateMarkCalibration(mark);
      if (audit.verdict === "spotOn" || audit.verdict === "partial" || mark.tapeReviewed) {
        calibratedReads += 1;
      }
    }
  }

  if (judgment >= 14 || careerTier >= 3 || calibratedReads >= 20) {
    return {
      tier: 2,
      label: "Veteran Hindsight",
      description: "Your trained eye automatically spots misreads on post-match debriefs.",
      calibratedReads,
      nextUnlockHint: null,
    };
  }

  if (judgment >= 11 || careerTier >= 2 || calibratedReads >= 8) {
    return {
      tier: 1,
      label: "Developing Hindsight",
      description: "Post-match debriefs show your overall call sharpness; review tape to inspect individual plays.",
      calibratedReads,
      nextUnlockHint: "Reach Judgment 14, Tier 3, or 20 sharp reads for call-by-call Veteran Hindsight.",
    };
  }

  return {
    tier: 0,
    label: "Touchline Fog of War",
    description: "No live hindsight yet — trust your eyes, or invest in a Touchline Camera / Videographer to audit tape.",
    calibratedReads,
    nextUnlockHint: `Reach Judgment 11 or ${Math.max(1, 8 - calibratedReads)} more sharp/reviewed reads to unlock Developing Hindsight.`,
  };
}

export function hireAgencyVideographer(state: GameState): GameState {
  const f = state.finances;
  if (
    !f
    || f.agencySolvency?.status === "bankrupt"
    || f.videographerHired
    || f.balance < VIDEOGRAPHER_HIRE_PRICE
  ) {
    return state;
  }
  const date = { season: state.currentSeason, week: state.currentWeek };
  return {
    ...state,
    finances: {
      ...f,
      balance: f.balance - VIDEOGRAPHER_HIRE_PRICE,
      videographerHired: date,
      transactions: [
        ...f.transactions,
        {
          ...date,
          referenceId: "agency:videographer",
          amount: -VIDEOGRAPHER_HIRE_PRICE,
          description: "Agency match videographer retainer (multi-angle tape capture)",
          category: "asset",
        },
      ],
    },
  };
}

export interface TapeReviewResult {
  nextState: GameState;
  audit: MarkCalibrationAudit;
  fatigueSpent: number;
  attributeTightened?: PlayerAttribute;
  judgmentGained: boolean;
}

/**
 * Spends scout fatigue/time in the Film Room to review a recorded touchline mark,
 * reveal its true tape audit, optionally revise the scout's verdict/skill tag,
 * tighten the player's scouted attribute range, and grow Player Judgment (Hindsight).
 */
export function reviewRecordedTape(
  state: GameState,
  markId: string,
  revision?: {
    reaction: EyeTestMark["reaction"];
    taggedAttribute: PlayerAttribute;
  },
): TapeReviewResult | null {
  if (!ownsTapeCapability(state)) return null;

  const fatigueCost = getTapeReviewFatigueCost(state);
  if (!revision && state.scout.fatigue + fatigueCost > 100) {
    return null;
  }

  // Find journal entry & mark
  let targetEntry: ReflectionJournalEntry | undefined;
  let targetMark: EyeTestMark | undefined;
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    const found = entry.eyeTestMarks?.find((m) => m.id === markId && !m.contextual);
    if (found) {
      targetEntry = entry;
      targetMark = found;
      break;
    }
  }
  if (!targetEntry || !targetMark) return null;

  const alreadyReviewed = Boolean(targetMark.tapeReviewed);
  // First review costs fatigue; revising an already-reviewed clip in the same Film Room session is free.
  const actualFatigueCost = alreadyReviewed ? 0 : fatigueCost;
  if (state.scout.fatigue + actualFatigueCost > 100) return null;

  const updatedMark: EyeTestMark = revision
    ? {
        ...targetMark,
        reaction: revision.reaction,
        taggedAttribute: revision.taggedAttribute,
        interpretation:
          revision.reaction === "needs_more_data"
            ? "noConclusion"
            : classificationForSkill(revision.taggedAttribute),
        tapeReviewed: true,
        tapeRevised: true,
      }
    : {
        ...targetMark,
        tapeReviewed: true,
      };

  const audit = evaluateMarkCalibration(updatedMark);
  const testedAttr = updatedMark.clipTestedAttribute ?? updatedMark.taggedAttribute;
  const player =
    state.players[updatedMark.playerId]
    ?? Object.values(state.unsignedYouth ?? {}).find((y) => y.player.id === updatedMark.playerId)?.player;

  // Tighten the player's scouted attribute reading using true attribute + videographer clarity!
  const updatedObservations: Record<string, Observation> = { ...state.observations };
  let attributeTightened: PlayerAttribute | undefined;

  if (testedAttr && player && !alreadyReviewed) {
    const trueValue = player.attributes[testedAttr] ?? 10;
    const spread = hasAgencyVideographer(state) ? 1 : 2;
    const rangeLow = Math.max(1, trueValue - spread);
    const rangeHigh = Math.min(20, trueValue + spread);
    const obsId = `tape-review:${markId}`;
    const existing = updatedObservations[obsId];
    const confidence = hasAgencyVideographer(state) ? 0.88 : 0.76;
    const nextReading = {
      attribute: testedAttr,
      perceivedValue: trueValue,
      confidence,
      observationCount: 1,
      rangeLow,
      rangeHigh,
    };
    updatedObservations[obsId] = existing
      ? {
          ...existing,
          attributeReadings: [
            ...existing.attributeReadings.filter((r) => r.attribute !== testedAttr),
            nextReading,
          ],
          notes: [...existing.notes, audit.detail],
        }
      : {
          id: obsId,
          playerId: updatedMark.playerId,
          scoutId: state.scout.id,
          week: state.currentWeek,
          season: state.currentSeason,
          context: "videoAnalysis",
          attributeReadings: [nextReading],
          notes: [
            `${hasAgencyVideographer(state) ? "Videographer Multi-Angle Tape Audit" : "Touchline Camera Film Review"}: ${audit.detail}`,
          ],
          flaggedMoments: [],
          watchSourceId: targetEntry.watchSourceId,
          eyeTestMarkIds: [markId],
        };
    attributeTightened = testedAttr;
  }

  // Update reflection journal entry
  const updatedMarks = (targetEntry.eyeTestMarks ?? []).map((m) =>
    m.id === markId ? updatedMark : m,
  );
  const updatedJournal = {
    ...state.reflectionJournal,
    [targetEntry.id]: {
      ...targetEntry,
      eyeTestMarks: updatedMarks,
    },
  };

  // Grow Player Judgment (Hindsight skill) on first-time tape audits!
  const reviewedCount =
    Object.values(updatedJournal).reduce(
      (sum, entry) =>
        sum + (entry.eyeTestMarks?.filter((m) => m.tapeReviewed).length ?? 0),
      0,
    );
  const shouldBumpJudgment =
    !alreadyReviewed
    && state.scout.skills.playerJudgment < 20
    && (reviewedCount % 3 === 0 || audit.verdict === "spotOn");

  const nextState: GameState = {
    ...state,
    observations: updatedObservations,
    reflectionJournal: updatedJournal,
    scout: {
      ...state.scout,
      fatigue: Math.min(100, state.scout.fatigue + actualFatigueCost),
      skills: shouldBumpJudgment
        ? {
            ...state.scout.skills,
            playerJudgment: Math.min(20, state.scout.skills.playerJudgment + 1),
          }
        : state.scout.skills,
    },
  };

  return {
    nextState,
    audit,
    fatigueSpent: actualFatigueCost,
    attributeTightened,
    judgmentGained: shouldBumpJudgment,
  };
}

export interface PlayerTouchlineLedger {
  strengths: Array<{ attribute: PlayerAttribute; label: string; count: number; latestNote?: string }>;
  redFlags: Array<{ attribute: PlayerAttribute; label: string; count: number; latestNote?: string }>;
  retests: Array<{ attribute: PlayerAttribute; label: string; count: number }>;
  recordedClips: Array<{
    entry: ReflectionJournalEntry;
    mark: EyeTestMark;
    audit: MarkCalibrationAudit;
  }>;
}

/**
 * Aggregates a player's logged + Strengths, - Red Flags, ? Re-tests, and
 * reviewable recorded clips from the scout's Reflection Journal.
 */
export function buildPlayerTouchlineLedger(
  state: GameState,
  playerId: string,
): PlayerTouchlineLedger {
  const strengthMap = new Map<PlayerAttribute, { count: number; latestNote?: string }>();
  const flagMap = new Map<PlayerAttribute, { count: number; latestNote?: string }>();
  const retestMap = new Map<PlayerAttribute, number>();
  const recordedClips: PlayerTouchlineLedger["recordedClips"] = [];

  const entries = Object.values(state.reflectionJournal ?? {}).sort(
    (a, b) => b.season - a.season || b.week - a.week,
  );

  for (const entry of entries) {
    for (const mark of entry.eyeTestMarks ?? []) {
      if (mark.contextual || mark.playerId !== playerId) continue;
      const attr: PlayerAttribute = mark.taggedAttribute
        ?? mark.clipTestedAttribute
        ?? (mark.interpretation === "technicalExecution"
          ? "firstTouch"
          : mark.interpretation === "physicalExecution"
            ? "pace"
            : mark.interpretation === "offBallMovement"
              ? "offTheBall"
              : mark.interpretation === "pressureResponse"
                ? "composure"
                : "decisionMaking");

      if (mark.reaction === "promising") {
        const prev = strengthMap.get(attr);
        strengthMap.set(attr, {
          count: (prev?.count ?? 0) + 1,
          latestNote: prev?.latestNote ?? (mark.note || mark.description),
        });
      } else if (mark.reaction === "concerning") {
        const prev = flagMap.get(attr);
        flagMap.set(attr, {
          count: (prev?.count ?? 0) + 1,
          latestNote: prev?.latestNote ?? (mark.note || mark.description),
        });
      } else {
        retestMap.set(attr, (retestMap.get(attr) ?? 0) + 1);
      }

      if (entry.recordedForStaff || mark.clipOutcome !== undefined) {
        recordedClips.push({
          entry,
          mark,
          audit: evaluateMarkCalibration(mark),
        });
      }
    }
  }

  return {
    strengths: [...strengthMap.entries()]
      .map(([attribute, info]) => ({
        attribute,
        label: skillLabel(attribute),
        count: info.count,
        latestNote: info.latestNote,
      }))
      .sort((a, b) => b.count - a.count),
    redFlags: [...flagMap.entries()]
      .map(([attribute, info]) => ({
        attribute,
        label: skillLabel(attribute),
        count: info.count,
        latestNote: info.latestNote,
      }))
      .sort((a, b) => b.count - a.count),
    retests: [...retestMap.entries()]
      .map(([attribute, count]) => ({
        attribute,
        label: skillLabel(attribute),
        count,
      }))
      .sort((a, b) => b.count - a.count),
    recordedClips,
  };
}
