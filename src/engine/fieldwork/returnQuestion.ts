import type { WatchHypothesis } from "../core/types";
import type { WitnessedFieldAccount } from "./account";

type Question = WatchHypothesis["question"];
type Vantage = NonNullable<WitnessedFieldAccount["vantage"]>;

/** Each pair describes what this shirt's published perspective actually shows. */
const witnessedQuestions: Record<Question, Partial<Record<Vantage, readonly string[]>>> = {
  receivingSpace: { actor: ["cam-between-lines-pocket-reception", "cam-between-lines-tight-marker", "lb-inverted-inside-reception"] },
  defensiveLane: { actor: ["cdm-screen-wide-decoy", "cdm-screen-ten-drops", "lw-tracker-tracking-overlap", "lb-back-post-runner-at-cross"] },
  looseTouch: { actor: ["cdm-winner-loose-control"], opponent: ["cdm-winner-loose-control"] },
  supportOutlet: { partner: ["cdm-distributor-pivot-escape", "gk-distributor-draw-first-presser", "local-keeper-release-gk"] },
  pressExit: { actor: ["cdm-distributor-pivot-escape", "cam-between-lines-tight-marker", "lb-inverted-inside-reception"] },
  keeperRelease: { actor: ["gk-distributor-draw-first-presser", "gk-distributor-short-exits-closed", "local-keeper-release-gk"] },
  keeperPosition: { actor: ["gk-stopper-screened-shot", "gk-stopper-cutback-set", "gk-area-inswing-crowd", "gk-area-outswing-handoff"] },
  recoveryCover: { actor: ["cb-cover-partner-steps", "cb-cover-corner-counter", "lw-tracker-switch-after-loss"] },
  aerialContact: { partner: ["cm-box-runner-second-phase-corner"] },
  cutbackTiming: { actor: ["st-finisher-cutback-stop", "rw-far-post-delivery-held"] },
};

export function witnessedReturnQuestion(question: Question, playerId: string, fact?: WitnessedFieldAccount): boolean {
  return Boolean(fact?.subject?.playerId === playerId && fact.vantage && fact.problemId
    && witnessedQuestions[question]?.[fact.vantage]?.includes(fact.problemId));
}
