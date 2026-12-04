import type { GameState } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { applyBalanceTransaction } from "./expenses";
import { enquiryRoute, trialEnquiryContext } from "./trialEnquiryContext";
import type { TrialEnquiryReceipt, TrialEnquiryTopic } from "./trialEnquiryRecords";
import { answerTrialEnquiry } from "./trialEnquiryAnswers";

export { trialEnquiryContext };
export type { TrialEnquiryBook, TrialEnquiryReceipt, TrialEnquiryTopic } from "./trialEnquiryRecords";

export function trialEnquiryReceipts(state: GameState, vacancyId: string, playerId: string) {
  return Object.values(state.trialEnquiries ?? {}).filter(r => r.vacancyId === vacancyId && r.playerId === playerId)
    .sort((a,b) => gameDateOrdinal(b) - gameDateOrdinal(a));
}

const topics: TrialEnquiryTopic[] = ["director", "availability", "representative"];

export function trialEnquiryOptions(state: GameState, vacancyId: string, playerId: string) {
  const context = trialEnquiryContext(state, playerId, vacancyId);
  if (!context) return [];
  const used = Object.values(state.trialEnquiries ?? {}).find(r => r.season === state.currentSeason && r.week === state.currentWeek);
  return topics.map(topic => {
    const route = enquiryRoute(state, context, topic);
    const restriction = route.restriction ?? (isWeekPlanningLocked(state) ? "Planning has closed for this week."
      : used ? "This week’s call was used with " + used.source + "."
      : route.cost > 0 && route.cost > (state.finances?.balance ?? 0) ? "Insufficient cash for an introduction." : undefined);
    return { topic, label: route.label, source: route.source, cost: route.cost, restriction };
  });
}

/** Spend the owner's weekly call when the source is approached, including an unsuccessful introduction. */
export function askTrialEnquiry(state: GameState, vacancyId: string, playerId: string, topic: TrialEnquiryTopic): GameState {
  const finances = state.finances;
  if (!finances || !topics.includes(topic)) return state;
  const context = trialEnquiryContext(state, playerId, vacancyId);
  if (!context || isWeekPlanningLocked(state)) return state;
  const season = state.currentSeason, week = state.currentWeek;
  const id = ["trial-call", state.scout.id, season, week].join("/");
  const book = state.trialEnquiries ?? {};
  if (book[id] || Object.values(book).some(r => r.season === season && r.week === week)) return state;
  const route = enquiryRoute(state, context, topic);
  if (route.restriction || (route.cost > finances.balance && route.cost > 0)) return state;
  if (finances.transactions.some(tx => tx.referenceId === id)) return state;
  const result = answerTrialEnquiry(state, context, route);
  const receipt: TrialEnquiryReceipt = { id, vacancyId, playerId, clubId: context.club.id, topic,
    season, week, source: route.source, cost: route.cost, ...result };
  let updated = applyBalanceTransaction(finances, -route.cost, week, season,
    "Local introduction for " + context.player.firstName + " " + context.player.lastName + " · " + route.source, id);
  if (route.cost > 0) {
    const debit = updated.transactions[updated.transactions.length - 1];
    updated = { ...updated, transactions: [...updated.transactions.slice(0,-1), {...debit, category: "operatingCost"}] };
  }
  return { ...state, finances: updated, trialEnquiries: { ...book, [id]: receipt } };
}
