"use client";

import { useEffect, useRef } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useGameStore } from "@/stores/gameStore";
import { useTutorialStore } from "@/stores/tutorialStore";
import { GUIDED_MILESTONES, getCompletedCount, getTotalCount } from "./guidedSession";

/** The player can inspect progress without opening another mentor prompt. */
export function GuidedChecklist() {
  const active = useTutorialStore((state) => state.guidedSessionActive);
  const milestones = useTutorialStore((state) => state.guidedMilestones);
  const currentTask = useTutorialStore((state) => state.currentGuidedTask);
  const skip = useTutorialStore((state) => state.skipGuidedSession);
  const screen = useGameStore((state) => state.currentScreen);
  const details = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (details.current && (screen === "match" || screen === "observation" || screen === "openingDiscovery")) {
      details.current.open = false;
    }
  }, [screen]);

  if (!active || !currentTask) return null;
  return (
    <details
      ref={details}
      className="group relative w-fit text-sm text-[var(--foreground)]"
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.stopPropagation();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded px-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--ring)]">
        First week <span className="tabular-nums">{getCompletedCount(milestones)}/{getTotalCount()}</span>
        <ChevronDown size={14} aria-hidden="true" className="group-open:rotate-180" />
      </summary>
      <section aria-label="First week checklist" className="absolute right-0 top-full z-40 max-h-[65dvh] w-64 max-w-[90vw] overflow-y-auto rounded border border-[var(--border)] bg-[var(--background)] p-3 shadow-lg">
        <ol className="space-y-2">
          {GUIDED_MILESTONES.map(({ id, title }) => (
            <li key={id} aria-current={id === currentTask ? "step" : undefined} className="flex items-start gap-2 text-xs leading-5">
              {milestones[id] ? <><Check size={16} aria-hidden="true" /><span className="sr-only">Complete</span></> : <span className="w-4 shrink-0" />}
              <span className={id === currentTask ? "font-semibold" : "text-[var(--muted-foreground)]"}>{title}</span>
            </li>
          ))}
        </ol>
        <button className="mt-2 min-h-11 text-xs underline" onClick={skip}>End first-week guidance</button>
      </section>
    </details>
  );
}
