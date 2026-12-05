import type { GameDate } from "./player";

/** Awarded on the first reconciliation of a real registration against its original source. */
export interface SigningCredit extends GameDate {
  movementId: string;
  scoutId: string;
  playerId: string;
  playerName: string;
  clubId: string;
  sourceId: string;
  reportId?: string;
  evidenceId?: string;
  staffId?: string;
  staffName?: string;
  staffWorkId?: string;
  delta: number;
}
