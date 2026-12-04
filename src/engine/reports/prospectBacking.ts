import type { GameState } from "../core/types";
import type {
  BackingDestination,
  BackingOption,
  ProspectBackingCase,
  ProspectBackingDecision,
} from "../core/types/prospectBacking";
import { addGameWeeks, gameDateOrdinal } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { agencyTrialCallUsed } from "../finance/agencyTrialCall";
import { applyBalanceTransaction } from "../finance/expenses";
import { backingRoleQuestion } from "../finance/backingWatch";
import { backingDestinations, backingReports, canWorkBackingCase, hasBackingApproach } from "./prospectBackingAccess";
import { currentBackingCase } from "./prospectBackingRecords";
import { backingMarketBrief, soundOutBackingOffice } from "./prospectBackingMarket";
import { seniorIntroductionRecipients, seniorIntroductionQuotes, sendSeniorIntroduction } from "./seniorIntroductions";
export { prospectBackingCases } from "./prospectBackingRecords";
export { settleProspectBacking } from "./prospectBackingSettlement";
export { validProspectBacking } from "./prospectBackingRecords";

function destinationSummary(option: BackingOption): BackingDestination {
  const { clubId, clubName, position, contact, need, fee, question, context, label } = option;
  return { clubId, clubName, position, contact, need, fee, question, context, label };
}

export function prospectBackingOptions(s: GameState, id: string): BackingOption[] {
  const c = currentBackingCase(s, id);
  if (!c || !canWorkBackingCase(s, c)) return [];
  const earlierCall = agencyTrialCallUsed(s);
  return backingDestinations(s, c).map(({ clubId, clubName, position, need, contact, fee, requiresRoleEvidence }) => {
    const previous = hasBackingApproach(s, c, clubId);
    const selected = c.destination?.clubId === clubId ? c.destination : undefined;
    const price = previous ? 0 : fee;
    const question = selected ?? backingRoleQuestion(s, clubId, position);
    const report = backingReports(s, c, clubId)[0];
    const market = backingMarketBrief(s.clubs[clubId], c, report);
    const restriction = market.reply?.status === "decline"
      ? "The recruitment office has declined this enquiry."
      : !previous && earlierCall
        ? "This week’s call was used with " + earlierCall + "."
        : price > (s.finances?.balance ?? 0) && price > 0
          ? "The agency cannot cover this introduction."
          : undefined;
    const recipient =
      selected &&
      market.reply?.status !== "decline" &&
      report &&
      seniorIntroductionRecipients(s, c.playerId, report.id, c.id).find((row) => row.club.id === clubId);
    const evidenceRequest = requiresRoleEvidence
      ? clubName + " already has cover. Its recruitment office wants a witnessed example before circulating your report."
      : undefined;
    return {
      clubId,
      clubName,
      position,
      need,
      contact,
      market,
      fee: price,
      restriction,
      requiresRoleEvidence,
      evidenceRequest,
      question: question.question,
      label: question.label,
      context: question.context,
      reportId: report?.id,
      quotes: recipient ? seniorIntroductionQuotes(s, recipient) : [],
    };
  });
}

function save(s: GameState, c: ProspectBackingCase) {
  return { ...s, prospectBacking: { ...s.prospectBacking, [c.id]: c } };
}

export function applyProspectBackingDecision(s: GameState, id: string, decision: ProspectBackingDecision): GameState {
  const c = currentBackingCase(s, id);
  if (!c || isWeekPlanningLocked(s) || !canWorkBackingCase(s, c)) return s;
  const today = { season: s.currentSeason, week: s.currentWeek };
  if (decision.kind === "close")
    return save(s, {
      ...c,
      status: "closed",
      due: undefined,
      history: [...c.history, { kind: "closedByOwner", date: today, text: "You closed the pursuit." }],
    });
  if (decision.kind === "revisit") {
    if (![1, 2, 4].includes(decision.weeks)) return s;
    const due = addGameWeeks(s.fixtures ?? {}, today, decision.weeks);
    if (
      gameDateOrdinal(due) > gameDateOrdinal(c.expires) ||
      (c.status === "revisit" && c.due && gameDateOrdinal(c.due) === gameDateOrdinal(due))
    )
      return s;
    return save(s, {
      ...c,
      status: "revisit",
      due,
      history: [
        ...c.history,
        { kind: "review", date: today, text: "You set a review for S" + due.season + " W" + due.week + "." },
      ],
    });
  }
  if (decision.kind === "refer") {
    if (c.status !== "investigating" || c.destination?.clubId !== decision.clubId) return s;
    return sendSeniorIntroduction(
      s,
      c.playerId,
      decision.clubId,
      decision.choice,
      decision.quoteId,
      decision.reportId,
      c.id,
      decision.acceptUncertainty,
    );
  }
  if (decision.kind === "chooseClub") {
    const option = prospectBackingOptions(s, id).find((row) => row.clubId === decision.clubId);
    if (!option) return s;
    if (
      option.restriction ||
      (decision.reportId && !backingReports(s, c, option.clubId).some((r) => r.id === decision.reportId)) ||
      (c.status === "investigating" && c.destination?.clubId === option.clubId)
    )
      return s;
    const prior = hasBackingApproach(s, c, option.clubId);
    const referenceId = "prospect-backing/" + c.id + "/" + option.clubId + "/contact";
    let updated = s;
    if (!prior && option.fee) {
      if (
        !s.finances ||
        s.finances.balance < option.fee ||
        s.finances.transactions.some((tx) => tx.referenceId === referenceId)
      )
        return s;
      const f = applyBalanceTransaction(
        s.finances,
        -option.fee,
        today.week,
        today.season,
        "Local introduction to " + option.clubName + " about its " + option.position + " role",
        referenceId,
      );
      const debit = f.transactions.at(-1)!;
      updated = {
        ...s,
        finances: { ...f, transactions: [...f.transactions.slice(0, -1), { ...debit, category: "operatingCost" }] },
      };
    }
    const reply = !prior ? soundOutBackingOffice(updated, c, s.clubs[option.clubId]) : undefined;
    const event = prior
      ? {
          kind: "review" as const,
          date: today,
          clubId: option.clubId,
          text: "You reopened your enquiry with " + option.clubName + ".",
        }
      : {
          kind: "approach" as const,
          date: today,
          clubId: option.clubId,
          cost: option.fee,
          reply,
          sourceId: option.fee ? referenceId : undefined,
          text: "You approached " + option.contact + " about the " + option.position + " role. " + reply!.detail,
        };
    return save(updated, {
      ...c,
      status: "investigating",
      due: undefined,
      destination: destinationSummary(option),
      history: [...c.history, event],
    });
  }
  return s;
}
