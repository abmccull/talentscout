import { expect } from "vitest";
import type { GameState } from "@/engine/core/types";
import type { SeniorScoutingCall } from "@/engine/core/types/seniorIntroduction";
import { activeTrialVacancies } from "@/engine/finance/trialComparisons";
import { trialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import { trialEnquiryReceipts } from "@/engine/finance/trialEnquiries";
import { vacancyBrief } from "@/engine/finance/seniorVacancy";
import { useGameStore } from "@/stores/gameStore";

export type EnquiryPolicy = "director-first" | "player-first";
export interface NotebookEntry {
  playerId: string;
  playerName: string;
  sourceId: string;
  football?: string;
  positive: boolean;
}
const store = useGameStore.getState;
const state = () => store().gameState!;

/** The policy can consult its own notes and the names on the live vacancy screen. */
function notebook<T extends NotebookEntry>(call: SeniorScoutingCall, pool: T[]) {
  const desk = activeTrialVacancies(state()).find(d => d.id === call.id);
  const allowed = new Set(desk?.candidates.map(p => p.id));
  const seen = new Set<string>();
  return pool.filter(watch => {
    if (seen.has(watch.playerId) || !allowed.has(watch.playerId) || watch.playerId === call.playerId ||
        !watch.positive || !watch.football) return false;
    seen.add(watch.playerId);
    return true;
  });
}

function contraryRead(callId: string, playerId: string) {
  return trialEnquiryReceipts(state(), callId, playerId).find(r => r.signal === "concern");
}

function hasRoleEvidence(state: GameState, call: SeniorScoutingCall, row: NotebookEntry) {
  const watch = state.observations[row.sourceId], skill = vacancyBrief[call.position].skill;
  return !!watch && (watch.flaggedMoments.some(m => m.attribute === skill && m.positive)
    || watch.attributeReadings.some(r => r.attribute === skill && r.perceivedValue >= 12));
}

export function shortlistAfterEnquiry<T extends NotebookEntry>(call: SeniorScoutingCall, pool: T[]) {
  const candidates = notebook(call, pool);
  const concerns = candidates.filter(w => contraryRead(call.id, w.playerId));
  const remaining = candidates.filter(w => !contraryRead(call.id, w.playerId));
  if (concerns.length) remaining.sort((a, b) =>
    Number(hasRoleEvidence(state(), call, b)) - Number(hasRoleEvidence(state(), call, a)));
  return { original: candidates[0], concerns, remaining };
}

export async function enquireAtVacancy<T extends NotebookEntry>(call: SeniorScoutingCall, pool: T[], policy: EnquiryPolicy) {
  const candidates = shortlistAfterEnquiry(call, pool).remaining;
  const subject = candidates[0];
  if (!subject || trialEnquiryReceipts(state(), call.id, subject.playerId).length) return;
  const topic = policy === "director-first" ? "director" : "representative";
  const before = state().finances!.balance;
  await store().askTrialEnquiry(call.id, subject.playerId, topic);
  const receipt = trialEnquiryReceipts(state(), call.id, subject.playerId).find(r => r.topic === topic);
  if (!receipt) return;
  const postedCost = before - state().finances!.balance;
  expect(postedCost).toBe(receipt.cost);
  if (postedCost > 0) {
    const debits = state().finances!.transactions.filter(tx => tx.referenceId === receipt.id);
    expect(debits).toHaveLength(1);
    expect(debits[0].amount).toBe(-postedCost);
  }
  return { ...receipt, observedPlayer: subject.playerName, sourceWatch: subject.sourceId, postedCost };
}

export async function compareForVacancy<T extends NotebookEntry>(call: SeniorScoutingCall, pool: T[]) {
  const { original, concerns, remaining } = shortlistAfterEnquiry(call, pool);
  if (!original || !concerns.length || !remaining.length || original.playerId === remaining[0].playerId) return;
  const choice = remaining[0], receipt = contraryRead(call.id, original.playerId);
  if (!receipt) return;
  const lead = "Prefer " + choice.playerName + " if terms can be confirmed. " + receipt.source +
    " raised a " + receipt.reason + " concern about " + original.playerName + ". My watch: ";
  const available = 320 - lead.length;
  const note = choice.football ?? "";
  const reason = lead + (note.length <= available ? note : note.slice(0, available - 1).replace(/\s+\S*$/, "") + "…");
  const shown = (row: T) => trialComparisonEvidence(state(), row.playerId, call.position).find(s => s.sourceId === row.sourceId)?.sourceId;
  const before = state().trialComparisons;
  await store().saveTrialComparison({ vacancyId: call.id, candidateIds: [original.playerId, choice.playerId],
    preferredId: choice.playerId, sourceIds: [shown(original), shown(choice)], reason });
  if (before === state().trialComparisons) return;
  return { callId: call.id, week: state().currentWeek, original: original.playerId, preferred: choice.playerId,
    citedSource: choice.sourceId, savedSources: state().trialComparisons?.[call.id]?.sourceRefs,
    hasRoleEvidence: hasRoleEvidence(state(), call, choice), reason };
}
