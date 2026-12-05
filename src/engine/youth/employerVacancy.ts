import { qualifyRoleRecommendation, rememberVacancyRole } from "../finance/vacancyRoleCondition";
import { orderTrialCandidates } from "../finance/trialCasePreference";
import type { Activity, GameState, Observation, UnsignedYouth, YouthRecruitmentBrief } from "@/engine/core/types";
import { hasAcademyPositionVacancy, normalizeAcademyRecruitmentBrief } from "./recruitmentBriefs";
import { snapshotTrialReturn } from "../finance/trialReturnReceipt";
import { isFirsthandVisit } from "../scout/firsthandVisit";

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
  const known = new Set(Object.values(state.observations).filter(o => o.scoutId === state.scout.id).map(o => o.playerId));
  const eligible = Object.values(state.unsignedYouth).filter(youth => {
    const p = youth.player;
    return !youth.placed && !youth.retired && (known.has(p.id) || youth.discoveredBy.includes(state.scout.id))
      && p.age >= mandate.ageRange[0] && p.age <= mandate.ageRange[1]
      && (p.position === mandate.targetPosition || p.secondaryPositions?.includes(mandate.targetPosition));
  }).sort((a, b) => a.player.lastName.localeCompare(b.player.lastName) || a.id.localeCompare(b.id));
  return orderTrialCandidates(state, mandate.targetPosition, eligible, y => y.player.id);
}

/** A director can prefer a public profile; the list contains only prospects this scout already knows. */
export function getDirectorPreference(brief: YouthRecruitmentBrief, candidates: UnsignedYouth[]) {
  if (candidates.length < 2) return undefined;
  const { targetPosition } = normalizeAcademyRecruitmentBrief(brief);
  const prioritizesAge = brief.developmentPriority !== "character";
  const immediate = brief.developmentPriority === "earlyReadiness";
  const ranked = candidates.map(youth => {
    const natural = youth.player.position === targetPosition;
    const age = prioritizesAge ? (immediate ? youth.player.age : -youth.player.age) : 0;
    return { youth, natural, rank: (natural ? 100 : 0) + age };
  }).sort((a, b) => b.rank - a.rank);
  const [first, second] = ranked;
  if (first.rank === second.rank) return undefined;
  const reason = first.natural !== second.natural ? "already plays the vacant position as a first choice"
    : immediate ? "is closer to senior age for this immediate opening" : "has more academy years left to develop";
  return { player: first.youth.player, reason };
}

export function candidateWatches(state: GameState, playerId: string, asOf = { season: state.currentSeason, week: state.currentWeek }): Observation[] {
  return Object.values(state.observations).filter(watch => watch.playerId === playerId
    && (watch.season < asOf.season || (watch.season === asOf.season && watch.week <= asOf.week))
    && watch.scoutId === state.scout.id && isFirsthandVisit(watch))
    .sort((a, b) => b.season - a.season || b.week - a.week || a.id.localeCompare(b.id));
}

export function describeCandidateWatch(watch: Observation): string {
  const context = watch.context.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const detail = watch.flaggedMoments?.[0]?.description ??
    (watch.eyeTestMarkIds?.length ? "personally marked passage" : watch.attributeReadings[0]?.attribute.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());
  return `S${watch.season} W${watch.week} · ${context}${detail ? " · " + detail : ""}`;
}

export function recordVacancyChoice(state: GameState, briefId: string, kind: VacancyChoice, playerId?: string, citedObservationId?: string, conditionId?: string): GameState {
  const brief = state.youthRecruitmentBriefs[briefId];
  if (!brief || !isLiveEmployerVacancy(state, brief)) return state;
  const candidates = employerVacancyCandidates(state, brief);
  if (kind === "leaveOpen") playerId = undefined;
  else if (!candidates.some(youth => youth.player.id === playerId)) return state;
  const preferred = kind === "recommend" ? getDirectorPreference(brief, candidates) : undefined;
  const directorAlternativeId = preferred && preferred.player.id !== playerId ? preferred.player.id : undefined;
  if (citedObservationId && (!directorAlternativeId || !playerId || !candidateWatches(state, playerId).some(w => w.id === citedObservationId))) return state;
  const reply = conditionId && playerId && (kind === "recommend" || kind === "trial") ? qualifyRoleRecommendation(state,playerId,brief.roleDemand,conditionId) : undefined;
  if (conditionId && !reply) return state;
  if (reply?.response === "seekEvidence") kind = "observe";
  if (brief.employerChoice?.roleCondition?.evidenceId === reply?.evidenceId && brief.employerChoice?.kind === kind && brief.employerChoice.playerId === playerId
    && brief.employerChoice.citedObservationId === citedObservationId && brief.employerChoice.directorAlternativeId === directorAlternativeId) return state;
  const returnEvidence = playerId && (kind === "recommend" || kind === "trial")
    ? snapshotTrialReturn(state, normalizeAcademyRecruitmentBrief(brief).targetPosition, candidates.map(({player}) =>
      ({ id: player.id, name: player.firstName + " " + player.lastName })), playerId) : undefined;
  const employerChoice = { kind, playerId, ...(reply && {roleCondition:reply}), directorAlternativeId, citedObservationId, week: state.currentWeek, season: state.currentSeason,
    ...(returnEvidence && { returnEvidence }) };
  const saved=reply ? rememberVacancyRole(state,brief.id,reply) : state;
  return { ...saved, youthRecruitmentBriefs: { ...saved.youthRecruitmentBriefs, [briefId]: { ...brief, employerChoice } } };
}

