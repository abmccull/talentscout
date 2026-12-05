import type { GameDate } from "../core/types/player";

export interface FieldIdentification {
  sourceId: string;
  alias: number;
  markId: string;
  source: string;
  sourceName: string;
  date: GameDate;
  notesLinked?: true;
  confirmed?: { playerId: string; name: string };
}
