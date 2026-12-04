"use client";

import { useEffect, useState } from "react";
import { openingFieldArea, fieldAreaLabels } from "@/engine/fieldwork/areas";
const PREF = "talentscout.fieldwork.diagram.v1";

export function useFieldDiagram(): [boolean, (enabled: boolean) => void] {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try { setVisible(window.localStorage.getItem(PREF) === "1"); } catch { /* Guest storage is optional. */ }
  }, []);
  return [visible, enabled => {
    setVisible(enabled);
    try { window.localStorage.setItem(PREF, enabled ? "1" : "0"); } catch { /* The setting still works during this visit. */ }
  }];
}

/** Pitch bands show the recorded opening area. No invented player dots, distances or motion. */
export function FieldDiagram({ subject, others, problemId }: { subject: string; others: readonly string[]; problemId?: string }) {
  const area = openingFieldArea(problemId);
  const band = "absolute border-dashed border-amber-200 bg-amber-300/25";
  return <figure aria-label="Players involved" className="my-4 border-y border-[var(--border)] py-4">
    {area && <div aria-hidden="true" className="relative mb-2 aspect-[2/1] w-full max-w-xs overflow-hidden rounded-sm border-2 border-emerald-200/70 bg-emerald-950">
      <span className="absolute inset-y-0 left-1/2 border-l border-emerald-100/60" />
      <span className="absolute left-1/2 top-1/2 aspect-square w-[18%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald-100/60" />
      <span className="absolute left-0 top-1/4 h-1/2 w-[14%] border border-l-0 border-emerald-100/70" />
      <span className="absolute right-0 top-1/4 h-1/2 w-[14%] border border-r-0 border-emerald-100/70" />
      {area === "wide" && <><span className={band+" inset-x-0 top-0 h-[22%] border-b"} /><span className={band+" inset-x-0 bottom-0 h-[22%] border-t"} /></>}
      {area === "central" && <span className={band+" inset-x-0 top-1/3 h-1/3 border-y"} />}
      {area === "box" && <span className={band+" right-0 top-1/4 h-1/2 w-[14%] border"} />}
      {area === "byline" && <span className={band+" inset-y-0 right-0 w-[4%] border-l"} />}
    </div>}
    <figcaption className="mb-2 text-sm text-[var(--muted-foreground)]">{area === "wide" ? "Wide channel · side unspecified" : area ? fieldAreaLabels[area] : "Players involved in this passage"}</figcaption>
    <div className="flex flex-wrap items-center gap-3" aria-hidden="true">
      <span className="border-l-2 border-[var(--primary)] pl-3 font-semibold">{subject}</span>
      <span className="text-[var(--muted-foreground)]">—</span>
      <div className="space-y-1">{others.map(person => <p key={person} className="border-l border-[var(--border)] pl-3">{person}</p>)}</div>
    </div>
  </figure>;
}
