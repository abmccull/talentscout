import { createRNG } from "../rng";

/** Broad visual development at the time of a recording. Two peers of the same
 * age can wear different frames. The recorded value contains no age or name. */
export type FilmBodyFrame = "slight" | "intermediate" | "filledOut";

export function filmBodyFrame(id: string, age?: number): FilmBodyFrame {
  const growth = createRNG("touchline/build/" + id).nextFloat(-2, 2);
  const stage = (age !== undefined && Number.isFinite(age) ? age : 16.5) + growth;
  return stage < 15.5 ? "slight" : stage < 18 ? "intermediate" : "filledOut";
}
