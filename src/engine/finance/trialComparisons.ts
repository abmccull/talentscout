import type { GameState, Position } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { normalizeCountryKey } from "@/lib/country";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { getEligibleClubsForPlacement } from "../youth/placement";
import { canAnswerSeniorCall, fitsSeniorVacancy, seniorStaffRead, seniorVacancyBook } from "./seniorVacancy";
import { trialComparisonEvidence } from "./trialComparisonEvidence";
import type { TrialComparisonInput, TrialComparisonRecord, TrialComparisonSource } from "./trialComparisonRecords";
export type { TrialComparisonInput, TrialComparisonRecord, TrialComparisonBook } from "./trialComparisonRecords";
export { getTrialPreference, validTrialComparisons } from "./trialComparisonRecords";

export interface TrialVacancy {
  id: string;
  kind: "senior" | "academy";
  clubId: string;
  position: Position;
  candidates: Array<{ id: string; name: string }>;
}

export function activeTrialVacancies(state: GameState): TrialVacancy[] {
  if (state.scout.careerPath !== "independent" || state.scout.currentClubId) return [];
  const vacancies: TrialVacancy[] = [];
  const call = state.finances?.seniorScoutingCall;
  if (!IS_YOUTH_EARLY_ACCESS && state.scout.primarySpecialization !== "youth" && call?.kind === "openVacancy" && canAnswerSeniorCall(state, call)) {
    const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
    const datedPlayers = new Set(Object.values(state.observations ?? {}).filter(w => w.context === "liveMatch"
      && w.matchId && w.scoutId === state.scout.id && gameDateOrdinal(w) <= today).map(w => w.playerId));
    vacancies.push({ id: call.id, kind: "senior", clubId: call.clubId, position: call.position,
      candidates: seniorVacancyBook(state, call).filter(p => fitsSeniorVacancy(p, call.position))
        .filter(p => p.id === call.playerId || datedPlayers.has(p.id) || seniorStaffRead(state, p.id))
        .map(p => ({ id: p.id, name: p.firstName + " " + p.lastName })) });
  }
  const mandate = state.finances?.goalkeeperMandate;
  const club = mandate && state.clubs[mandate.clubId];
  if (mandate && club && mandate.status === "accepted" && !mandate.advice && mandate.vacancy !== "filled"
    && state.currentSeason === mandate.season && state.currentWeek <= mandate.deadlineWeek) {
    const position = mandate.keeper.position ?? "GK";
    const others = Object.values(state.unsignedYouth ?? {}).filter(y => y.player.id !== mandate.keeper.playerId && !y.retired && !y.placed
      && y.discoveredBy.includes(state.scout.id) && y.player.position === position && normalizeCountryKey(y.country) === mandate.country
      && getEligibleClubsForPlacement(y, [club], state.scout, state.leagues).length > 0)
      .map(y => ({ id: y.player.id, name: y.player.firstName + " " + y.player.lastName }))
      .sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const original = state.unsignedYouth[mandate.keeper.youthId];
    const candidates = original && original.player.id === mandate.keeper.playerId && !original.retired && !original.placed
      ? [{ id: mandate.keeper.playerId, name: mandate.keeper.name }, ...others] : others;
    vacancies.push({ id: mandate.id, kind: "academy", clubId: club.id, position, candidates });
  }
  return vacancies;
}

export function saveTrialComparison(state: GameState, input: TrialComparisonInput): GameState {
  if (isWeekPlanningLocked(state) || !input || !Array.isArray(input.candidateIds) || input.candidateIds.length !== 2
    || input.candidateIds[0] === input.candidateIds[1] || !input.candidateIds.includes(input.preferredId)
    || typeof input.reason !== "string" || !input.reason.trim() || input.reason.trim().length > 320) return state;
  const vacancy = activeTrialVacancies(state).find(v => v.id === input.vacancyId);
  if (!vacancy || !input.candidateIds.every(id => vacancy.candidates.some(candidate => candidate.id === id))) return state;

  const sourceRefs: TrialComparisonSource[] = [];
  for (let i = 0; i < input.candidateIds.length; i++) {
    const playerId = input.candidateIds[i];
    const sources = trialComparisonEvidence(state, playerId, vacancy.position);
    const requested = input.sourceIds?.[i];
    const source = requested ? sources.find(s => s.sourceId === requested) : sources[0];
    if (requested && !source) return state;
    if (source) {
      const { season, week, sourceId, observer, detail } = source;
      sourceRefs.push({ playerId, season, week, sourceId, observer, detail });
    }
  }
  const reason = input.reason.trim();
  const old = state.trialComparisons?.[vacancy.id];
  if (old?.preferredId === input.preferredId && old.reason === reason && old.candidateIds.every((id,i) => id === input.candidateIds[i])
    && old.sourceRefs.length === sourceRefs.length && old.sourceRefs.every((s,i) => s.sourceId === sourceRefs[i].sourceId)) return state;
  const record: TrialComparisonRecord = { vacancyId: vacancy.id, candidateIds: [...input.candidateIds], preferredId: input.preferredId, reason,
    clubId: vacancy.clubId, position: vacancy.position, reviewerId: state.scout.id, season: state.currentSeason, week: state.currentWeek, sourceRefs };
  return { ...state, trialComparisons: { ...state.trialComparisons, [vacancy.id]: record } };
}
