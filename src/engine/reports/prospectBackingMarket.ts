import type { Club, GameState, ScoutReport } from "../core/types";
import type { BackingOfficeReply, BackingOption, ProspectBackingCase } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";
import { assessClubAffordability } from "../finance/clubEconomics";
import { proposeTransferAgreement } from "../transfers/transferAgreement";

const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const roles = { regular: "a regular starting role", key: "a leading first-team role", rotation: "a rotation role", prospect: "a development role" };

export function backingOfficeReply(c: ProspectBackingCase, clubId: string) {
  const call = c.history.find(event => event.kind === "approach" && event.clubId === clubId && event.reply);
  return call?.reply && { ...call.reply, date: call.date };
}

/** Closing or switching a case cannot undo an office's refusal for that player's current pursuit. */
export function declinedBackingClubs(state: GameState, playerId: string, exceptCaseId?: string) {
  const closed = new Set<string>();
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  for (const c of Object.values(state.prospectBacking ?? {})) {
    if (c.playerId !== playerId || c.id === exceptCaseId || gameDateOrdinal(c.expires) < today) continue;
    for (const h of c.history) {
      if (h.kind === "approach" && h.clubId && h.reply?.status === "decline" && gameDateOrdinal(h.date) <= today) closed.add(h.clubId);
    }
  }
  return closed;
}

/** An office indicates a round figure it can set aside for a fee. Wages and the seller's actual price remain open. */
export function backingMarketBrief(club: Club, c: ProspectBackingCase, report?: ScoutReport): BackingOption["market"] {
  const budget = Math.max(0, club.budget);
  const unit = Math.pow(10, Math.floor(Math.log10(Math.max(1, budget))));
  const feeCeiling = Math.floor(budget / unit) * unit;
  const estimate = report?.estimatedValue;
  const range = !c.ownerClubId ? "Free registration. The club still needs room for wages and a signing payment."
    : estimate && estimate > 0 ? "Your filed estimate is " + money.format(estimate) + "."
    : "Your agency has no current price estimate on file.";
  return {
    feeCeiling,
    signal: !c.ownerClubId || !estimate || estimate <= 0 ? "unknown" : estimate <= feeCeiling ? "withinRange" : "aboveRange",
    detail: club.name + " recruitment office · indicative fee limit " + money.format(feeCeiling) + ". " + range,
    reply: backingOfficeReply(c, club.id),
  };
}

/** Disclose the buyer's own response to the proposed terms only once the owner has used their weekly call. */
export function soundOutBackingOffice(state: GameState, c: ProspectBackingCase, club: Club): BackingOfficeReply {
  const player = state.players[c.playerId];
  if (club.playerIds.length >= 30)
    return { status: "decline", detail: club.name + " recruitment office · Our first-team squad is full. We cannot take this recommendation." };
  const seller = c.ownerClubId && state.clubs[c.ownerClubId];
  if (seller) {
    const terms = proposeTransferAgreement({ player, buyingClub: club, sellingClub: seller, state });
    if (!terms.affordability.result.affordable) {
      const short = terms.affordability.result.remainingWeeklyHeadroom < 0
        ? "The proposed weekly wages exceed our payroll allowance."
        : "The fee and signing costs exceed our transfer budget.";
      return { status: "decline", detail: club.name + " recruitment office · " + short + " Keep this player off our shortlist for this enquiry." };
    }
    return { status: "invite", detail: club.name + " recruitment office · We can discuss the current fee and wages for " + roles[terms.role] + ". Send your assessment. The player and his club still have to agree." };
  }
  const agent = state.freeAgentPool?.agents.find(a => a.playerId === player.id && a.status === "available");
  if (!agent || !assessClubAffordability({ club, players: state.players,
    upfrontCost: agent.signingBonusExpectation, weeklyWageCommitment: agent.wageExpectation }).affordable)
    return { status: "decline", detail: club.name + " recruitment office · We cannot offer the indicated signing terms for this free registration." };
  return { status: "invite", detail: club.name + " recruitment office · The indicated wages and signing payment fit. Send us the report so the coaches can consider him." };
}
