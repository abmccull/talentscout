import type { FieldworkTeam } from "./footballTypes";

interface Matchup {
  own: string; other?: string; opposingStyle?: FieldworkTeam["style"];
  attackingJobs: string[]; defendingJobs: string[];
}

// A shape changes the likelihood that these jobs arise. The cast and actions are
// still resolved inside the incident, even for two clubs with identical team sheets.
export const FIELDWORK_MATCHUPS: readonly Matchup[] = [
  { own: "4-3-3", other: "4-4-2", attackingJobs: ["lb-inverted", "cdm-third-back", "cm-carrier"], defendingJobs: ["cm-shuttler", "cdm-screen"] },
  { own: "4-3-3", other: "5-3-2", attackingJobs: ["lb-overlap", "rb-underlap", "lw-inside"], defendingJobs: ["cdm-screen", "rb-dueller"] },
  { own: "4-2-3-1", opposingStyle: "highPress", attackingJobs: ["cdm-distributor", "gk-distributor", "cam-between-lines"], defendingJobs: ["cdm-winner", "cam-presser"] },
  { own: "3-4-2-1", opposingStyle: "wingPlay", attackingJobs: ["rb-wingback", "cam-channel", "cb-passer"], defendingJobs: ["cb-outside-three", "rb-presser"] },
  { own: "4-4-2", other: "3-5-2", attackingJobs: ["st-target", "st-channel", "rw-outlet"], defendingJobs: ["cm-shuttler", "cb-cover"] },
  { own: "4-3-2-1", other: "4-5-1", attackingJobs: ["cam-channel", "lb-overlap", "cam-box-runner"], defendingJobs: ["cam-presser", "rb-dueller"] },
  { own: "5-3-2", other: "4-2-3-1", attackingJobs: ["st-target", "st-channel", "cdm-distributor"], defendingJobs: ["cb-outside-three", "rb-wingback", "gk-area"] },
  { own: "4-1-4-1", other: "4-3-3", attackingJobs: ["cm-box-runner", "cm-tempo", "lw-dribbler"], defendingJobs: ["cm-shuttler", "rw-presser", "cdm-winner"] },
];

export function matchupJobWeights(own?: FieldworkTeam, other?: FieldworkTeam): readonly string[] {
  const matchup = FIELDWORK_MATCHUPS.find(entry => own?.formation === entry.own
    && (!entry.other || other?.formation === entry.other)
    && (!entry.opposingStyle || other?.style === entry.opposingStyle));
  return matchup ? [...matchup.attackingJobs, ...matchup.defendingJobs] : [];
}
