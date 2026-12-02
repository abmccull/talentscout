import type { PlayerRole } from "@/engine/core/types";

export type PrivateRatingSourceKind = "observation" | "contact" | "staff" | "report" | "teamSheet";
export type PrivateRatingConfidence = "low" | "medium" | "high";

export interface PrivateRatingSource {
  kind: PrivateRatingSourceKind;
  id: string;
  label: string;
}

export interface PrivateRatingInput {
  decision: "rate" | "hold";
  sourceKey: string;
  current?: number;
  potential?: number;
  role?: PlayerRole;
  confidence: PrivateRatingConfidence;
  reason: string;
}

export interface PrivateProspectRating extends Omit<PrivateRatingInput, "sourceKey"> {
  revision: number;
  scoutId: string;
  season: number;
  week: number;
  source: PrivateRatingSource;
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const positiveInt = (value: unknown): boolean => Number.isInteger(value) && Number(value) > 0;
export const isPrivateStarLevel = (value: unknown): value is number =>
  typeof value === "number" && value >= 0.5 && value <= 5 && Number.isInteger(value * 2);

export function validPrivateRatingBook(value: unknown): boolean {
  return record(value) && Object.entries(value).every(([playerId, history]) => playerId && Array.isArray(history)
    && history.every((grade: unknown, i) => record(grade) && grade.revision === i + 1
      && positiveInt(grade.season) && positiveInt(grade.week) && typeof grade.scoutId === "string" && grade.scoutId
      && ["low", "medium", "high"].includes(String(grade.confidence))
      && typeof grade.reason === "string" && !!grade.reason.trim() && grade.reason.length <= 500
      && record(grade.source) && ["observation", "staff", "teamSheet", "contact", "report"].includes(String(grade.source.kind))
      && typeof grade.source.id === "string" && !!grade.source.id && typeof grade.source.label === "string"
      && ((grade.decision === "hold" && grade.current === undefined && grade.potential === undefined && grade.role === undefined)
        || (grade.decision === "rate" && grade.source.kind !== "teamSheet" && isPrivateStarLevel(grade.current)
          && isPrivateStarLevel(grade.potential) && typeof grade.role === "string" && !!grade.role))));
}
