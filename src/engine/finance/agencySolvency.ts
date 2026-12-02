import type { GameDate, GameState, InboxMessage } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";

export const AGENCY_CASH_FLOOR = -10_000;
export const AGENCY_INSOLVENT_CLOSES = 4;

const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 2 });
export function agencyCash(value: number): string {
  return pounds.format(value).replace(/\.00$/, "");
}

/** The next playable week's state contains every receipt and cost for the week just completed. */
export function closeAgencySolvency(before: GameState, settled: GameState): GameState {
  const finances = settled.finances;
  const previous = finances?.agencySolvency;
  if (!finances || previous?.status === "bankrupt") return settled;
  const date: GameDate = { season: before.currentSeason, week: before.currentWeek };
  const current = gameDateOrdinal(date);
  if (previous && current <= gameDateOrdinal(previous.lastReviewed)) return settled;
  const independent = before.scout.careerPath === "independent" && settled.scout.careerPath === "independent";
  const below = independent && finances.balance < AGENCY_CASH_FLOOR;
  if (!below && !previous?.closes.length) return settled;
  const consecutive = previous && gameDateOrdinal(previous.nextReview) === current ? previous.closes : [];
  const closes = below ? [...consecutive, { ...date, balance: finances.balance }] : [];
  const bankrupt = closes.length >= AGENCY_INSOLVENT_CLOSES;
  const status = bankrupt ? "bankrupt" : below ? "atRisk" : "cleared";
  const remaining = AGENCY_INSOLVENT_CLOSES - closes.length;
  const body = bankrupt
    ? `The agency ended four consecutive weeks below −£10,000. Its final cash balance was ${agencyCash(finances.balance)}. The career has ended and its files are available to review.`
    : below
      ? `The agency closed at ${agencyCash(finances.balance)}. ${closes.length} of four consecutive weeks below −£10,000. Close at −£10,000 or higher within the next ${remaining === 1 ? "week" : remaining + " weeks"} to keep trading.`
      : independent ? `The agency closed at ${agencyCash(finances.balance)}. Its insolvency count has reset.` : "The independent-agency insolvency count has reset on leaving independent practice.";
  const notice: InboxMessage = {
    ...date, id: `agency-solvency-s${date.season}w${date.week}`, type: "financial",
    title: bankrupt ? "Agency declared bankrupt" : below ? "Agency insolvency warning" : "Insolvency count reset",
    body, read: false, actionRequired: false,
  };
  return {
    ...settled,
    finances: { ...finances, agencySolvency: { lastReviewed: date, nextReview: { season: settled.currentSeason, week: settled.currentWeek }, closes, status } },
    inbox: [...settled.inbox, notice],
  };
}
