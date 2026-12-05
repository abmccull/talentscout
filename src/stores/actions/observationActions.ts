import { createObservationActionFactory } from "./observationActionFactory";
import { observationRuntime } from "./observationRuntime";
import type { GetState, SetState } from "./types";

export function createObservationActions(get: GetState, set: SetState) {
  return createObservationActionFactory(get, set, () => observationRuntime);
}
