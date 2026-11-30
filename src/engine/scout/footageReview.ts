import type { GameState, HiddenIntel, ScoutEvidenceClaim, ScoutingEvidenceCard } from "../core/types";

function comparable(claim: ScoutEvidenceClaim, cue: ScoutingEvidenceCard) {
  if (cue.playerId !== claim.playerId || cue.sourceType !== "liveObservation" || cue.classification === "noConclusion"
    || cue.classification === "anomaly" || cue.clarity === "missed" || cue.clarity === "glimpse" || cue.direction === "mixed") return false;
  if (claim.category === "bigGameTemperament") return cue.pressureContext && cue.classification === "pressureResponse";
  if (claim.category === "consistency") return cue.questionId === "repeatability" && cue.classification === "physicalRepeatability";
  return cue.attributesHinted.some(a => a === claim.category);
}

/** Two independent, dated watches with matching direction; mixed footage leaves trust untouched. */
export function reviewableFootage(state: GameState, claim: ScoutEvidenceClaim) {
  if (claim.sourceKind !== "contact" || claim.direction === "mixed" || claim.footageReview
      || claim.recordedWeek === undefined || claim.recordedSeason === undefined || !state.contacts[claim.sourceId]) return;
  const samples = new Map<string, ScoutingEvidenceCard>();
  let direction: ScoutingEvidenceCard["direction"] | undefined;
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    if (entry.season < claim.recordedSeason || (entry.season === claim.recordedSeason && entry.week < claim.recordedWeek)) continue;
    for (const cue of entry.evidenceCards ?? []) {
      if (cue.sessionId !== entry.sessionId || !comparable(claim, cue)) continue;
      if (direction && direction !== cue.direction) return;
      direction = cue.direction;
      samples.set(cue.watchSourceId ?? entry.watchSourceId ?? `session:${entry.sessionId}`, cue);
    }
  }
  if (samples.size < 2 || !direction) return;
  const cues = [...samples.values()].sort((a,b) => a.id.localeCompare(b.id)).slice(0,2);
  const supported = direction === claim.direction;
  return {
    status: supported ? "supported" as const : "challenged" as const,
    cueIds: cues.map(c => c.id),
    note: `Two independent watches ${supported ? "supported" : "challenged"} the source’s account. ${cues.map(c => c.summary).join(" / ")}.`,
    week: state.currentWeek, season: state.currentSeason,
  };
}

export function checkContactClaim(state: GameState, playerId: string, claimId: string): GameState {
  // Older saves can key intel by unsigned record rather than canonical player.
  const ownerGroups = Object.entries(state.contactIntel ?? {}).filter(([, entries]) =>
    entries.some(i => i.playerId === playerId && i.evidenceClaim?.id === claimId));
  const matches = ownerGroups.flatMap(([, entries]) => entries.filter(i => i.playerId === playerId && i.evidenceClaim?.id === claimId));
  const claim = matches[0]?.evidenceClaim;
  if (!claim || matches.some(i => i.evidenceClaim?.footageReview)) return state;
  const review = reviewableFootage(state, claim);
  if (!review) return state;
  const contact = state.contacts[claim.sourceId];
  const priorTrust = contact.trustLevel ?? contact.relationship;
  const trustLevel = Math.max(0, Math.min(100, priorTrust + (review.status === "supported" ? 3 : -3)));
  const receipt = { ...review, note: `${review.note} Trust ${priorTrust} → ${trustLevel}.` };
  const updated = { ...state.contactIntel };
  for (const [key, entries] of ownerGroups) updated[key] = entries.map((intel): HiddenIntel =>
    intel.playerId === playerId && intel.evidenceClaim?.id === claimId
      ? { ...intel, evidenceClaim: { ...intel.evidenceClaim, footageReview: receipt } } : intel);
  return { ...state, contactIntel: updated, contacts: { ...state.contacts, [contact.id]: { ...contact, trustLevel } } };
}
