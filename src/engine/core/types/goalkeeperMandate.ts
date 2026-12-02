import type { GroundSnapshot } from "../../world/observationGrounds";

export type MandateProspectRole = "keeper" | "winger";
export interface MandateProspect {
  playerId: string;
  youthId: string;
  name: string;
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
  travelPaid?: number;
  reimbursed?: number;
}
export interface GoalkeeperMandate {
  id: string;
  clubId: string;
  country: string;
  season: number;
  openingWeek: number;
  deadlineWeek: number;
  closingWeek: number;
  keeper: MandateProspect;
  winger: MandateProspect;
  incumbent: { playerId: string; name: string };
  initialKeeperIds: string[];
  academyKeeperIds: string[];
  visits: MandateVisit[];
  status: "offered" | "accepted" | "declined" | "expired" | "answered" | "closed";
  vacancy: "expected" | "departed" | "filled";
  advice?: { verdict: "recommend" | "pass"; week: number; sourceIds: string[] };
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
  | { kind: "advise"; verdict: "recommend" | "pass" };
