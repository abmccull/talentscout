import type { Contact } from "../core/types";
import type { DialogueChoiceResolution, ObservationSession } from "./types";

function sameInquiryWeek(contact: Contact, session: ObservationSession): boolean {
  return contact.inquiryDecisions?.occurredAt.week === session.startedAtWeek
    && contact.inquiryDecisions.occurredAt.season === session.startedAtSeason;
}

export function inquiryDecisionKey(session: ObservationSession, phaseIndex: number, nodeId: string): string {
  return JSON.stringify([session.activityInstanceId ?? session.id, phaseIndex, nodeId]);
}

/** Reopening an inquiry resumes its locked answers; it does not replay their contact effects. */
export function restoreInquiryDecisions(
  session: ObservationSession,
  contact: Contact | undefined,
  unconnectedInquiries?: Contact["inquiryDecisions"],
): ObservationSession {
  if (session.sourceContactId !== contact?.id) return session;
  const ledger = contact?.inquiryDecisions ?? unconnectedInquiries;
  const resolutions = ledger?.occurredAt.week === session.startedAtWeek && ledger.occurredAt.season === session.startedAtSeason
    ? ledger.resolutions : {};
  let restoredInsight = 0;
  let restored = false;
  const phases = session.phases.map((phase) => {
    let updated = phase;
    for (const node of phase.dialogueNodes ?? []) {
      if (phase.dialogueChoiceResolutions?.[node.id] || phase.selectedDialogueOptionIds?.[node.id]) continue;
      const resolution = resolutions[inquiryDecisionKey(session, phase.index, node.id)];
      if (!resolution || resolution.sourceContactId !== contact?.id) continue;
      restored = true;
      restoredInsight += resolution.insightPointsAwarded;
      updated = {
        ...updated,
        selectedDialogueOptionIds: { ...updated.selectedDialogueOptionIds, [node.id]: resolution.optionId },
        dialogueChoiceResolutions: { ...updated.dialogueChoiceResolutions, [node.id]: resolution },
      };
    }
    return updated;
  });
  if (!restored && session.sourceRelationshipScore === contact?.relationship) return session;
  return {
    ...session,
    phases,
    insightPointsEarned: session.insightPointsEarned + restoredInsight,
    sourceRelationshipScore: contact?.relationship,
  };
}

/** Both favorable and unfavorable consequences commit once per scheduled decision. */
export function recordInquiryDecision(
  contact: Contact,
  session: ObservationSession,
  resolution: DialogueChoiceResolution,
): Contact {
  const currentWeek = sameInquiryWeek(contact, session);
  const resolutions = currentWeek ? contact.inquiryDecisions?.resolutions ?? {} : {};
  const key = inquiryDecisionKey(session, resolution.phaseIndex, resolution.nodeId);
  if (resolutions[key]) return contact;
  const relationship = Math.max(0, Math.min(100, contact.relationship + resolution.relationshipDeltaApplied));
  const occurredAt = { season: session.startedAtSeason, week: session.startedAtWeek };
  return {
    ...contact,
    relationship,
    lastInteractionAt: occurredAt,
    dormant: relationship <= 20,
    inquiryDecisions: {
      occurredAt,
      resolutions: { ...resolutions, [key]: resolution },
    },
  };
}
