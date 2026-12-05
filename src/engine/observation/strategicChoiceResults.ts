import type { ObservationSession, StrategicChoice, StrategicChoiceImpact, StrategicChoiceResolution } from "./types";

/**
 * Every outcome profile offers a different benefit/cost curve. None strictly
 * dominates another across insight, fatigue, and completed-session quality.
 */
export const QUICK_CHOICE_IMPACTS: Record<
  StrategicChoice["outcomeType"],
  StrategicChoiceImpact
> = {
  priority: { insightPoints: 5, fatigueDelta: 2, qualityModifier: 0 },
  technique: { insightPoints: 3, fatigueDelta: 1, qualityModifier: 2 },
  network: { insightPoints: 2, fatigueDelta: 0, qualityModifier: 1 },
  territory: { insightPoints: 4, fatigueDelta: 1, qualityModifier: 0 },
};

const MAX_CHOICE_INSIGHT = 6;
const MAX_CHOICE_FATIGUE = 3;
const MAX_CHOICE_QUALITY = 3;
/**
 * Clamps authored or legacy impacts so malformed state cannot create runaway
 * rewards or fatigue.
 */
export function sanitizeChoiceImpact(impact: StrategicChoiceImpact): StrategicChoiceImpact {
  const boundedInteger = (value: number, maximum: number) =>
    Number.isFinite(value)
      ? Math.max(0, Math.min(maximum, Math.round(value)))
      : 0;
  return {
    insightPoints: boundedInteger(impact.insightPoints, MAX_CHOICE_INSIGHT),
    fatigueDelta: boundedInteger(impact.fatigueDelta, MAX_CHOICE_FATIGUE),
    qualityModifier: boundedInteger(impact.qualityModifier, MAX_CHOICE_QUALITY),
  };
}

export function normalizeLegacyChoice(choice: StrategicChoice): StrategicChoice {
  const legacyChoice = choice as StrategicChoice & { impact?: StrategicChoiceImpact };
  return {
    ...choice,
    impact: sanitizeChoiceImpact(
      legacyChoice.impact ?? QUICK_CHOICE_IMPACTS[choice.outcomeType],
    ),
  };
}

export function buildChoiceResolution(
  phaseIndex: number,
  choice: StrategicChoice,
): StrategicChoiceResolution {
  return {
    phaseIndex,
    choiceId: choice.id,
    choiceText: choice.text,
    outcomeType: choice.outcomeType,
    insightPointsAwarded: choice.impact.insightPoints,
    fatigueDelta: choice.impact.fatigueDelta,
    qualityModifier: choice.impact.qualityModifier,
  };
}

/** Returns immutable strategic-choice snapshots in phase order. */
export function getStrategicChoiceResolutions(
  session: ObservationSession,
): StrategicChoiceResolution[] {
  if (session.mode !== "quickInteraction") return [];

  return session.phases.flatMap((phase) => {
    if (phase.choiceResolution) return [phase.choiceResolution];
    if (!phase.selectedChoiceId) return [];
    const selected = phase.choices?.find((choice) => choice.id === phase.selectedChoiceId);
    return selected ? [buildChoiceResolution(phase.index, normalizeLegacyChoice(selected))] : [];
  });
}
