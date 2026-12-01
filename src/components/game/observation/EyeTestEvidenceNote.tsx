import type { EyeTestMark, PlannedEyeTest } from "@/engine/core/types";
import { useState } from "react";
import { FOLLOW_UP_CONDITIONS, RETURN_MATCHES, WATCH_POSITIONS, suggestedReturnMatch, type getReturnMatchOpponents } from "@/engine/observation/eyeTestFollowUp";
import type { Activity } from "@/engine/core/types";
import { Button } from "@/components/ui/button";
import { isUnannotatedBookmark, markTime } from "@/engine/observation/frameComparison";
import type { EyeTestClip } from "@/engine/observation/eyeTestPossessions";
import { ArchivedFilmReplay } from "./ArchivedFilmReplay";
import { WATCH_QUESTIONS } from "@/engine/observation/footballCase";

const labels: Record<EyeTestMark["interpretation"], string> = {
  technicalExecution: "technical execution", decisionMaking: "choice of action",
  preReceiveDecision: "preparation before receiving", offBallMovement: "movement off the ball",
  pressureResponse: "response to pressure", physicalExecution: "physical execution",
  physicalRepeatability: "repeat physical effort", anomaly: "an unusual action", noConclusion: "insufficient evidence",
};

export function OriginalWatchRead({ plan }: { plan: PlannedEyeTest }) {
  return <div className="space-y-1 text-sm text-[var(--muted-foreground)]">
    <p>Original read · {labels[plan.originalInterpretation]}{plan.originalConfidence && ` · ${plan.originalConfidence} confidence`}</p>
    {plan.originalNote && <p>Private note · {plan.originalNote}</p>}
    {plan.hypothesis && <div><p>{WATCH_QUESTIONS[plan.hypothesis.question]}</p>
      {plan.hypothesis.prediction && <p>Your earlier prediction · {plan.hypothesis.prediction}</p>}</div>}
    {plan.tradeoff && <p>{plan.tradeoff}</p>}
  </div>;
}

export function EyeTestEvidenceNote({ mark, actor, privateNotebook = false, planTest, alternative, otherActivity, finishHere, returnOpponents, returnRequiresTravel, clip }: {
  mark: EyeTestMark; actor?: string; privateNotebook?: boolean;
  clip?: EyeTestClip;
  planTest?: (followUp: NonNullable<Activity["eyeTestFollowUp"]>) => void;
  alternative?: { label: string; open: () => void };
  otherActivity?: { label: string; open: () => void };
  finishHere?: () => void;
  returnRequiresTravel?: boolean;
  returnOpponents?: ReturnType<typeof getReturnMatchOpponents>;
}) {
  const [condition, setCondition] = useState<keyof typeof FOLLOW_UP_CONDITIONS>("open");
  const [chosenMatch, setMatch] = useState<keyof typeof RETURN_MATCHES>();
  const [viewpoint, setViewpoint] = useState<keyof typeof WATCH_POSITIONS>("touchline");
  const match = chosenMatch ?? (condition === "open" && mark.hypothesis?.question === "receivingSpace" ? "smallSided" : suggestedReturnMatch(condition));
  return <div className="space-y-1 border-l-2 border-[var(--border)] pl-3 text-sm" data-testid="witnessed-frame">
    <p className="font-semibold">{actor && actor + " · "}Passage {mark.phaseIndex + 1}, {markTime(mark)}s</p>
    <details><summary className="w-fit cursor-pointer py-2">Recorded account</summary><p>{mark.description}</p></details>
    {clip && <ArchivedFilmReplay clip={clip} mark={mark} />}
    {!isUnannotatedBookmark(mark) && <p className="text-[var(--muted-foreground)]">Your original read · {labels[mark.interpretation]} · {mark.confidence} confidence</p>}
    {mark.nextTest && <p>Next watch · {mark.nextTest}</p>}
    {privateNotebook && mark.note && <p className="italic">Private note · {mark.note}</p>}
    {privateNotebook && mark.hypothesis && <p>{WATCH_QUESTIONS[mark.hypothesis.question]}
      {mark.hypothesis.prediction && <span className="block">Private prediction · {mark.hypothesis.prediction}</span>}</p>}
    {privateNotebook && mark.comparedPrediction && <p>Your return watch · {{
      held: "Stood by the earlier read", changed: "Changed the earlier read", uncertain: "Left the question open",
    }[mark.comparedPrediction]}</p>}
    {planTest && <div className="mt-2 space-y-2">
      <details>
        <summary className="w-fit cursor-pointer py-2 text-sm">Choose match or viewing angle</summary>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1">On the next watch
            <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
              value={condition} onChange={event => setCondition(event.target.value as keyof typeof FOLLOW_UP_CONDITIONS)}>
              {Object.entries(FOLLOW_UP_CONDITIONS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1">Return match
            <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
              value={match} onChange={event => setMatch(event.target.value as keyof typeof RETURN_MATCHES)}>
              {(Object.keys(RETURN_MATCHES) as Array<keyof typeof RETURN_MATCHES>).map(id => (
                <option key={id} value={id}>{RETURN_MATCHES[id]}{returnOpponents?.[id] ? " · " + returnOpponents[id].name : ""}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">Viewing position
            <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
              value={viewpoint} onChange={event => setViewpoint(event.target.value as keyof typeof WATCH_POSITIONS)}>
              {Object.entries(WATCH_POSITIONS).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{match === "smallSided"
          ? "Less space gives opponents more chances to close down the ball."
          : "A wider pitch gives runners more room to pull defenders out of position."}</p>
      </details>
      <div role="group" aria-label="Next appointment" className="space-y-2">
        <p className="text-sm text-[var(--muted-foreground)]">Return visit · 1 planner day · 2 passages</p>
        <Button variant="outline" disabled={returnRequiresTravel} onClick={() => planTest({ condition, match, viewpoint, markId: mark.id })}>Plan this test</Button>
        {returnRequiresTravel && <p>Travel to the player’s current country before booking a return.</p>}
        {(alternative || otherActivity || finishHere) && <div className="space-y-1">
          <p className="text-sm text-[var(--muted-foreground)]">Another use of that day · each booking takes one day. Finish here to leave it open.</p>
          <div className="flex flex-wrap gap-2">
            {alternative && <Button variant="outline" onClick={alternative.open}>{alternative.label}</Button>}
            {otherActivity && <Button variant="outline" onClick={otherActivity.open}>{otherActivity.label}</Button>}
            {finishHere && <Button variant="outline" onClick={finishHere}>Finish here</Button>}
          </div>
        </div>}
      </div>
    </div>}
  </div>;
}
