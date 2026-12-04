import { expect } from "vitest";
import type { Fixture, GameState } from "@/engine/core/types";
import { seniorIntroductionQuotes, seniorIntroductionRecipients } from "@/engine/reports/seniorIntroductions";
import { useGameStore } from "@/stores/gameStore";

export interface CaseTrace {
  id: string; playerId: string; playerName: string; clubId: string; originalClub: string; reason: string; opened: number;
  attempts: { week: number; action: string; destinations?: string[]; ordinary?: string[]; chosenClub?: string; cost?: number; detail?: string; source?: string }[];
  watch?: { week: number; fixture: string; seen: boolean; source?: string };
  receiptId?: string; closed?: string; firstExposed?: string[];
}

export interface CaseVisit { fixture: Fixture; playerId: string; booked?: boolean }
export const game = () => useGameStore.getState().gameState!;
export const store = useGameStore.getState;

export function alternativeRecipients(state: GameState, c: CaseTrace) {
  return seniorIntroductionRecipients(state, c.playerId).filter(r => r.club.id !== c.clubId);
}

export async function controlDecision(c: CaseTrace, fixtures: Fixture[]): Promise<CaseVisit | undefined> {
  const state = game(), week = state.currentWeek;
  store().selectPlayer(c.playerId);
  store().setScreen("playerProfile");
  const options = alternativeRecipients(state,c);
  const destinations = options.map(r => r.club.id);
  c.firstExposed ??= destinations;
  // Exactly the default guaranteed choice available through the normal player-profile panel.
  for (const option of options.slice(0,2)) {
    const quote = seniorIntroductionQuotes(state, option).find(q => q.choice === "guaranteed");
    if (!quote) continue;
    const before = state.finances!.balance;
    store().sendSeniorIntroduction(c.playerId, option.club.id, quote.choice, quote.id);
    const receipt = game().seniorIntroductions?.[option.introduction.id];
    if (!receipt) continue;
    expect(game().finances!.balance).toBe(before);
    c.receiptId = receipt.id;
    c.closed = "profile introduction sent";
    c.attempts.push({ week, action: "profile introduction", destinations, chosenClub: option.club.id, source: receipt.source.id });
    return;
  }
  const club = state.players[c.playerId]?.clubId;
  const fixture = !c.watch && fixtures.find(f => f.homeClubId === club || f.awayClubId === club);
  if (fixture) {
    c.attempts.push({ week, action: "revisit for a fresh profile reading", destinations });
    return { fixture, playerId: c.playerId };
  }
  c.attempts.push({ week, action: "waiting for an eligible profile recipient", destinations });
}
