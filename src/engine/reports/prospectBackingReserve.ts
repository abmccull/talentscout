import type { GameState } from "../core/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { backingWatchEvidence } from "../finance/backingWatch";
import { backingDestinations, backingReports, canWorkBackingCase } from "./prospectBackingAccess";
import { seniorIntroductionQuotes, seniorIntroductionRecipients } from "./seniorIntroductions";
import { acceptedPrimaryTerms, reservePrimaryFailed, sourcedOrdinaryReferral } from "./prospectBackingSources";

type Reserve = NonNullable<ProspectBackingCase["reserve"]>;

/** Show every verifiable ordinary disclosure still in play, even if an older record lacks the fee. */
export function backingOpenApproaches(state: GameState, item: ProspectBackingCase) {
  if (!canWorkBackingCase(state, item)) return [];
  const now = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  return Object.values(state.seniorIntroductions ?? {}).flatMap(intro => {
    const club = state.clubs[intro.clubId];
    if (!club || intro.status !== "open" || !sourcedOrdinaryReferral(state, item, intro) ||
      gameDateOrdinal(intro.sent) > now || gameDateOrdinal(intro.expires) < now) return [];
    return [{ id: intro.id, clubId: club.id, clubName: club.name, sent: intro.sent, expires: intro.expires,
      quoted: acceptedPrimaryTerms(intro) }];
  }).sort((a, b) => gameDateOrdinal(a.expires) - gameDateOrdinal(b.expires) || a.id.localeCompare(b.id));
}

export function backingReservePrimaries(state: GameState, item: ProspectBackingCase) {
  return backingOpenApproaches(state, item).flatMap(row => row.quoted ? [{ ...row, quoted: row.quoted }] : []);
}

/** The same eligible filed report and available terms appear on screen and at the weekly reminder. */
export function backingFilingTerms(state: GameState, item: ProspectBackingCase, clubId: string) {
  const reports = backingReports(state, item, clubId);
  if (item.destination?.clubId === clubId) {
    for (const report of reports) {
      const recipient = seniorIntroductionRecipients(state, item.playerId, report.id, item.id).find(row => row.club.id === clubId);
      if (!recipient) continue;
      const quotes = seniorIntroductionQuotes(state, recipient);
      if (quotes.length) return { report, quotes };
    }
  }
  return { report: reports[0], quotes: [] };
}

/** The first club's recorded outcome can create a reminder. Only a new owner decision discloses the report. */
export function reviewBackingReserve(state: GameState, item: ProspectBackingCase):
  { reserve?: Reserve; text: string; status: "investigating" | "closed" } | undefined {
  const held = item.reserve;
  if (!held || !item.destination || item.status !== "investigating") return;
  const first = state.seniorIntroductions?.[held.primaryReferralId], second = item.destination.clubName;
  if (!sourcedOrdinaryReferral(state, item, first) || first.clubId !== held.primaryClubId || !acceptedPrimaryTerms(first)) {
    return { status: "investigating", text: "The original referral to " + held.primaryClubName + " can no longer be verified. Your reminder for " + second + " was cleared." };
  }
  if (first.status === "registered") {
    return { status: "closed", text: item.playerName + " registered with " + held.primaryClubName + ". Your agency did not approach " + second + " again." };
  }
  if (isWeekPlanningLocked(state) || !reservePrimaryFailed(state, item)) return;
  const target = backingDestinations(state, item).find(row => row.clubId === held.clubId);
  const available = target && backingFilingTerms(state, item, held.clubId).quotes.length > 0 &&
    (!target.requiresRoleEvidence || backingWatchEvidence(state, item.playerId, held.clubId, item.destination.question, item.opened));
  const outcome = first.status === "declined" ? "declined" : first.status === "expired" ? "let its referral expire" : "closed its referral";
  if (!available) {
    return { status: "investigating", text: held.primaryClubName + " " + outcome + ". A new referral to " + second + " is no longer available on the current evidence and terms. Nothing was sent." };
  }
  if (held.ready) return;
  return { status: "investigating", reserve: { ...held, ready: { season: state.currentSeason, week: state.currentWeek } },
    text: held.primaryClubName + " " + outcome + ". Review " + second + "’s current terms and your evidence before deciding whether to send the recommendation." };
}
