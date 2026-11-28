import type {
  ReportWorkItem,
  Scout,
  StructuredReportInput,
  StructuredScoutingAssessment,
} from "@/engine/core/types";
import { checkMasteryPerkUnlocks, getMasteryPerkModifiers } from "@/engine/specializations/masteryPerks";

export function reportPreparationBonus(input: {
  scout: Scout;
  equipmentBonus: number;
  infrastructureBonus: number;
  insightPoints: number;
  preparedWorkItem?: ReportWorkItem;
  structured?: StructuredReportInput;
}): number {
  const systemFitBonus = input.structured?.intendedClubId && input.structured.projectedRole
    && getMasteryPerkModifiers(checkMasteryPerkUnlocks(input.scout)).canAnalyseSystemFit ? 0.03 : 0;
  // Equipped and banked equipment bonuses describe the same preparation.
  return input.infrastructureBonus
    + Math.max(input.equipmentBonus, input.preparedWorkItem?.preparationQualityBonus ?? 0)
    + ((input.preparedWorkItem?.preparationQualityPoints ?? 0) + input.insightPoints) / 100
    + systemFitBonus;
}

export function reportEvidenceDescriptors(
  assessment: StructuredScoutingAssessment,
  risks: StructuredReportInput["riskAssessments"],
) {
  return {
    strengths: assessment.claims.filter((claim) => claim.support !== "withheld").map((claim) => claim.statement),
    weaknesses: [
      ...assessment.unknowns.map((unknown) => unknown.statement),
      ...(risks ?? []).filter((risk) => risk.id !== "noMaterialSignal")
        .map((risk) => `${risk.label}: ${risk.status}.`),
    ],
  };
}

/** Quality is awarded for both the defensibility of the evidence and the craft of the filed report. */
export function reportSubmissionQuality(craft: number, evidence?: number): number {
  if (evidence === undefined) return craft;
  return Math.round(Math.max(0, Math.min(100, evidence * 0.75 + craft * 0.25)));
}
