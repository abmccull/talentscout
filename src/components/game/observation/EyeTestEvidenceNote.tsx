import type { EyeTestMark } from "@/engine/core/types";
import { useState } from "react";
import { FOLLOW_UP_CONDITIONS } from "@/engine/observation/eyeTestFollowUp";
import type { Activity } from "@/engine/core/types";
import { Button } from "@/components/ui/button";

const labels: Record<EyeTestMark["interpretation"], string> = {
  technicalExecution: "technical execution", decisionMaking: "choice of action",
  preReceiveDecision: "preparation before receiving", offBallMovement: "movement off the ball",
  pressureResponse: "response to pressure", physicalExecution: "physical execution",
  physicalRepeatability: "repeat physical effort", anomaly: "an unusual action", noConclusion: "insufficient evidence",
};

export function EyeTestEvidenceNote({ mark, actor, privateNotebook = false, planTest }: {
  mark: EyeTestMark; actor?: string; privateNotebook?: boolean;
  planTest?: (followUp: NonNullable<Activity["eyeTestFollowUp"]>) => void;
}) {
  const [condition, setCondition] = useState<keyof typeof FOLLOW_UP_CONDITIONS>("open");
  return <div className="space-y-1 border-l-2 border-[var(--border)] pl-3 text-sm" data-testid="witnessed-frame">
    <p className="font-semibold">{actor && actor + " · "}Passage {mark.phaseIndex + 1}, {mark.frameIndex * 2}s</p>
    <p>{mark.description}</p>
    <p className="text-[var(--muted-foreground)]">Your original read · {labels[mark.interpretation]} · {mark.confidence} confidence</p>
    {mark.nextTest && <p>Next watch · {mark.nextTest}</p>}
    {privateNotebook && mark.note && <p className="italic">Private note · {mark.note}</p>}
    {planTest && <div className="mt-2 flex flex-wrap items-end gap-2">
      <label className="text-sm">On the next watch
        <select className="ml-2 min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
          value={condition} onChange={event => setCondition(event.target.value as keyof typeof FOLLOW_UP_CONDITIONS)}>
          {Object.entries(FOLLOW_UP_CONDITIONS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <Button variant="outline" onClick={() => planTest({ condition, markId: mark.id })}>Plan this test</Button>
    </div>}
  </div>;
}
