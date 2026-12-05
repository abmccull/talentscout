"use client";

import type { TrialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import { ArchivedFilmReplay } from "../observation/ArchivedFilmReplay";

export function TrialEvidenceReplay({ source }: { source: TrialComparisonEvidence }) {
  if (source.mark) return <ArchivedFilmReplay clip={source.clip} mark={source.mark} />;
  if (!source.clip) return null;
  return <details><summary className="min-h-11 cursor-pointer py-3 underline">Read source account</summary>
    <p>{source.detail}</p>
    <p className="text-sm text-[var(--muted-foreground)]">{source.observer} · Season {source.season}, week {source.week}</p>
  </details>;
}
