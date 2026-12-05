import type { GameState, PlayerMovementEvent } from "../core/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";

const materialMove = (move: PlayerMovementEvent) =>
  ["permanentTransfer", "freeAgentSigning", "release", "loanStart", "loanBuyOption", "retirement", "footballExit"].includes(
    move.type,
  );
let indexed: GameState["playerMovementHistory"] | undefined,
  indexedLength = 0;
let movesByPlayer = new Map<string, PlayerMovementEvent[]>();
export function laterBackingMovement(s: GameState, c: ProspectBackingCase) {
  const start = gameDateOrdinal(c.opened),
    now = gameDateOrdinal({ season: s.currentSeason, week: s.currentWeek });
  const ledger = s.playerMovementHistory;
  if (!ledger) return;
  if (indexed !== ledger || indexedLength !== ledger.length) {
    movesByPlayer = new Map();
    indexed = ledger;
    indexedLength = ledger.length;
    for (const m of ledger)
      if (materialMove(m)) {
        const list = movesByPlayer.get(m.playerId);
        if (list) list.push(m);
        else movesByPlayer.set(m.playerId, [m]);
      }
  }
  return movesByPlayer.get(c.playerId)?.find((m) => gameDateOrdinal(m) > start && gameDateOrdinal(m) <= now);
}
