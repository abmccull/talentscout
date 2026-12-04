import type { GameDate, GameState } from "./types";
import { isBankruptcyRecoveryActive } from "../finance/distress";
import { evaluateFatigueConsequences } from "./calendar";

/** Work is evidenced by an executed visit, filing, or dated agency decision. Incoming news is passive. */
export function accountedScoutingWeek(state: GameState, openingFatigue: number): boolean {
  const thisWeek = (date?: GameDate) => date?.season === state.currentSeason && date.week === state.currentWeek;
  if (isBankruptcyRecoveryActive(state.finances) || evaluateFatigueConsequences(openingFatigue, 0).qualityCapped) return true;
  if (state.schedule.activities.some(activity => activity && activity.type !== "rest")) return true;
  if (Object.values(state.observations ?? {}).some(o => o.scoutId === state.scout.id && thisWeek(o))) return true;
  if (Object.values(state.reports ?? {}).some(r => r.scoutId === state.scout.id && (
    (r.submittedWeek === state.currentWeek && r.submittedSeason === state.currentSeason && r.evidenceObservationIds?.length)
    || r.seniorPassDeliveries?.some(thisWeek)))) return true;
  const mandates = [state.finances?.goalkeeperMandate, ...(state.finances?.goalkeeperMandateHistory ?? [])];
  if (mandates.some(m => m?.season === state.currentSeason && m.advice?.week === state.currentWeek
    && m.advice.sourceIds.length >= 2)) return true;
  if (Object.values(state.reportDeliveries ?? {}).some(d => d.channel === "academyTrialNomination"
    && d.deliveredSeason === state.currentSeason && d.deliveredWeek === state.currentWeek
    && d.reportId && state.reports[d.reportId]?.scoutId === state.scout.id)) return true;
  if (state.finances?.staffWorkProducts?.some(product => product.reviewerId === state.scout.id
    && product.reviewedSeason === state.currentSeason && product.reviewedWeek === state.currentWeek)) return true;
  if (Object.values(state.seniorIntroductions ?? {}).some(i => i.scoutId === state.scout.id && thisWeek(i.sent))) return true;
  if (Object.values(state.trialEnquiries ?? {}).some(thisWeek)) return true;
  if (state.finances?.clientFieldwork?.some(job => thisWeek(job.delegated) || thisWeek(job.verifyingFrom)
    || ((job.advice || (job.status === "delivered" && job.reportId)) && thisWeek(job.closed)))) return true;
  if (Object.values(state.prospectBacking ?? {}).some(c => c.history.some(event =>
    thisWeek(event.date) && (event.kind === "approach" || event.kind === "refer" || event.kind === "closedByOwner")))) return true;
  return state.inbox.some(message => message.title === "Course Completed" && thisWeek(message));
}
