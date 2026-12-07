import type { ScoutingPhilosophy, Specialization, YouthBriefPriority } from "@/engine/core/types";

export type RecruitmentEvidencePreference = "live" | "data" | "network" | "balanced";
export type RecruitmentRiskTolerance = "low" | "medium" | "high";
export type RecruitmentReach = "local" | "regional" | "international" | "global";
export type RecruitmentFocus = YouthBriefPriority;

export type ClubRecruitmentArchetype =
  | "academyBuilder"
  | "immediateImpact"
  | "valueTrader"
  | "crossBorderNetwork";

export type ClubRecruitmentExpressionId =
  | "academyLocalRoots"
  | "academyMentorLadder"
  | "academyPathwayWorkbench"
  | "academyCommunityAnchor"
  | "academyScholarBridge"
  | "winNowPromotionSiege"
  | "winNowSpineStabilizer"
  | "winNowTacticalLock"
  | "winNowLoanStrike"
  | "winNowVeteranPatch"
  | "marketSmartArbitrageCycle"
  | "marketSmartContractExpiryHunt"
  | "marketSmartSellOnWorkshop"
  | "marketSmartMinutesMarketplace"
  | "marketSmartRoleConversionDesk"
  | "globalDiasporaMesh"
  | "globalSatelliteBridge"
  | "globalPassportPortfolio"
  | "globalPermitChessboard"
  | "globalShowcaseCircuit";

/**
 * One authoritative, player-safe description of how a club recruits.
 *
 * Numeric traits are 0-100 and intentionally derive only from visible club,
 * manager, region, season, and run-seed facts. Consumers must not recreate
 * philosophy switches of their own; this contract keeps briefs, market bids,
 * tactical fit, development patience, and career affinity explainable.
 */
export interface ClubRecruitmentDoctrine {
  version: 1;
  clubId: string;
  family: ScoutingPhilosophy;
  archetype: ClubRecruitmentArchetype;
  expressionId: ClubRecruitmentExpressionId;
  expressionLabel: string;
  preferredSeniorAgeRange: [number, number];
  academyIntakeAgeRange: [number, number];
  evidencePreference: RecruitmentEvidencePreference;
  riskTolerance: RecruitmentRiskTolerance;
  geographicReach: RecruitmentReach;
  adaptationTolerance: number;
  pathwayPatience: number;
  tacticalRoleRigidity: number;
  sellingPressure: number;
  managerInfluence: number;
  directorInfluence: number;
  minimumEvidenceQuality: number;
  seasonalObjective: RecruitmentFocus;
  specializationAffinity: Specialization[];
  reasons: string[];
}
