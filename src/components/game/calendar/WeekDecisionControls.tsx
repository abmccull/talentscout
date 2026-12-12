"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/stores/gameStore";
import { canMarkPersonalVisit, nextWeekDecision } from "@/engine/core/weekDecisions";
import type { Activity } from "@/engine/core/types";

export function PersonalVisitToggle({ activity, day }: { activity: Activity; day: number }) {
  const setPersonalVisit = useGameStore(s => s.setPersonalVisit);
  const unavailable = useGameStore(s => Boolean(s.weekSimulation || s.isAdvancingWeek));
  if (!canMarkPersonalVisit(activity)) return null;
  return <label className="inline-flex min-h-11 items-center gap-2 text-sm">
    <input type="checkbox" checked={Boolean(activity.attendPersonally)} disabled={unavailable}
      onChange={e => setPersonalVisit(day, e.target.checked)} />Stop for this visit
  </label>;
}

export function ContinueDecisionButton({ className = "" }: { className?: string } = {}) {
  const advance = useGameStore(s => s.continueToNextDecision);
  const disabled = useGameStore(s => Boolean(s.isAdvancingWeek || s.weeklyTransactionError || s.activeSession));
  return <Button type="button" variant="outline" className={`min-h-11 max-w-full whitespace-normal [overflow-wrap:anywhere] ${className}`.trim()} disabled={disabled}
    onClick={() => void advance()}>Continue to next decision</Button>;
}

export function WeekDecisionPrompt({ watch, chooseAudience }: { watch?: () => void; chooseAudience?: (day: number) => void }) {
  const state = useGameStore(s => s.gameState);
  const simulation = useGameStore(s => s.weekSimulation);
  const day = simulation?.currentDay ?? state?.schedule.decisionProgress?.day ?? 0;
  const saved = state?.schedule.decisionProgress;
  const pending = saved?.pauseId && state ? nextWeekDecision(state, day, simulation?.dayResults[day]) : undefined;
  const choice = pending && pending.id === saved?.pauseId ? pending : undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  const decisionId = choice?.id;
  useEffect(() => { if (decisionId) heading.current?.focus(); }, [decisionId]);
  if (!choice || choice.kind === "touchline") return null;
  const review = () => {
    const store = useGameStore.getState();
    switch (choice.kind) {
      case "watch": if (watch) watch(); else void store.continueToNextDecision(); break;
      case "pitch": if (chooseAudience && choice.day !== undefined) chooseAudience(choice.day); else store.setScreen("calendar"); break;
      case "commission": case "coverage": store.openCareerClientWork(choice.target); break;
      case "job": store.setScreen("career"); break;
      case "family": store.setScreen("youthScouting"); break;
      case "inbox": store.setScreen("inbox"); break;
      case "seasonal": store.setScreen("dashboard"); break;
    }
  };
  return <section aria-label="Decision to make" className="mb-2 border-l-2 border-[var(--primary)] bg-[var(--surface)] px-3 py-2">
    <h2 tabIndex={-1} ref={heading} className="font-editorial text-lg">{choice.title}</h2>
    <p className="text-sm">{choice.detail}</p>
    {day > 0 && <p className="text-xs text-[var(--muted-foreground)]">{day} earlier {day === 1 ? "day" : "days"} completed this week.</p>}
    <div className="mt-1 flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="min-h-11" onClick={review}>
        {{ watch: "Attend this visit", pitch: "Review recipient", family: "Review family offers", job: "Review contract", inbox: "Open inbox", commission: "Review client assessment", coverage: "Review coverage", seasonal: "Review seasonal decision" }[choice.kind]}
      </Button>
      <Button type="button" variant="ghost" className="min-h-11" onClick={() => useGameStore.getState().deferWeekDecision(choice.id)}>
        {choice.kind === "watch" ? "Use standing instructions" : "Leave for this week"}
      </Button>
    </div>
  </section>;
}
