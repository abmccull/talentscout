import type { GameState } from "../core/types";
import { getScheduledObservationDays } from "@/lib/activityCompletion";
import { assessTrialFootball } from "../reports/trialFootball";
import { canRunEmployerTrial } from "./employerVacancy";
import { normalizeAcademyRecruitmentBrief } from "./recruitmentBriefs";

/** The employer can weigh the first completed trial for each candidate in this particular vacancy. */
export function settleEmployerTrialFootball(before: GameState, after: GameState): GameState {
  if (before.scout.careerPath !== "club" || (before.currentSeason === after.currentSeason && before.currentWeek === after.currentWeek)) return after;
  let state = after;
  for (const { activity, activityInstanceId } of getScheduledObservationDays(before.schedule, "academyTrialDay")) {
    const brief = activity.employerTrialBriefId && state.youthRecruitmentBriefs[activity.employerTrialBriefId];
    const playerId = activity.targetId;
    if (!brief || !playerId || brief.employerTrials?.[playerId] || !canRunEmployerTrial(before, activity)) continue;
    const youth = Object.values(before.unsignedYouth).find(y => y.player.id === playerId);
    const watch = Object.values(state.observations).find(o => o.playerId === playerId && o.scoutId === before.scout.id && o.context === "academyTrialDay"
      && o.season === before.currentSeason && o.week === before.currentWeek && o.activityInstanceId === activityInstanceId);
    if (!youth || youth.player.injured || !watch) continue;
    const club = before.clubs[brief.clubId];
    const position = normalizeAcademyRecruitmentBrief(brief).targetPosition;
    const id = [brief.id, playerId, before.currentSeason, before.currentWeek, activityInstanceId].join("/");
    const verdict = assessTrialFootball(before.seed, id, position, youth.player,
      (club.academyPlayerIds ?? []).map(id => before.players[id]).filter(p => p?.position === position && p.id !== playerId), true);
    const trial = { ...verdict, ground: activity.observationGround?.groundName ?? club.name,
      season: before.currentSeason, week: before.currentWeek, observationId: watch.id };
    state = { ...state, youthRecruitmentBriefs: { ...state.youthRecruitmentBriefs,
      [brief.id]: { ...brief, employerTrials: { ...brief.employerTrials, [playerId]: trial } } },
      inbox: [...state.inbox, { id: id + "/coaches", type: "feedback", week: state.currentWeek, season: state.currentSeason,
        title: club.name + " · " + youth.player.firstName + " " + youth.player.lastName,
        body: verdict.detail + (verdict.passed ? " The coaches support a placement discussion." : " The coaches would pass on this role after the session."),
        read: false, actionRequired: false, relatedId: playerId, relatedEntityType: "player" }] };
  }
  return state;
}
