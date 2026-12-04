"use client";

import dynamic from "next/dynamic";
import type { GameState } from "@/engine/core/types";

const List = dynamic(() => import("./ProspectBackingCase").then(module => module.ProspectBackingList));
const Case = dynamic(() => import("./ProspectBackingCase").then(module => module.ProspectBackingCase));

export function ProspectBackingEntry({ state, playerId }: { state: GameState; playerId?: string }) {
  // Import the workflow only when this career has a saved case or a possible original trial.
  if (!Object.values(state.prospectBacking ?? {}).some(row => !playerId || row.playerId === playerId)
    && !Object.values(state.seniorIntroductions ?? {}).some(intro => intro.vacancyTrial && intro.status === "declined" && (!playerId || intro.playerId === playerId))) return null;
  return <List state={state} playerId={playerId} />;
}

export function ProspectBackingReceipt({ id }: { id: string }) {
  return <Case caseId={id} />;
}
