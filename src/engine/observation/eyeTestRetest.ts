import type { Activity, EyeTestFollowUpReview, EyeTestMark, GameState, PlannedEyeTest } from "../core/types";
import { findEyeTestSourceMark, getReturnMatchOpponents, suggestedReturnMatch, validReturnWatch } from "./eyeTestFollowUp";
import type { ObservationSession } from "./types";
import { isUnannotatedBookmark } from "./frameComparison";
import { witnessedFact } from "../fieldwork/account";
import { witnessedReturnQuestion } from "../fieldwork/returnQuestion";
import { sawWatchQuestion } from "./footballCase";

export function plannedEyeTest(state: GameState, activity: Activity, playerId: string): PlannedEyeTest | undefined {
  const booking = activity.eyeTestFollowUp;
  if (activity.type !== "followUpSession" || !booking || !validReturnWatch(booking)) return;
  const source = findEyeTestSourceMark(state, playerId, booking.markId);
  if (!source || source.mark.contextual) return;
  const match = booking.match ?? suggestedReturnMatch(booking.condition);
  const opponent = activity.returnOpponent ?? getReturnMatchOpponents(state, playerId, booking.markId)[match];
  const repeatVisit = Object.values(state.reflectionJournal ?? {}).some(entry => entry.eyeTestFollowUp?.playerId === playerId);
  return {
    markId: source.mark.id, playerId, condition: booking.condition, question: source.mark.nextTest,
    match, opponent, viewpoint: booking.viewpoint ?? "touchline",
    originalSource: source.entry.fieldAccounts?.find(f=>f.factId===source.mark.factId)?.sourceId ?? source.entry.watchSourceId ?? "session:" + source.entry.sessionId,
    originalInterpretation: source.mark.interpretation, originalReaction: source.mark.reaction,
    originalConfidence: source.mark.confidence, originalNote: source.mark.note,
    ...(source.mark.hypothesis && { hypothesis: { ...source.mark.hypothesis } }),
    ...(repeatVisit && { repeatVisit: true }),
    tradeoff: activity.returnAlternative
      ? "You spent one planner day on this return. Your other option that day was “" + activity.returnAlternative.description + "”."
      : "You spent one planner day on this return.",
  };
}

export function reviewEyeTestFollowUp(session: ObservationSession): EyeTestFollowUpReview | undefined {
  const plan = session.eyeTestFollowUp;
  if (!plan) return;
  const untested: EyeTestFollowUpReview = { ...plan, outcome: "untested", markIds: [] };
  if (!session.fieldAccount && plan.originalSource === (session.watchSourceId ?? "session:" + session.id)) return untested;
  const question = plan.hypothesis?.question;
  const playerMarks = (session.eyeTestMarks ?? []).filter(mark => !mark.contextual && mark.playerId === plan.playerId
    && !isUnannotatedBookmark(mark)
    && (witnessedFact(session, mark.factId)?.sourceId ?? session.watchSourceId) !== plan.originalSource
    && (!question || (session.fieldAccount
      ? witnessedReturnQuestion(question, plan.playerId, witnessedFact(session, mark.factId))
      : sawWatchQuestion(question, session.recordedFilm?.[mark.phaseIndex], mark))));
  let matching: EyeTestMark[];
  switch (plan.condition) {
    case "underPressure": matching = playerMarks.filter((mark) => mark.supported.includes("pressureResponse")); break;
    case "withoutBall": matching = playerMarks.filter((mark) => mark.supported.includes("offBallMovement")); break;
    case "repeatEffort":
      matching = playerMarks.filter((mark) => mark.supported.includes("physicalExecution"));
      if (new Set(matching.map((mark) => mark.phaseIndex)).size < 2) return untested;
      break;
    case "open": matching = playerMarks; break;
    default: return untested;
  }
  const latest = matching.at(-1);
  if (!latest) return untested;
  if (question) {
    const read = latest.comparedPrediction;
    const outcome = read === "held" ? "retained" : read === "changed" ? "revised" : "withheld";
    return { ...plan, outcome, markIds: matching.map(mark => mark.id) };
  }
  const outcome = latest.interpretation === "noConclusion" || !latest.supported.includes(latest.interpretation)
    ? "withheld"
    : latest.interpretation !== plan.originalInterpretation || latest.reaction !== plan.originalReaction ? "revised" : "retained";
  return { ...plan, outcome, markIds: matching.map((mark) => mark.id) };
}

export const FOLLOW_UP_REVIEW_LABELS: Record<EyeTestFollowUpReview["outcome"], string> = {
  untested: "You left the condition untested.",
  retained: "Your recorded read held on this visit.",
  revised: "Your recorded read changed on this visit.",
  withheld: "You saw the condition and left your conclusion open.",
};
