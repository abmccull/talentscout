import type { GameDate, ScoutingQuestionId } from "../core/types";

export const FOLLOW_UP_QUESTIONS = {
  receivingPressure: "How does the player receive under pressure?",
  chanceCreation: "Does the player create a shooting chance?",
  defensiveIntervention: "Can the player break up an attack?",
  keeperHandling: "How does the keeper deal with a shot?",
  firstTouch: "How clean is the player's first touch?",
} as const;
export type FollowUpQuestionId = keyof typeof FOLLOW_UP_QUESTIONS;
export const watchQuestionLens: Record<FollowUpQuestionId, ScoutingQuestionId> = {
  receivingPressure: "pressure", chanceCreation: "decisions", defensiveIntervention: "movement", keeperHandling: "execution", firstTouch: "execution",
};

export interface FollowUpReading extends GameDate {
  sourceId: string;
  observer: string;
  place: string;
  evidenceId?: string;
  detail: string;
}
export interface FollowUpQuestion {
  question: FollowUpQuestionId;
  opened: GameDate;
  latest?: FollowUpReading;
}

export function validFollowUpQuestions(value: unknown): boolean {
  const object = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const date = (v: Record<string, unknown>) => Number.isSafeInteger(v.season) && Number.isSafeInteger(v.week) && Number(v.week) > 0;
  return object(value) && Object.entries(value).every(([id, row]) => id && object(row) && typeof row.question === "string"
    && Object.hasOwn(FOLLOW_UP_QUESTIONS, row.question) && object(row.opened) && date(row.opened)
    && (row.latest === undefined || (object(row.latest) && date(row.latest) && ["sourceId", "place", "observer", "detail"].every(k => typeof (row.latest as Record<string,unknown>)[k] === "string")
      && (row.latest.evidenceId === undefined || typeof row.latest.evidenceId === "string"))));
}

