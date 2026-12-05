import type { AgencyPlacementQuote } from "./agencyPlacement";
import type { GameDate, Position } from "./player";

/** The particular scouting decision the director remembers when offering a later vacancy. */
export interface SeniorCallback extends GameDate {
  sourceId: string;
  kind: "registration" | "pass";
  playerId: string;
  playerName: string;
}

export interface SeniorScoutingCall {
  roleDemand?: import("../../finance/clubRoleDemand").ClubRoleDemand;
  roleReplies?: import("../../finance/clubRoleDemand").VacancyRoleReply[];
  id: string; clubId: string; position: Position; playerId: string; sourceClubId: string;
  opened: GameDate; expires: GameDate; fixtureIds: string[]; playersAtPosition: string[];
  reason: string; closed?: string;
  /** Absent on legacy directed assignments. */
  kind?: "openVacancy" | "namedOpinion";
  callback?: SeniorCallback;
  nominationId?: string;
  passReportId?: string;
  passReportIds?: string[];
}

/** An independent owner's disclosure and prospectively accepted club fee schedule. */
export interface SeniorIntroduction {
  signingCredit?: import("./signingCredit").SigningCredit;
  id: string;
  playerId: string;
  clubId: string;
  scoutId: string;
  /** Original commercially blocked trial when the agency followed its player to a second club. */
  backingCaseId?: string;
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
  vacancyTrial?: {
    roleCondition?: import("../../finance/clubRoleDemand").VacancyRoleReply;
    callId: string;
    position: Position;
    incumbentIds: string[];
    date: GameDate;
    status: "booked" | "passed" | "declined";
    reason?: string;
    footballDetail?: string;
    commercialBlock?: import("./prospectBacking").CommercialBlock;
  };
}
