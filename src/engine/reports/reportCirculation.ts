import type { GameState, ScoutReport } from "../core/types";
import { readListingBids } from "../finance/settledBids";
import { caseBookingDay, caseDayNames } from "./caseBooking";

export interface ReportCirculation {
  disclosure: string;
  recipients: string;
  next: string;
}

/** Reconstruct what happened from this scout's records. Choosing an audience never sends a report. */
export function reportCirculation(state: GameState, report: ScoutReport): ReportCirculation {
  const opening = state.openingCase?.playerId === report.playerId ? state.openingCase : undefined;
  const clubName = (id: string) => state.clubs[id]?.name ?? "a club whose name is unavailable";
  const introductions = Object.values(state.seniorIntroductions ?? {}).filter(item =>
    item.playerId === report.playerId && item.scoutId === report.scoutId);
  const recipients = new Set<string>();
  const deliveries = Object.values(state.reportDeliveries ?? {}).filter(item => item.reportId === report.id);
  for (const delivery of deliveries) recipients.add(delivery.clubId);
  const responses = (state.clubResponses ?? []).filter(item => item.reportId === report.id);
  for (const reply of responses) if (reply.clubId) recipients.add(reply.clubId);
  const listings = (state.finances?.reportListings ?? []).filter(item => item.reportId === report.id);
  for (const listing of listings) {
    if (listing.status === "sold" && listing.buyerClubId) recipients.add(listing.buyerClubId);
    for (const bid of readListingBids(listing, "accepted")) recipients.add(bid.clubId);
  }
  const disclosures: string[] = [];
  if (opening?.selectedChoiceId === "callClub") {
    const office = opening.calledClubId ?? opening.clubId;
    disclosures.push(office ? "You called " + clubName(office) + " about this player." : "You called a club about this player. Its name was not recorded.");
  } else if (opening?.selectedChoiceId === "verify") {
    disclosures.push("You asked " + (opening.sourceContactName || "your source") + " to verify the lead.");
  } else if (opening?.selectedChoiceId === "protect") {
    disclosures.push("You kept the original lead between you and " + (opening.sourceContactName || "your source") + ".");
  }
  const introduced = [...new Set(introductions.map(item => clubName(item.clubId)))];
  if (introduced.length) disclosures.push("Introduced to " + introduced.join(", ") + ".");
  if (!disclosures.length && (recipients.size || responses.length)) disclosures.push("The report recipients know the player's name.");
  const recipientNames = [...recipients].map(clubName);
  if (!recipientNames.length && responses.length) recipientNames.push("A club replied. Its name was not recorded.");
  let next = "Review the evidence before choosing where to send this report.";
  const pending = deliveries.filter(item => item.status === "awaitingDecision");
  const bookingDay = caseBookingDay(state, new Set([report.playerId]));
  const replies = deliveries.map(item => item.decisionId ? state.clubDecisions?.[item.decisionId] : undefined);
  const followUp = replies.find(item => item?.outcome === "followUpRequested" && item.followUpDueWeek != null && item.followUpDueSeason != null
    && (item.followUpDueSeason > state.currentSeason || item.followUpDueSeason === state.currentSeason && item.followUpDueWeek >= state.currentWeek));
  if (followUp) next = "Gather the evidence " + clubName(followUp.clubId) + " requested by week " + followUp.followUpDueWeek + ", season " + followUp.followUpDueSeason + ".";
  else if (pending.length) next = "Wait for a reply from " + [...new Set(pending.map(item => clubName(item.clubId)))].join(", ") + ".";
  else if (report.recommendedAction === "pass") next = "Leave the pass on file. Reopen it if a fresh sighting changes your judgment.";
  else if (bookingDay >= 0) next = "Attend the booked " + caseDayNames[bookingDay] + " visit in week " + state.currentWeek + " to test the report.";
  else if (listings.some(item => item.status === "active")) next = "Check the marketplace for bids on this report.";
  else if (replies.some(Boolean) || report.clubResponse) next = "Review the club’s response alongside your original recommendation.";
  else if (recipients.size) next = "Check the case for the recipient’s response.";
  else if (report.recommendedAction === "monitor") next = "Plan another observation to test the uncertainty in your report.";
  return {
    disclosure: disclosures.join(" ") || "No separate introduction or call is recorded.",
    recipients: recipientNames.length ? recipientNames.join(", ") : "No delivery of this report is recorded.",
    next,
  };
}
