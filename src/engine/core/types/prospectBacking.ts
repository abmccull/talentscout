import type { GameDate, Position } from "./player";
import type { FollowUpQuestionId } from "../../observation/watchQuestionDefinitions";
import type { AgencyPlacementQuote } from "./agencyPlacement";

export type CommercialBlock = "budget" | "role" | "registration" | "ownerDepth" | "freeTerms";
export type BackingStatus = "open" | "revisit" | "investigating" | "referred" | "closed" | "expired" | "registered";
export interface BackingOfficeReply {
  status: "invite" | "decline";
  detail: string;
}
export interface BackingDestination {
  clubId: string;
  clubName: string;
  position: Position;
  contact: string;
  need: string;
  fee: number;
  question: FollowUpQuestionId;
  context: string;
  label: string;
}
export interface ProspectBackingCase {
  id: string;
  playerId: string;
  playerName: string;
  clubId: string;
  clubName: string;
  ownerClubId?: string;
  reportId: string;
  position: Position;
  opened: GameDate;
  expires: GameDate;
  blocker: CommercialBlock;
  originalReason: string;
  status: BackingStatus;
  due?: GameDate;
  destination?: BackingDestination;
  referralId?: string;
  movementId?: string;
  /** Official post-decision match sheets retained before the competition rolls into its next season. */
  archivedPlayingTime?: {
    season: number;
    appearances: number;
    minutes: number;
    last: { week: number; clubId: string; clubName: string; minutes: number; fixtureId?: string };
  }[];
  history: {
    date: GameDate;
    text: string;
    kind?: "closedByOwner" | "approach" | "watch" | "refer" | "review" | "outcome";
    clubId?: string;
    sourceId?: string;
    cost?: number;
    /** What this recruitment office actually said on the dated call. Older calls have no retained reply. */
    reply?: BackingOfficeReply;
  }[];
}
export type ProspectBackingBook = Record<string, ProspectBackingCase>;
export interface BackingOption extends BackingDestination {
  market: {
    signal: "withinRange" | "aboveRange" | "unknown";
    detail: string;
    feeCeiling: number;
    reply?: BackingOfficeReply & { date: GameDate };
  };
  requiresRoleEvidence: boolean;
  evidenceRequest?: string;
  restriction?: string;
  reportId?: string;
  quotes: AgencyPlacementQuote[];
}
export type ProspectBackingDecision =
  | { kind: "close" }
  | { kind: "revisit"; weeks: 1 | 2 | 4 }
  | { kind: "chooseClub"; clubId: string; reportId?: string }
  | {
      kind: "refer";
      clubId: string;
      reportId: string;
      choice: "guaranteed" | "upside";
      quoteId: string;
      acceptUncertainty?: boolean;
    };
