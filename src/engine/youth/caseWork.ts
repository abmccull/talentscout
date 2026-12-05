import type { Activity, ActivityType, GameState } from "../core/types";
import { ACTIVITY_SLOT_COSTS } from "../core/calendar";
import type { EntityRef, GameDate, Obligation, StakeholderMemory } from "../consequences/types";

// These are normal calendar days spent preparing a specific deliverable for its creditor.
const CASE_WORK = {
  pathwayRebuild: ["writeReport", "Prepare a revised development pathway"],
  welfareUpdate: ["parentCoachMeeting", "Check in privately and deliver a welfare update"],
  reassessment: ["followUpSession", "Reassess recovery at a follow-up watch"],
  comparativeBrief: ["writeReport", "Compare the two development pathways"],
  currentRoleReport: ["writeReport", "Prepare a current-role assessment"],
  sourceProtection: ["writeReport", "Prepare a confidential source protection plan"],
  sideBySideReview: ["watchVideo", "Compare the competing reads on footage"],
  followUpPacket: ["writeReport", "Prepare the tournament follow-up packet"],
  quietHandlingPlan: ["writeReport", "Agree a private handling plan"],
  trialShortlist: ["writeReport", "Prepare a shortlist for the trial"],
  environmentBrief: ["writeReport", "Compare support in the proposed environment"],
} as const satisfies Record<string, readonly [ActivityType, string]>;

export type ProfessionalCaseWorkKind = keyof typeof CASE_WORK | "confidentiality";

function isCasePromise(promise: Obligation): boolean {
  return typeof promise.metadata?.familyId === "string" && typeof promise.metadata.playerId === "string"
    && typeof promise.metadata.caseId === "string" && promise.creditor.id.length > 0;
}

export function buildCaseWorkActivity(promise: Obligation): Activity | undefined {
  if (!isCasePromise(promise) || promise.status !== "active" || !Object.hasOwn(CASE_WORK, promise.kind)) return;
  const [type, label] = CASE_WORK[promise.kind as keyof typeof CASE_WORK];
  return {
    type, slots: ACTIVITY_SLOT_COSTS[type], targetId: String(promise.metadata!.playerId),
    caseObligationId: promise.id,
    description: `${label} for ${promise.metadata!.actorName ?? "the stakeholder"}`,
  };
}

function compareDates(a: GameDate, b: GameDate): number {
  return a.season - b.season || a.week - b.week;
}

function breaksConfidentiality(promise: Obligation, playerId: string, recipientClubId: string): boolean {
  return promise.metadata?.playerId === playerId
    && (promise.creditor.kind !== "club" || promise.creditor.id !== recipientClubId);
}

export function getCommissionDisclosureRisk(state: GameState, playerId: string, recipientClubId: string): Obligation | undefined {
  const day = { season: state.currentSeason, week: state.currentWeek };
  return Object.values(state.consequenceState?.obligations ?? {}).find(promise =>
    isCasePromise(promise) && promise.kind === "confidentiality" && promise.status === "active"
    && promise.debtor.id === state.scout.id && promise.dueAt
    && compareDates(promise.createdAt, day) <= 0 && compareDates(day, promise.dueAt) <= 0
    && breaksConfidentiality(promise, playerId, recipientClubId));
}

