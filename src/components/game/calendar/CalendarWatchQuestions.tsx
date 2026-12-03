"use client";

import type { GameState } from "@/engine/core/types";
import { FOLLOW_UP_QUESTIONS } from "@/engine/observation/watchQuestionDefinitions";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";

export function CalendarWatchQuestions({ state }: { state: GameState }) {
  const questions = Object.entries(state.followUpQuestions ?? {});
  if (!questions.length) return null;
  return <details className="border-b border-[var(--border)] text-sm">
    <summary className="cursor-pointer py-3 font-medium">Follow-up watches · {questions.length}</summary>
    <ul className="mb-3 space-y-2">{questions.map(([id, row]) => <li key={id}>
      <button type="button" className="min-h-10 text-left underline" onClick={() => {
        const store = useGameStore.getState();
        store.selectPlayer(id);
        store.setScreen("playerProfile");
      }}>{resolvePlayerDisplayName(state,id)}</button> · {FOLLOW_UP_QUESTIONS[row.question]}
      {row.latest && <p className="text-quiet">{row.latest.observer} · S{row.latest.season} W{row.latest.week}. {row.latest.detail}</p>}
    </li>)}</ul>
  </details>;
}
