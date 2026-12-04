import type { GameDate, GameState } from "./types";
import { isBankruptcyRecoveryActive } from "../finance/distress";
import { evaluateFatigueConsequences } from "./calendar";

/** Work is evidenced by an executed visit, filing, or dated agency decision. Incoming news is passive. */
export function weeklyScoutingWork(state: GameState, openingFatigue: number): "ordinary" | "backing" | "idle" {
  const thisWeek = (date?: GameDate) => date?.season === state.currentSeason && date.week === state.currentWeek;
  if (isBankruptcyRecoveryActive(state.finances) || evaluateFatigueConsequences(openingFatigue, 0).qualityCapped) return "ordinary";
  if (state.schedule.activities.some(activity => activity && activity.type !== "rest")) return "ordinary";
  if (Object.values(state.observations ?? {}).some(o => o.scoutId === state.scout.id && thisWeek(o))) return "ordinary";
  if (Object.values(state.reports ?? {}).some(r => r.scoutId === state.scout.id && (
    (r.submittedWeek === state.currentWeek && r.submittedSeason === state.currentSeason && r.evidenceObservationIds?.length)
    || r.seniorPassDeliveries?.some(thisWeek)))) return "ordinary";
  const mandates = [state.finances?.goalkeeperMandate, ...(state.finances?.goalkeeperMandateHistory ?? [])];
  if (mandates.some(m => m?.season === state.currentSeason && m.advice?.week === state.currentWeek
    && m.advice.sourceIds.length >= 2)) return "ordinary";
  if (Object.values(state.reportDeliveries ?? {}).some(d => d.channel === "academyTrialNomination"
    && d.deliveredSeason === state.currentSeason && d.deliveredWeek === state.currentWeek
    && d.reportId && state.reports[d.reportId]?.scoutId === state.scout.id)) return "ordinary";
  if (state.finances?.staffWorkProducts?.some(product => product.reviewerId === state.scout.id
    && product.reviewedSeason === state.currentSeason && product.reviewedWeek === state.currentWeek)) return "ordinary";
  const introductions = Object.values(state.seniorIntroductions ?? {});
  if (introductions.some(i => !i.backingCaseId && i.scoutId === state.scout.id && thisWeek(i.sent))) return "ordinary";
  if (Object.values(state.trialEnquiries ?? {}).some(thisWeek)) return "ordinary";
  if (state.finances?.clientFieldwork?.some(job => thisWeek(job.delegated) || thisWeek(job.verifyingFrom)
    || ((job.advice || (job.status === "delivered" && job.reportId)) && thisWeek(job.closed)))) return "ordinary";
  if (state.inbox.some(message => message.title === "Course Completed" && thisWeek(message))) return "ordinary";
  if (introductions.some(i => i.backingCaseId && i.scoutId === state.scout.id && thisWeek(i.sent))) return "backing";
  if (Object.values(state.prospectBacking ?? {}).some(c => c.history.some(event =>
    thisWeek(event.date) && (event.kind === "approach" || event.kind === "refer" || event.kind === "reserve" || event.kind === "closedByOwner")))) return "backing";
  return "idle";
}

export function accountedScoutingWeek(state: GameState, openingFatigue: number): boolean {
  return weeklyScoutingWork(state, openingFatigue) !== "idle";
}
