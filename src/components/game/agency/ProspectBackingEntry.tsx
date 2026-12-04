"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import type { GameState } from "@/engine/core/types";

const List = dynamic(() => import("./ProspectBackingCase").then(module => module.ProspectBackingList));
const Case = dynamic(() => import("./ProspectBackingCase").then(module => module.ProspectBackingCase));
const Deadline = dynamic(() => import("./BackingReserveDeadline").then(module => module.BackingReserveDeadline));

export function ReserveDeadlineEntry({ state }: { state: GameState }) {
  const [file, open] = useState<{ id: string; season: number; week: number }>();
  const reviewing = file?.week === state.currentWeek && file.season === state.currentSeason ? file.id : undefined;
  if (!reviewing && !Object.values(state.prospectBacking ?? {}).some(item =>
    item.status === "investigating" && item.reserve && !item.reserve.ready)) return null;
  return <Deadline state={state} reviewing={reviewing} review={id => open(id ? { id, season: state.currentSeason, week: state.currentWeek } : undefined)} />;
}

export function ProspectBackingEntry({ state, playerId }: { state: GameState; playerId?: string }) {
  // Import the workflow only when this career has a saved case or a possible original trial.
  if (!Object.values(state.prospectBacking ?? {}).some(row => !playerId || row.playerId === playerId)
    && !Object.values(state.seniorIntroductions ?? {}).some(intro => intro.vacancyTrial && intro.status === "declined" && (!playerId || intro.playerId === playerId))) return null;
  return <List state={state} playerId={playerId} />;
}

export function ProspectBackingReceipt({ id }: { id: string }) {
  return <Case caseId={id} />;
}
