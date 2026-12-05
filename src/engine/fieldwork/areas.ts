/** Zones are admitted only when the written opening places the play there.
 * These keys and meanings also apply to archived v1 accounts. */
export const fieldAreaLabels = {
  wide: "Wide channels",
  central: "Central channel",
  box: "Penalty area",
  byline: "Attacking byline",
} as const;
export type FieldArea = keyof typeof fieldAreaLabels;
export function isFieldArea(value: unknown): value is FieldArea {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(fieldAreaLabels, value);
}

const openingAreas: Readonly<Partial<Record<string, FieldArea>>> = {
  "rw-outlet-first-touch-down-line": "wide",
  "rb-back-post-flight-over-line": "wide", "rb-back-post-second-runner": "byline",
  "gk-area-outswing-handoff": "box", "st-finisher-near-post-separation": "box",
  "cdm-screen-ten-drops": "wide", "rb-underlap-inside-run": "wide", "lb-back-post-runner-at-cross": "wide",
  "lw-dribbler-second-defender": "wide", "lw-tracker-tracking-overlap": "wide", "st-finisher-cutback-stop": "wide",
  "rb-underlap-occupied-inside": "central", "lw-inside-overlap-or-inside": "central",
  "futsal-flank-trap": "wide", "futsal-centre-exchange": "central",
  "local-wide-recovery": "wide", "local-centre-bounce": "central",
  "gk-stopper-screened-shot": "box", "gk-stopper-cutback-set": "byline",
  "cb-outside-three-wingback-stranded": "wide", "lb-overlap-occupied-width": "wide",
  "rb-presser-slow-wide-pass": "wide", "rb-presser-third-player": "wide", "rb-dueller-delay-carrier": "wide",
  "cdm-screen-wide-decoy": "wide", "cm-box-runner-runner-ahead": "central",
  "cam-box-runner-early-cross": "wide", "cam-channel-outside-centre-back": "wide",
  "lw-dribbler-square-fullback": "wide", "rw-outlet-forward-checks": "wide", "rw-far-post-blind-side": "byline",
};

export function openingFieldArea(problemId?: string): FieldArea | undefined {
  if (!problemId) return undefined;
  const key = /^(?:futsal|local)-/.test(problemId) ? problemId.replace(/-(?:gk|cb|lb|rb|cdm|cm|cam|lw|rw|st)$/, "") : problemId;
  return openingAreas[key];
}
