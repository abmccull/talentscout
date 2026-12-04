import { populateInvestigationPhases } from "@/engine/observation/investigation";
import { executeInsightAction } from "@/engine/insight/actions";
import type { ObservationRuntime } from "./observationActionFactory";

export const observationRuntime: ObservationRuntime = { populateInvestigationPhases, executeInsightAction };
