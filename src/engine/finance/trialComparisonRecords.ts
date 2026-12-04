import type { GameDate, GameState, Position } from "../core/types";

export interface TrialComparisonInput {
  vacancyId: string;
  candidateIds: [string, string];
  preferredId: string;
  reason: string;
  /** The dated observations displayed for the two candidates when the owner submits. */
  sourceIds?: [string | undefined, string | undefined];
}
export interface TrialComparisonSource extends GameDate {
  playerId: string;
  sourceId: string;
  observer: string;
  detail: string;
}
export interface TrialComparisonRecord extends TrialComparisonInput, GameDate {
  clubId: string;
  position: Position;
  reviewerId: string;
  sourceRefs: TrialComparisonSource[];
}
export type TrialComparisonBook = Record<string, TrialComparisonRecord>;

export function getTrialPreference(state: GameState, vacancyId: string, playerId: string) {
  const choice = state.trialComparisons?.[vacancyId];
  return choice?.preferredId === playerId ? choice : undefined;
}

export function validTrialComparisons(value: unknown): value is TrialComparisonBook {
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const string = (v: unknown): v is string => typeof v === "string" && !!v.trim();
  const date = (v: Record<string, unknown>) => Number.isSafeInteger(v.week) && Number(v.week) > 0
    && Number.isSafeInteger(v.season) && Number(v.season) > 0;
  return object(value) && Object.entries(value).every(([id, row]) => object(row) && date(row) && id === row.vacancyId
    && string(id) && string(row.clubId) && string(row.position) && string(row.reviewerId) && string(row.reason) && row.reason.length <= 320
    && Array.isArray(row.candidateIds) && row.candidateIds.length === 2 && row.candidateIds.every(string)
    && row.candidateIds[0] !== row.candidateIds[1] && string(row.preferredId) && row.candidateIds.includes(row.preferredId)
    && Array.isArray(row.sourceRefs) && row.sourceRefs.every(s => object(s) && date(s) && string(s.sourceId)
      && string(s.detail) && string(s.observer) && (row.candidateIds as string[]).includes(String(s.playerId))));
}
