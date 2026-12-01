import type { GameState } from "../core/types";

/** This switch affects recording only. A stored film always selects its own decoder. */
export function internalFilmRecordingEnabled() {
  return process.env.NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION === "3";
}

export function careerFilmVersion(career: Pick<GameState, "observationRecordingVersion">): 2 | 3 {
  return career.observationRecordingVersion === 3 && internalFilmRecordingEnabled() ? 3 : 2;
}
