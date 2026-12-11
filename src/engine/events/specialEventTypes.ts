import type { NarrativeEventType } from "@/engine/core/types";
import type { ObligationStatus } from "@/engine/consequences/types";

export type ScoutingSpecialEventCategory =
  | "discovery"
  | "access"
  | "ethics"
  | "media"
  | "playerWelfare"
  | "marketShock"
  | "rivalConflict"
  | "careerPolitics";

export type OutcomeMetric =
  | "reputation"
  | "fatigue"
  | "clubTrust"
  | "specializationReputation"
  | "contactTrust";

export interface SpecialEventContext {
  playerId?: string;
  playerName: string;
  contactId?: string;
  contactName: string;
  agentId?: string;
  agentName: string;
  journalistId?: string;
  journalistName: string;
  employeeId?: string;
  employeeName: string;
  clubId?: string;
  clubName: string;
  rivalId?: string;
  rivalName: string;
}

export interface DelayedBranchDefinition {
  weeks: number;
  successChance: number;
  metric: OutcomeMetric;
  successDelta: number;
  failureDelta: number;
  outcomeLabel: string;
}

export type SpecialEventActorKind =
  | "contact"
  | "agent"
  | "journalist"
  | "employee"
  | "board"
  | "family"
  | "rival";

export type RelationshipMetric = "relationship" | "trust" | "morale" | "aggressiveness";

export interface SpecialEventImmediateRelationship {
  actor: SpecialEventActorKind;
  valence: number;
  tags: readonly string[];
  halfLifeWeeks?: number;
  metric?: RelationshipMetric;
  metricDelta?: number;
}

export interface SpecialEventObligationStake {
  key: string;
  actor: SpecialEventActorKind;
  kind: string;
  terms: string;
  dueWeeks: number;
}

export interface SpecialEventMemoryProfile {
  actor: SpecialEventActorKind;
  successValence: number;
  failureValence: number;
  successTags: readonly string[];
  failureTags: readonly string[];
  halfLifeWeeks?: number;
}

export interface ScoutingSpecialEventOptionDefinition {
  label: string;
  effect: string;
  knownTradeoffs: string[];
  delayed: DelayedBranchDefinition;
  /** Persistent actor memory created when the delayed branch resolves. */
  memory?: SpecialEventMemoryProfile;
  /** Creates a real promise whose terminal state resolves with the branch. */
  obligation?: {
    kind: string;
    terms: string;
    dueWeeks: number;
  };
  /** Immediate, actor-specific reactions. Multiple parties may remember one choice differently. */
  immediateRelationships?: readonly SpecialEventImmediateRelationship[];
  /** Resolves obligations created when the conflicting requests were offered. */
  obligationResolutions?: Readonly<Record<string, Exclude<ObligationStatus, "active">>>;
}

export interface ScoutingSpecialEventDefinition {
  id: string;
  category: ScoutingSpecialEventCategory;
  type: NarrativeEventType;
  title: string;
  description: (context: SpecialEventContext) => string;
  deadlineWeeks: number;
  defaultChoiceIndex: number;
  baseWeight: number;
  traitWeights: Readonly<Record<string, number>>;
  requires?: "player" | "contact" | "club" | "rival" | "employee";
  /** All named recurring actors must exist before the story can be selected. */
  requiresAll?: readonly SpecialEventActorKind[];
  related: (context: SpecialEventContext) => string[];
  /** Simultaneous requests materialized as real, mutually visible promises before selection. */
  obligationStakes?: readonly SpecialEventObligationStake[];
  options: readonly ScoutingSpecialEventOptionDefinition[];
}
