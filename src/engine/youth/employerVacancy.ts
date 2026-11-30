import type { Activity, GameState, UnsignedYouth, YouthRecruitmentBrief } from "@/engine/core/types";
import { hasAcademyPositionVacancy, normalizeAcademyRecruitmentBrief } from "./recruitmentBriefs";

export type VacancyChoice = NonNullable<YouthRecruitmentBrief["employerChoice"]>["kind"];

export function isLiveEmployerVacancy(state: GameState, brief: YouthRecruitmentBrief): boolean {
  if (state.scout.careerPath !== "club" || state.scout.currentClubId !== brief.clubId
    || brief.status !== "open" || state.currentSeason > brief.expiresSeason
    || (state.currentSeason === brief.expiresSeason && state.currentWeek >= brief.expiresWeek)) return false;
  const club = state.clubs[brief.clubId];
  const contract = state.scout.employmentContract;
  if (contract && (contract.clubId !== brief.clubId || contract.status === "expired" || contract.status === "terminated")) return false;
  const mandate = normalizeAcademyRecruitmentBrief(brief);
  if (!club || mandate.reason !== "vacancy") return false;
  const roster = new Set([...club.playerIds, ...(club.academyPlayerIds ?? [])]);
  if (roster.size >= 40) return false;
  return hasAcademyPositionVacancy(club, state.players, mandate.targetPosition);
}

export function employerVacancyCandidates(state: GameState, brief: YouthRecruitmentBrief): UnsignedYouth[] {
  if (!isLiveEmployerVacancy(state, brief)) return [];
  const mandate = normalizeAcademyRecruitmentBrief(brief);
  const known = new Set(Object.values(state.observations).map(observation => observation.playerId));
  return Object.values(state.unsignedYouth).filter(youth => {
    const p = youth.player;
    return !youth.placed && !youth.retired && (known.has(p.id) || youth.discoveredBy.includes(state.scout.id))
      && p.age >= mandate.ageRange[0] && p.age <= mandate.ageRange[1]
      && (p.position === mandate.targetPosition || p.secondaryPositions?.includes(mandate.targetPosition));
  }).sort((a, b) => a.player.lastName.localeCompare(b.player.lastName) || a.id.localeCompare(b.id));
}

export function recordVacancyChoice(state: GameState, briefId: string, kind: VacancyChoice, playerId?: string): GameState {
  const brief = state.youthRecruitmentBriefs[briefId];
  if (!brief || !isLiveEmployerVacancy(state, brief)) return state;
  if (kind === "leaveOpen") playerId = undefined;
  else if (!employerVacancyCandidates(state, brief).some(youth => youth.player.id === playerId)) return state;
  if (brief.employerChoice?.kind === kind && brief.employerChoice.playerId === playerId) return state;
  const employerChoice = { kind, playerId, week: state.currentWeek, season: state.currentSeason };
  return { ...state, youthRecruitmentBriefs: { ...state.youthRecruitmentBriefs, [briefId]: { ...brief, employerChoice } } };
}

export function canRunEmployerTrial(state: GameState, activity: Activity): boolean {
  if (!activity.employerTrialBriefId) return true;
  const brief = state.youthRecruitmentBriefs[activity.employerTrialBriefId];
  return activity.type === "academyTrialDay" && Boolean(brief && brief.employerChoice?.kind === "trial"
    && brief.employerChoice.playerId === activity.targetId
    && employerVacancyCandidates(state, brief).some(youth => youth.player.id === activity.targetId));
}
