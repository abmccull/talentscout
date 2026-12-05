import type { GameDate, MatchRolePassage, PlayerAttribute, ScoutingQuestionId } from "../core/types";
import { isMatchRolePassage } from "../match/rolePassages";
import { trialRoleLabels, trialRoleLenses } from "./trialRoleQuestions";
import { rangeLenses, rangeQuestions } from "../finance/fixtureObservationFocus";

export const FOLLOW_UP_QUESTIONS = {
  ...rangeQuestions,
  ...trialRoleLabels,
  receivingPressure: "How does the player receive under pressure?",
  chanceCreation: "Does the player create a shooting chance?",
  defensiveIntervention: "Can the player break up an attack?",
  keeperHandling: "How does the keeper deal with a shot?",
  firstTouch: "How clean is the player's first touch?",
} as const;
export type FollowUpQuestionId = keyof typeof FOLLOW_UP_QUESTIONS;
export const watchQuestionLens: Record<FollowUpQuestionId, ScoutingQuestionId> = {
  ...rangeLenses, ...trialRoleLenses,
  receivingPressure: "pressure", chanceCreation: "decisions", defensiveIntervention: "movement", keeperHandling: "execution", firstTouch: "execution",
};

export function questionPracticeFormat(question: FollowUpQuestionId): "smallSided" | "fullPitch" {
  return question === "firstTouch" || watchQuestionLens[question] === "pressure" ? "smallSided" : "fullPitch";
}

export function practiceConditions(match: "smallSided" | "fullPitch") {
  return match === "smallSided" ? "Small-sided practice gives the receiver less space. Watch whether a defender closes."
    : "Eleven-a-side practice. The player may have to wait for a chance to show this action.";
}

export type ReturnDirection = "supports" | "concerns" | "mixed";

export interface FollowUpReading extends GameDate {
  sourceId: string;
  /** Physical source independent of a booking, file or observer receipt. */
  footballSourceId?: string;
  commissionedFrom?: string;
  estimate?: { attribute: PlayerAttribute; low: number; high: number };
  otherWork?: string;
  observer: string;
  place: string;
  evidenceId?: string;
  /** Meaning of the cited action for this question. Silence or a count alone carries no verdict. */
  direction?: ReturnDirection;
  rolePassage?: MatchRolePassage;
  detail: string;
}
export type FollowUpWatchHistory = Record<string, Partial<Record<FollowUpQuestionId, FollowUpReading[]>>>;
export interface FollowUpQuestion {
  question: FollowUpQuestionId;
  opened: GameDate;
  /** Football already in the file when the owner asked for an independent visit. */
  priorSourceIds?: string[];
  commissionedFrom?: string;
  /** The owner chose to test this reading at a different visit. */
  previous?: FollowUpReading;
  /** Original estimate that prompted the first commission. */
  basis?: FollowUpReading;
  latest?: FollowUpReading;
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const date = (v: Record<string, unknown>) => Number.isSafeInteger(v.season) && Number.isSafeInteger(v.week) && Number(v.week) > 0;
const validReading = (v: unknown) => object(v) && date(v)
  && ["sourceId", "place", "observer", "detail"].every(key => typeof v[key] === "string")
  && ["evidenceId","footballSourceId","otherWork","commissionedFrom"].every(key => v[key] === undefined || typeof v[key] === "string")
  && (v.direction === undefined || (typeof v.evidenceId === "string" && ["supports", "concerns", "mixed"].includes(String(v.direction))))
  && (v.rolePassage === undefined || (isMatchRolePassage(v.rolePassage) && typeof v.evidenceId === "string"
    && v.direction === (v.rolePassage.completed ? "supports" : "concerns")))
  && (v.estimate === undefined || (object(v.estimate) && typeof v.estimate.attribute === "string"
    && Number.isFinite(v.estimate.low) && Number.isFinite(v.estimate.high) && Number(v.estimate.low) <= Number(v.estimate.high)));

export function validFollowUpWatchHistory(value: unknown): boolean {
  return object(value) && Object.values(value).every(row => object(row) && Object.entries(row).every(([q,receipts]) =>
    Object.hasOwn(FOLLOW_UP_QUESTIONS,q) && Array.isArray(receipts) && receipts.every(validReading)));
}
export function validFollowUpQuestions(value: unknown): boolean {
  return object(value) && Object.entries(value).every(([id, row]) => {
    if (!id || !object(row) || typeof row.question !== "string" || !Object.hasOwn(FOLLOW_UP_QUESTIONS, row.question)
      || !object(row.opened) || !date(row.opened) || (row.commissionedFrom !== undefined && typeof row.commissionedFrom !== "string")
      || (row.priorSourceIds !== undefined && !(Array.isArray(row.priorSourceIds) && row.priorSourceIds.every(id => typeof id === "string")))) return false;
    return [row.previous, row.latest, row.basis].every(reading => reading === undefined || validReading(reading));
  });
}