export function assessDirectorChallenge(state: GameState, brief: YouthRecruitmentBrief, playerId: string) {
  const choice = brief.employerChoice;
  if (!choice?.directorAlternativeId || choice.kind !== "recommend" || choice.playerId !== playerId
    || !isLiveEmployerVacancy(state, brief)) return undefined;
  const candidates = employerVacancyCandidates(state, brief);
  const preferred = candidates.find(y => y.player.id === choice.directorAlternativeId)?.player;
  if (!preferred) return undefined;
  const alternate = preferred.firstName + " " + preferred.lastName;
  const watches = candidateWatches(state, playerId, choice);
  const cited = watches.find(w => w.id === choice.citedObservationId);
  if (!cited) return { adjustment: -3, reason: `The director still prefers ${alternate} and has no cited watch to weigh against that preference.` };
  const markById = new Map(Object.values(state.reflectionJournal ?? {}).flatMap(entry =>
    (entry.eyeTestMarks ?? (entry.evidenceCards ?? []).flatMap(card => card.eyeTestMark ? [card.eyeTestMark] : []))
      .filter(mark => mark.playerId === playerId && !mark.contextual)
      .map(mark => [mark.id, mark] as const)));
  const signals = (watch: Observation) => {
    const result = new Map<string, boolean>();
    for (const m of watch.flaggedMoments ?? []) result.set(m.attribute, m.positive);
    for (const id of watch.eyeTestMarkIds ?? []) {
      const mark = markById.get(id);
      if (mark && mark.playerId === playerId && mark.interpretation !== "noConclusion" && mark.supported.includes(mark.interpretation)
        && (mark.reaction === "promising" || mark.reaction === "concerning")) {
        result.set(mark.interpretation, mark.reaction === "promising");
      }
    }
    return result;
  };
  const source = (w: Observation) => w.watchSourceId ?? w.matchId ?? w.sourceSessionId ?? w.activityInstanceId ?? w.id;
  const original = signals(cited);
  let supported = false;
  let mixed = false;
  for (const other of watches) {
    if ((other.season === cited.season && other.week === cited.week) || source(other) === source(cited)) continue;
    for (const [detail, positive] of signals(other)) {
      if (!original.has(detail)) continue;
      if (original.get(detail) !== positive) mixed = true;
      else if (positive) supported = true;
    }
  }
  const concernOnly = original.size > 0 && ![...original.values()].includes(true);
  const explanation = mixed ? "A second visit gives a conflicting reading. The director wants this tested."
    : concernOnly ? "The cited action raises a concern. A trial would help resolve it."
    : supported ? "A separate visit supports the same football detail." : "This is one look at the alternative.";
  return { adjustment: mixed ? 0 : concernOnly ? -1 : supported ? 3 : 1,
    reason: `The director weighed your S${cited.season} W${cited.week} watch against ${alternate}'s profile. ${explanation}` };
}

export function canRunEmployerTrial(state: GameState, activity: Activity): boolean {
  if (!activity.employerTrialBriefId) return true;
  const brief = state.youthRecruitmentBriefs[activity.employerTrialBriefId];
  return activity.type === "academyTrialDay" && Boolean(brief && brief.employerChoice?.kind === "trial"
    && brief.employerChoice.playerId === activity.targetId
    && employerVacancyCandidates(state, brief).some(youth => youth.player.id === activity.targetId));
}
