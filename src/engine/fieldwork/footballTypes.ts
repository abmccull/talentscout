import type { PlayerAttribute, PlayerRole, PlayerTrait, Position, TacticalIdentity } from "../core/types";

export type FieldworkFormat = "eleven" | "smallSided" | "futsal" | "informal";
export type FieldworkVantage = "actor" | "partner" | "opponent" | "wide";
export type FieldworkPhase = "buildup" | "progression" | "box" | "recovery" | "press" | "transition" | "restart";
export interface FieldworkParticipant {
  id: string;
  position: Position;
  naturalRole?: PlayerRole;
  traits?: readonly PlayerTrait[];
  attributes?: Partial<Record<PlayerAttribute, number>>;
}
export interface FieldworkTeam { formation?: string; style?: TacticalIdentity }
export interface FieldworkInput {
  sourceId: string;
  spell: number;
  actor: FieldworkParticipant;
  /** Actual on-pitch participants at this spell. May include the actor. */
  partners: readonly FieldworkParticipant[];
  opponents: readonly FieldworkParticipant[];
  own?: FieldworkTeam;
  opposition?: FieldworkTeam;
  format?: FieldworkFormat;
  completed?: boolean;
}
export interface FieldworkIncident {
  version: 1;
  problemId: string;
  actorId: string;
  partnerId: string;
  opponentId: string;
  resolution: 0 | 1;
}
export interface FieldworkResolution { decision: string; consequence: string }
export interface FieldworkProblem {
  id: string;
  briefId: string;
  brief: string;
  position: Position;
  nextTest: string;
  phase: FieldworkPhase;
  skill: PlayerAttribute;
  roles: readonly PlayerRole[];
  trait: PlayerTrait;
  questions: readonly string[];
  partners: readonly Position[];
  opponents: readonly Position[];
  system?: "backThree" | "opposingThree" | "loneHolder" | "doublePivot" | "twoForwards" | "opposingPair";
  formats: readonly FieldworkFormat[];
  opening: string;
  partner: string;
  opponent: string;
  resolutions: readonly [FieldworkResolution, FieldworkResolution];
}
export type ProblemEntry = Pick<FieldworkProblem, "id" | "phase" | "partners" | "opponents" | "system" | "formats" | "opening" | "partner" | "opponent" | "resolutions" | "questions">;
export type BriefEntry = Pick<FieldworkProblem, "briefId" | "brief" | "position" | "skill" | "roles" | "trait" | "nextTest">;
