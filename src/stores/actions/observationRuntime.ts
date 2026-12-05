import { collectAnalysisSubjects, populateAnalysisPhases } from "@/engine/observation/analysis";
import { populateFullObservationPhases } from "@/engine/observation/fullObservation";
import { populateInvestigationPhases } from "@/engine/observation/investigation";
import { migrateQuickInteractionSession, populateQuickInteractionPhases, resolveQuickInteractionChoice } from "@/engine/observation/quickInteraction";
import { executeInsightAction } from "@/engine/insight/actions";
import type { ObservationRuntime } from "./observationActionFactory";

export const observationRuntime: ObservationRuntime = {
  migrateQuickInteractionSession,
  populateQuickInteractionPhases,
  resolveQuickInteractionChoice,
  populateFullObservationPhases,
  collectAnalysisSubjects,
  populateAnalysisPhases,
  populateInvestigationPhases,
  executeInsightAction,
};
