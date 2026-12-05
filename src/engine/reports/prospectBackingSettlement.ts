import type { GameState, InboxMessage } from "../core/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";
import { laterBackingMovement } from "./prospectBackingMovement";
import { reviewBackingReserve } from "./prospectBackingReserve";
import { proposeTransferAgreement } from "../transfers/transferAgreement";
import { wouldBreachCompetitiveOutflowGuard } from "../match/eligibleRoster";

export function settleProspectBacking(s: GameState): GameState {
  if (!s.prospectBacking) return s;
  const today = { season: s.currentSeason, week: s.currentWeek },
    now = gameDateOrdinal(today);
  let book = s.prospectBacking,
    introductions = s.seniorIntroductions;
  const inbox: InboxMessage[] = [];
  for (const c of Object.values(book)) {
    if (c.status === "registered" || c.movementId) continue;
    const terminal = ["closed", "expired"].includes(c.status);
    const secondary = c.referralId && introductions?.[c.referralId];
    let next: ProspectBackingCase["status"] = c.status,
      text = "",
      sourceId: string | undefined,
      movementId: string | undefined,
      reserve = c.reserve;
    const matches =
      secondary &&
      secondary.backingCaseId === c.id &&
      secondary.playerId === c.playerId &&
      secondary.clubId === c.destination?.clubId &&
      secondary.scoutId === s.scout.id;
    if (!terminal && matches && secondary.status === "registered" && secondary.movementId) {
      const move = s.playerMovementHistory?.find(
        (m) => m.id === secondary.movementId && m.playerId === c.playerId && m.toClubId === secondary.clubId,
      );
      const agreement = s.finances?.agencyPlacementAgreements?.find(
        (a) =>
          a.movementId === secondary.movementId &&
          a.sourceId === secondary.id &&
          a.clubId === secondary.clubId &&
          a.playerId === c.playerId,
      );
      if (move && agreement) {
        next = "registered";
        sourceId = movementId = move.id;
        text = c.playerName + " registered with " + c.destination!.clubName + " through your second introduction.";
      }
    }
    if (!text) {
      const m = laterBackingMovement(s, c);
      if (m) {
        next = terminal ? c.status : "closed";
        sourceId = movementId = m.id;
        const where = m.toClubId && s.clubs[m.toClubId]?.name;
        text =
          m.type === "release"
            ? c.playerName + " was released from the original registration."
            : m.type === "retirement"
              ? c.playerName + " retired."
              : m.type === "footballExit"
                ? c.playerName + " left football."
                : c.playerName + (m.type === "loanStart" ? " went on loan" : " moved") + (where ? " to " + where : "") + ".";
      } else if (terminal) continue;
      else if (s.retiredPlayerIds?.includes(c.playerId)) {
        next = "closed";
        text = c.playerName + " retired before the agency placed them.";
      } else if (matches && ["closed", "declined", "expired"].includes(secondary.status)) {
        next = secondary.status === "expired" ? "expired" : "closed";
        sourceId = secondary.id;
        text =
          secondary.vacancyTrial?.reason ??
          (next === "expired"
            ? "The second introduction expired without registration."
            : "The second club did not complete the registration.");
      } else if (
        matches &&
        c.status === "referred" &&
        secondary.status === "open" &&
        !secondary.vacancyTrial &&
        secondary.pathway === "transfer" &&
        now > gameDateOrdinal(secondary.sent) &&
        !c.history.some((h) => h.kind === "review" && h.sourceId === secondary.id)
      ) {
        const player = s.players[c.playerId],
          owner = s.clubs[secondary.ownerClubId ?? ""],
          club = s.clubs[secondary.clubId];
        if (!player || !owner || !club || player.onLoan || (player.contractClubId ?? player.clubId) !== owner.id)
          text = "The player's registration changed before the second club could proceed.";
        else if (wouldBreachCompetitiveOutflowGuard(owner, s.players, player.id))
          text = owner.name + " declined the approach because it needs cover at the position.";
        else {
          const terms = proposeTransferAgreement({ state: s, player, buyingClub: club, sellingClub: owner });
          if (!terms.affordability.result.affordable)
            text = club.name + " reviewed the proposal. It cannot fit the fee and wages into its current budget.";
          else if (!terms.registration.eligible)
            text = club.name + " could not obtain registration clearance for this move.";
          else if (!terms.willingness.willingToJoin)
            text = player.firstName + " " + player.lastName + " declined the role and terms at " + club.name + ".";
        }
        sourceId = secondary.id;
        if (text) {
          next = "closed";
          introductions = { ...introductions, [secondary.id]: { ...secondary, status: "declined", resolved: today } };
        } else {
          text = club.name + " will consider your report in recruitment. The club has yet to register the player.";
        }
      } else if (c.status !== "referred" && now > gameDateOrdinal(c.expires)) {
        next = "expired";
        text = "The follow-up period ended with no further referral.";
      } else if (c.status === "revisit" && c.due && now >= gameDateOrdinal(c.due)) {
        next = "open";
        text = "Your agreed review date for " + c.playerName + " has arrived.";
      } else if (c.reserve) {
        const update = reviewBackingReserve(s, c);
        if (update) {
          next = update.status;
          text = update.text;
          sourceId = c.reserve.primaryReferralId;
          reserve = update.reserve;
        }
      }
    }
    if (!text) continue;
    const event = {
      date: today,
      text,
      sourceId,
      kind: next === "open" || next === "referred" || next === "investigating" ? ("review" as const) : ("outcome" as const),
    };
    if (book === s.prospectBacking) book = { ...book };
    book[c.id] = { ...c, status: next, due: undefined, reserve: next === "investigating" ? reserve : undefined,
      movementId, history: [...c.history, event] };
    if (!terminal)
      inbox.push({
        id: "prospect-backing/" + c.id + "/" + next + "/" + today.season + "/" + today.week,
        week: today.week,
        season: today.season,
        type: "feedback",
        title: c.playerName + " · scouting follow-up",
        body: text,
        read: false,
        actionRequired: false,
        relatedEntityType: "prospectBacking",
        relatedId: c.id,
      });
  }
  return book === s.prospectBacking
    ? s
    : { ...s, prospectBacking: book, seniorIntroductions: introductions, inbox: [...s.inbox, ...inbox] };
}
