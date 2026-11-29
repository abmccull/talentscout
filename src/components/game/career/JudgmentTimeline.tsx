"use client";

import { useMemo, useState } from "react";
import type { GameState } from "@/engine/core/types";
import { buildJudgmentTimeline, type CareerCallOutcome } from "@/engine/career/judgmentTimeline";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

const outcomes: CareerCallOutcome[] = ["Hit", "Miss", "Passed on", "Inconclusive"];

export function JudgmentTimeline({ state, season }: { state: GameState; season?: number }) {
  const [outcome, setOutcome] = useState<CareerCallOutcome | "All">("All");
  const [limit, setLimit] = useState(5);
  const timeline = useMemo(() => buildJudgmentTimeline(state, season), [state, season]);
  const visible = timeline.filter((entry) => outcome === "All" || entry.outcome === outcome);
  if (season !== undefined && !timeline.length) return null;
  return (
    <section aria-label="Scouting judgments" className="space-y-3 border-t border-white/15 py-5">
      <h2 className="font-editorial text-2xl">How your calls held up</h2>
      {!timeline.length ? (
        <p className="text-sm text-[var(--muted-foreground)]">
          A completed career review will bring your original report back here alongside what happened to the
          player.
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm">
            Show outcomes
            <select
              className="bg-[var(--background)] p-2"
              value={outcome}
              onChange={(e) => {
                setOutcome(e.target.value as typeof outcome);
                setLimit(5);
              }}
            >
              {["All", ...outcomes].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          {visible.length === 0 && <p className="text-sm">No completed reviews for this outcome.</p>}
          <ol className="space-y-3">
            {visible.slice(0, limit).map((entry) => (
              <li key={entry.id} className="space-y-2 border-l-2 border-white/25 pl-3">
                <p className="font-semibold">
                  {entry.playerName} · {entry.outcome}
                </p>
                <p className="text-sm">
                  S{entry.receipt.season} W{entry.receipt.week} · Original call: {entry.receipt.summary}
                </p>
                <p className="text-sm">
                  S{entry.date.season} W{entry.date.week} ·{" "}
                  {entry.finding ?? entry.evidence[0] ?? "The available records do not establish a firm outcome."}
                </p>
                {entry.milestone && <p className="text-sm">{entry.milestone}</p>}
                {entry.replies.map((reply) => (
                  <p key={reply} className="text-sm">
                    {reply}
                  </p>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => useGameStore.getState().openFiledReport(entry.reportId)}
                >
                  Open original report
                </Button>
              </li>
            ))}
          </ol>
          {visible.length > limit && (
            <Button variant="outline" onClick={() => setLimit(limit + 10)}>
              Show earlier reviews
            </Button>
          )}
        </>
      )}
    </section>
  );
}