function wasDisclosed(state: GameState, promise: Obligation, now: GameDate): boolean {
  const authoredDelivery = Object.values(state.reports ?? {}).some(report => {
    if (report.retainerDelivery && report.scoutId === promise.debtor.id
      && breaksConfidentiality(promise, report.playerId, report.retainerDelivery.clubId)
      && compareDates(report.retainerDelivery, promise.createdAt) >= 0
      && compareDates(report.retainerDelivery, now) <= 0) return true;
    const recipient = report.creditedClientClubId;
    if (!recipient || report.scoutId !== promise.debtor.id || !breaksConfidentiality(promise, report.playerId, recipient)) return false;
    // Old intended recipients or historical implicit credits to a player's employer do not prove disclosure.
    const namedClub = report.intendedClubId ?? (report.briefId && state.youthRecruitmentBriefs?.[report.briefId]?.clubId);
    const delivered = { week: report.submittedWeek, season: report.submittedSeason };
    return recipient === namedClub && compareDates(delivered, promise.createdAt) >= 0 && compareDates(delivered, now) <= 0;
  });
  if (authoredDelivery) return true;
  if (state.finances?.clientFieldwork?.some(job =>
    job.status === "delivered" && job.closed && breaksConfidentiality(promise, job.playerId, job.clubId)
    && compareDates(job.closed, promise.createdAt) >= 0 && compareDates(job.closed, now) <= 0)) return true;
  const publiclyListed = state.finances?.reportListings?.some(listing => {
    const date = { season: listing.listedSeason, week: listing.listedWeek };
    return state.reports[listing.reportId]?.playerId === promise.metadata?.playerId
      && compareDates(date, promise.createdAt) >= 0 && compareDates(date, now) <= 0;
  });
  if (publiclyListed) return true;
  return Object.values(state.reportDeliveries ?? {}).some(delivery => {
    const date = { season: delivery.deliveredSeason, week: delivery.deliveredWeek };
    if (compareDates(date, promise.createdAt) < 0 || compareDates(date, now) > 0) return false;
    const subject = state.scoutingCases?.[delivery.caseId]?.playerId
      ?? (delivery.reportId && state.reports?.[delivery.reportId]?.playerId);
    if (subject !== promise.metadata?.playerId && delivery.caseId !== promise.metadata?.caseId) return false;
    // A private delivery to the club that requested exclusivity honors the agreement.
    return promise.creditor.kind !== "club" || delivery.clubId !== promise.creditor.id || delivery.channel === "marketplaceSale";
  });
}

export function caseRelationshipTag(actor: EntityRef): string {
  return actor.kind === "club" ? "reportProcess" : "trustedUnderPressure";
}

/** Settle only work actually performed this week, before the date advances or obligations expire. */
export function settleProfessionalCaseWork(state: GameState, activities: readonly (Activity | null)[], date: GameDate): GameState {
  let next = state;
  for (const promise of Object.values(state.consequenceState?.obligations ?? {})) {
    if (!isCasePromise(promise) || promise.status !== "active" || !promise.dueAt
      || promise.debtor.id !== state.scout.id || compareDates(date, promise.createdAt) < 0) continue;
    const atDeadline = compareDates(date, promise.dueAt);
    let failed = false;
    let note: string;
    if (promise.kind === "confidentiality") {
      failed = wasDisclosed(state, promise, atDeadline > 0 ? promise.dueAt : date);
      if (!failed && atDeadline < 0) continue;
      note = failed ? "The dossier was shared outside the agreed channel." : "The dossier stayed private for the full agreed window.";
    } else {
      const task = buildCaseWorkActivity(promise);
      if (!task) continue;
      const done = atDeadline <= 0 && activities.some(activity => activity?.caseObligationId === promise.id
        && activity.type === task.type && activity.targetId === task.targetId);
      if (!done && atDeadline < 0) continue;
      failed = !done;
      note = done ? `${task.description}. Completed in week ${date.week}.` : `The deadline passed for ${promise.terms}.`;
    }
    const status = !failed ? "fulfilled" : promise.kind === "confidentiality" ? "breached" : "expired";
    const memory: StakeholderMemory = {
      id: `case-work:${promise.id}`, stakeholder: promise.creditor, subject: promise.debtor,
      tags: ["professionalCase", failed ? "promiseBroken" : "promiseKept", caseRelationshipTag(promise.creditor)],
      valence: failed ? -24 : 22, intensity: 60, salience: 75, halfLifeWeeks: 52,
      createdAt: date, visibility: "stakeholders", sourceDecisionId: promise.sourceDecisionId,
      metadata: { ...promise.metadata, promiseId: promise.id, reason: note },
    };
    const consequence = next.consequenceState;
    next = {
      ...next,
      consequenceState: {
        ...consequence,
        obligations: { ...consequence.obligations, [promise.id]: { ...promise, status, resolutionNote: note, resolvedAt: date } },
        memories: { ...consequence.memories, [memory.id]: memory },
      },
      inbox: [...next.inbox, {
        id: memory.id, season: date.season, week: date.week, type: "feedback",
        title: status === "fulfilled" ? "Case promise kept" : status === "expired" ? "Case work overdue" : "Confidentiality breached",
        body: `${promise.metadata?.actorName ?? "Your stakeholder"}: ${note}`, read: false, actionRequired: false,
        relatedId: String(promise.metadata?.playerId), relatedEntityType: "player",
      }],
    };
  }
  return next;
}
