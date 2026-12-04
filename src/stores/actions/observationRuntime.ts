import { collectAnalysisSubjects, populateAnalysisPhases } from "@/engine/observation/analysis";
import { populateFullObservationPhases } from "@/engine/observation/fullObservation";
import { populateInvestigationPhases } from "@/engine/observation/investigation";
import { executeInsightAction } from "@/engine/insight/actions";
import type { ObservationRuntime } from "./observationActionFactory";

export const observationRuntime: ObservationRuntime = {
  populateFullObservationPhases,
  collectAnalysisSubjects,
  populateAnalysisPhases,
  populateInvestigationPhases,
  executeInsightAction,
};
