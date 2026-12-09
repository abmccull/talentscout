"use client";

import { useEffect, useState } from "react";
import type { FieldArea } from "@/engine/fieldwork/areas";
import type { RecordedFieldPosition } from "@/engine/observation/archivedAccount";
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

const areaCaptions: Record<FieldArea, string> = {
  wide: "Wide channel · side unspecified",
  central: "Central channel",
  box: "Penalty area · end unspecified",
  byline: "Attacking byline · end unspecified",
};
const areaBands: Record<FieldArea, readonly string[]> = {
  wide: ["inset-x-0 top-0 h-[22%] border-b", "inset-x-0 bottom-0 h-[22%] border-t"],
  central: ["inset-x-0 top-1/3 h-1/3 border-y"],
  box: ["left-0 top-1/4 h-1/2 w-[14%] border", "right-0 top-1/4 h-1/2 w-[14%] border"],
  byline: ["inset-y-0 left-0 w-[4%] border-r", "inset-y-0 right-0 w-[4%] border-l"],
};

type FieldDiagramProps = { area: FieldArea; positions?: never } | { area?: never; positions: readonly RecordedFieldPosition[] };

/** Only supported zones or explicitly marked positions appear on the pitch. */
export function FieldDiagram({ area, positions }: FieldDiagramProps) {
  return <figure aria-label={area ? "Recorded pitch area" : "Recorded positions"} className="my-4 w-full max-w-sm">
    <div aria-hidden="true" className="relative mb-2 aspect-[2/1] overflow-hidden rounded border-2 border-emerald-200/70 bg-emerald-950">
      <span className="absolute inset-y-0 left-1/2 border-l border-emerald-100/60" />
      <span className="absolute left-1/2 top-1/2 aspect-square w-[18%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald-100/60" />
      <span className="absolute left-0 top-1/4 h-1/2 w-[14%] border border-l-0 border-emerald-100/70" />
      <span className="absolute right-0 top-1/4 h-1/2 w-[14%] border border-r-0 border-emerald-100/70" />
      {area && areaBands[area].map(band =>
        <span key={band} className={`absolute border-dashed border-amber-200 bg-amber-300/25 ${band}`} />
      )}
      {positions?.map(({ seconds, point }, index) =>
        <span key={seconds} style={{ left: `${point[0]}%`, top: `${point[1]}%` }}
          className="absolute flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-amber-200 text-xs font-semibold text-emerald-950">{index + 1}</span>
      )}
    </div>
    <figcaption className="text-sm text-[var(--muted-foreground)]">
      {area ? areaCaptions[area] : "Marked positions · path between marks is unknown"}
    </figcaption>
    {positions && <ol className="mt-1 list-inside list-decimal text-sm">
      {positions.map(({ seconds, point }) =>
        <li key={seconds}>{seconds}s · {Math.round(point[0])}% across, {Math.round(point[1])}% down</li>
      )}
    </ol>}
  </figure>;
}
