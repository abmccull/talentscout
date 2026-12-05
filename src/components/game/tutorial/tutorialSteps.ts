import { TUTORIAL_FLOWS } from "./tutorialFlow";
import { stepPresentation } from "./tutorialPresentation";

export interface TutorialStep {
  /** Unique identifier for this step within its sequence. */
  id: string;

  /** The GameScreen on which this step is shown. */
  screen: string;

  /**
   * The value of the `data-tutorial-id` attribute on the target DOM element.
   * The overlay will spotlight whichever element carries this attribute.
   */
  targetSelector: string;

  /** Short heading shown in the popup card. */
  title: string;

  /** Explanatory body text shown beneath the title. */
  description: string;

  /**
   * Which side of the target element the popup card should appear on.
   * The overlay will adjust if the card would overflow the viewport.
   */
  position: "top" | "bottom" | "left" | "right";

  /**
   * Optional: a condition label used by the game engine to auto-advance
   * past this step (e.g. "activityScheduled", "youthActivityScheduled").
   */
  nextStep?: string;
}

export interface TutorialSequence {
  /** Matches the TutorialSequenceId type in tutorialStore.ts. */
  id: string;

  /** Human-readable name (used for debugging / admin tooling). */
  name: string;

  steps: TutorialStep[];
}

/** The mentor UI resolves copy only when it needs the complete sequence. */
export const TUTORIAL_SEQUENCES: TutorialSequence[] = TUTORIAL_FLOWS.map((flow) => ({
  ...flow,
  steps: flow.steps.map((step) => ({ ...step, ...stepPresentation[step.id] })),
}));

const sequencesById = new Map(TUTORIAL_SEQUENCES.map((sequence) => [sequence.id, sequence]));

export function getSequenceById(id: string): TutorialSequence | undefined {
  return sequencesById.get(id);
}
