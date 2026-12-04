"use client";

import { useMemo, useState } from "react";
import type { TrialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import { playEyeTestClip } from "@/engine/observation/eyeTestPossessions";
import { ArchivedFilmReplay, StudyFilmPlayer } from "../observation/ArchivedFilmReplay";

export function TrialEvidenceReplay({ source }: { source: TrialComparisonEvidence }) {
  const [open, toggle] = useState(false);
  const film = useMemo(() => open && source.clip ? playEyeTestClip(source.clip) : undefined, [open, source.clip]);
  if (!source.clip) return null;
  return <div>
    {source.mark && <ArchivedFilmReplay clip={source.clip} mark={source.mark} />}
    <details onToggle={e => toggle(e.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer py-3 underline">Watch the whole passage</summary>
      {film && <StudyFilmPlayer film={film} />}
    </details>
  </div>;
}
