import type { GroundSnapshot } from "../../world/observationGrounds";
import type { Position } from "./player";

export type MandateProspectRole = "keeper" | "winger";
export interface MandateProspect {
  playerId: string;
  youthId: string;
  name: string;
  position?: Position;
}
/** Earlier saves use the keeper/winger keys for the club target and the independent lead. */
export interface MandateVacancy {
  clubId: string;
  position?: Position;
  departed?: { id: string; firstName: string; lastName: string };
  reason?: "depth" | "callback";
  briefId?: string;
}
export interface PendingMandateVacancy extends MandateVacancy {
  movementId: string;
  season: number;
  remainingKeeperIds: string[];
}
export interface MandateVisit {
  id: string;
  role: MandateProspectRole;
  playerId: string;
  country: string;
  week: number;
  season: number;
  day: number;
  ground: GroundSnapshot;
  roster: string[];
  sourceId: string;
  purpose: "fixture" | "trial" | "callback";
  funded: boolean;
  status: "open" | "booked" | "attended" | "missed";
  cover?: string;
  coverName?: string;
  coverFee?: number;
  evidenceId?: string;
  finding?: string;
  /** Set once after the club holds this dated session. Earlier attended visits keep their original assessment. */
  footballVerdict?: { passed: boolean; detail: string };
  travelPaid?: number;
  reimbursed?: number;
}
export interface GoalkeeperMandate {
  roleDemand?: import("../../finance/clubRoleDemand").ClubRoleDemand;
  roleReplies?: import("../../finance/clubRoleDemand").VacancyRoleReply[];
  id: string;
  clubId: string;
  country: string;
  season: number;
  openingWeek: number;
  deadlineWeek: number;
  closingWeek: number;
  keeper: MandateProspect;
  winger: MandateProspect;
  incumbent?: { playerId: string; name: string };
  source?: "depth" | "callback";
  sourceBriefId?: string;
  initialKeeperIds: string[];
  academyKeeperIds: string[];
  visits: MandateVisit[];
  status: "offered" | "accepted" | "declined" | "expired" | "answered" | "closed";
  vacancy: "expected" | "departed" | "filled";
  advice?: {
    roleCondition?: import("../../finance/clubRoleDemand").VacancyRoleReply;
    verdict: "recommend" | "pass"; week: number; sourceIds: string[];
    alternative?: { prospect: MandateProspect; reportId: string; observationIds: string[] };
    /** Earlier mandates required both commissioned watches for every verdict. */
    assessmentEarned?: boolean;
  };
  outcome?: string;
  callback?: boolean;
  assessmentFee: number;
  assessmentPaid?: boolean;
  reservedExpenses: number;
  history: { week: number; text: string }[];
}
export type GoalkeeperMandateChoice =
  | { kind: "accept" | "decline" }
  | { kind: "book"; visitId: string; cover: string }
  | { kind: "cancel"; visitId: string }
  | { kind: "advise"; verdict: "recommend" | "pass"; conditionId?: string }
  | { kind: "nominate"; reportId: string; conditionId?: string };
