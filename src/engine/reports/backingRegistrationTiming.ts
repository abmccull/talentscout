import type { GameDate, GameState, ScoutReport } from "../core/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { addGameWeeks, gameDateOrdinal } from "../core/gameDate";
import { initializeTransferWindows } from "../core/transferWindow";
import { DEFAULT_RECRUITMENT_OPPORTUNITY_WEEKS } from "../recruitment/recruitmentOpportunities";
import { canNominateForSeniorCall } from "../finance/seniorVacancy";

export function seniorReferralDeadline(state: GameState, report?: ScoutReport) {
  const usual = addGameWeeks(state.fixtures ?? {}, { season: state.currentSeason, week: state.currentWeek }, DEFAULT_RECRUITMENT_OPPORTUNITY_WEEKS);
  const stated = report?.decisionDeadlineSeason && report.decisionDeadlineWeek
    ? { season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek } : undefined;
  return stated && gameDateOrdinal(stated) < gameDateOrdinal(usual) ? stated : usual;
}

/**
 * A second club can carry the file into its next registration window. A deadline
 * on the scout's report still binds, as do the terms of a referral already sent.
 */
export function backingRegistrationTiming(state: GameState, item: ProspectBackingCase, reportId?: string, clubId = item.destination?.clubId) {
  if (!item.ownerClubId) return;
  const sent = item.referralId ? state.seniorIntroductions?.[item.referralId] : undefined;
  if (sent && (sent.backingCaseId !== item.id || sent.pathway !== "transfer")) return;
  const report = reportId ? state.reports[reportId] : undefined;
  const today = { season: state.currentSeason, week: state.currentWeek };
  const call = state.finances?.seniorScoutingCall;
  const trialDay = sent?.vacancyTrial?.status === "booked" ? sent.vacancyTrial.date
    : !sent && report && call?.kind === "openVacancy" && call.clubId === clubId && canNominateForSeniorCall(state, call, report)
      ? addGameWeeks(state.fixtures, today, 1) : today;
  const ready = gameDateOrdinal(trialDay) > gameDateOrdinal(today) ? trialDay : today;
  const remaining = initializeTransferWindows(ready.season).find(w => w.closeWeek >= ready.week);
  const season = remaining ? ready.season : ready.season + 1;
  const window = remaining ?? initializeTransferWindows(season)[0];
  const opens: GameDate = { season, week: window.openWeek };
  const closes: GameDate = { season, week: window.closeWeek };
  const open = gameDateOrdinal(opens) <= gameDateOrdinal(today);
  let deadline = seniorReferralDeadline(state, report);
  if (sent) {
    deadline = sent.expires;
  } else if (!open) {
    const reviewThrough = { season, week: Math.min(window.closeWeek, window.openWeek + 1) };
    if (gameDateOrdinal(deadline) < gameDateOrdinal(reviewThrough)) deadline = reviewThrough;
    if (report?.decisionDeadlineSeason && report.decisionDeadlineWeek) {
      const stated = { season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek };
      if (gameDateOrdinal(stated) < gameDateOrdinal(deadline)) deadline = stated;
    }
  }
  const firstPossible = gameDateOrdinal(ready) > gameDateOrdinal(opens) ? ready : opens;
  const status = gameDateOrdinal(deadline) < gameDateOrdinal(firstPossible) ? "outOfTime" : open ? "open" : "waiting";
  return { opens, closes, deadline, firstPossible, status } as const;
}
