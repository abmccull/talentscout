import type { GameState, Position } from "../core/types";
import { assessTrialCandidateCases } from "./trialCasePreference";
import type { TrialReturnReceipt } from "./trialReturnReceiptTypes";

export function snapshotTrialReturn(
  state: GameState, position: Position, candidates: { id: string; name: string }[], nomineeId: string,
): TrialReturnReceipt | undefined {
  if (candidates.length < 2 || (!state.followUpWatchHistory && !state.followUpQuestions)) return;
  const findName = (id?: string) => {
    const candidate = candidates.find(c => c.id === id);
    return candidate && { id: candidate.id, name: candidate.name };
  };
  const nominee = findName(nomineeId);
  if (!nominee) return;
  const assessment = assessTrialCandidateCases(state, position, candidates);
  const before = findName(assessment.priorPreferredId);
  const after = findName(assessment.preferredId);
  const compared = new Set(candidates.length === 2 ? candidates.map(c => c.id) : [nominee.id, before?.id, after?.id]);
  const evidence: TrialReturnReceipt["evidence"] = [];
  for (const candidate of assessment.candidates) {
    if (!compared.has(candidate.id)) continue;
    const recentByDirection = new Map<string, TrialReturnReceipt["evidence"][number]>();
    for (const { reading } of candidate.returns) {
      if (!reading.evidenceId || !reading.direction) continue;
      const previous = recentByDirection.get(reading.direction);
      if (previous && (previous.season > reading.season || previous.season === reading.season && previous.week > reading.week)) continue;
      recentByDirection.set(reading.direction, { season: reading.season, week: reading.week, playerId: candidate.id,
        playerName: candidate.name, sourceId: reading.footballSourceId ?? reading.sourceId, observer: reading.observer, detail: reading.detail });
    }
    evidence.push(...recentByDirection.values());
  }
  return evidence.length ? { nominee, before, after, compared: candidates.filter(c => compared.has(c.id)).map(({ id, name }) => ({ id, name })), evidence } : undefined;
}
