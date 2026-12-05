"use client";

import { useMemo } from "react";
import type { GameState, Position, ScoutReport } from "@/engine/core/types";
import { trialComparisonEvidence, type TrialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import { vacancyBrief } from "@/engine/observation/trialRoleQuestions";

export const trialSourceNames = { mark: "Marked passage", watch: "Field observation", matchFilm: "Match film", colleague: "Colleague’s report", return: "Return visit" };

export function CaseSummary({ sources, position, name }: { sources: TrialComparisonEvidence[]; position: Position; name: string }) {
  const returned = sources.find(s => s.kind === "return" && s.roleReading);
  const example = returned ?? sources.find(s => s.roleReading);
  const staff = sources.find(s => s.kind === "colleague");
  const context = !example && sources.find(s => s.kind !== "colleague");
  function source(s: TrialComparisonEvidence) {
    return <p>{trialSourceNames[s.kind]} · {s.observer} · S{s.season} W{s.week}. {s.detail}</p>;
  }
  return <div className="my-2 space-y-1 text-sm">
    <p className="font-semibold">Can {name} {vacancyBrief[position].request}?</p>
    {example && source(example)}
    {!returned && <p>{example ? "Still to see · Can the player repeat it against a different opponent?"
      : "Missing evidence · Your sources have no recorded example of this situation for " + name + "."}</p>}
    {staff && staff !== example && <div><p className="font-medium">Colleague’s view</p>{source(staff)}</div>}
    {context && <details><summary className="cursor-pointer py-2">Other evidence on file</summary>{source(context)}</details>}
  </div>;
}

export function TrialRoleCase({ state, playerId, position, name, report }: {
  state: GameState; playerId: string; position: Position; name: string; report?: ScoutReport;
}) {
  const sources = useMemo(() => trialComparisonEvidence(state, playerId, position, report), [state, playerId, position, report]);
  return <CaseSummary sources={sources} position={position} name={name} />;
}
