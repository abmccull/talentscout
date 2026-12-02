import type { AgencyPlacementQuote } from "./agencyPlacement";
import type { GameDate } from "./player";

/** An independent owner's disclosure and prospectively accepted club fee schedule. */
export interface SeniorIntroduction {
  id: string;
  playerId: string;
  clubId: string;
  scoutId: string;
  source: { kind: "report" | "observation" | "freeAgentDiscovery"; id: string };
  pathway: "transfer" | "freeAgent" | "loanPurchase";
  ownerClubId?: string;
  loanDealId?: string;
  quoted: AgencyPlacementQuote;
  sent: GameDate;
  /** The career clock is weekly. These movements were already known at the moment of sending. */
  priorMovementIds: string[];
  expires: GameDate;
  status: "open" | "declined" | "expired" | "closed" | "registered";
  movementId?: string;
  resolved?: GameDate;
}
