import type { GameState, MatchPlayerStats, Observation, ReflectionJournalEntry } from "../core/types";
import { isWeekPlanningLocked } from "../core/quickScout";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";

import { FOLLOW_UP_QUESTIONS, type FollowUpQuestionId, type FollowUpReading } from "./watchQuestionDefinitions";
import { questionRole } from "./trialRoleQuestions";
import { documentedRoleAction, recordedRoleAction } from "./trialRoleEvidence";
export { FOLLOW_UP_QUESTIONS, watchQuestionLens, type FollowUpQuestion, type FollowUpQuestionId } from "./watchQuestionDefinitions";

export function setFollowUpQuestion(state: GameState, id: string, question: FollowUpQuestionId | null): GameState {
  if (isWeekPlanningLocked(state) || state.activeObservationSession) return state;
  const person = resolvePlayerEntity(state, id);
  if (!person) return state;
  const playerId = person.playerId;
  const previous = state.followUpQuestions?.[playerId];
  if (question === previous?.question && !previous.latest?.evidenceId) return state;
  if (question === null) {
    if (!previous) return state;
    const { [playerId]: _closed, ...remaining } = state.followUpQuestions!;
    return { ...state, followUpQuestions: remaining };
  }
  const known = knownScoutingIds(state);
  const briefPosition = questionRole(question);
  const onPublishedSheet = state.schedule.activities.some(slot =>
    slot?.identifiableYouthIds?.includes(playerId) || slot?.hostIntroductions?.includes(playerId));
  if (!Object.hasOwn(FOLLOW_UP_QUESTIONS, question) || person.isRetired || state.retiredPlayerIds?.includes(playerId)
    || (!onPublishedSheet && !known.has(playerId) && !known.has(person.unsignedYouth?.id ?? "")) || (question === "keeperHandling" && person.player.position !== "GK")
    || (briefPosition && person.player.position !== briefPosition && !person.player.secondaryPositions?.includes(briefPosition))) return state;
  return { ...state, followUpQuestions: { ...state.followUpQuestions,
    [playerId]: { question, opened: { season: state.currentSeason, week: state.currentWeek },
      ...(question === previous?.question && previous.latest && { previous: previous.latest }) } } };
}

/** One receipt per actual source. Once there is relevant evidence the owner decides whether to commission another look. */
export function recordFollowUpReading(state: GameState, playerId: string, question: FollowUpQuestionId, latest: FollowUpReading): GameState {
  const existing = state.followUpQuestions?.[playerId];
  if (!existing || existing.question !== question || existing.latest?.evidenceId || existing.latest?.sourceId === latest.sourceId || existing.previous?.sourceId === latest.sourceId
    || latest.season > state.currentSeason || (latest.season === state.currentSeason && latest.week > state.currentWeek)
    || latest.season < existing.opened.season || (latest.season === existing.opened.season && latest.week < existing.opened.week)) return state;
  return { ...state, followUpQuestions: { ...state.followUpQuestions, [playerId]: { ...existing, latest } } };
}

/** Only count actions recorded for this player in this match. A zero supplies no opportunity-level evidence. */
export function matchQuestionDetail(question: FollowUpQuestionId, stats: MatchPlayerStats | undefined) {
  if (!stats) return;
  const actions: Partial<Record<FollowUpQuestionId, readonly [number | undefined, string][]>> = {
    chanceCreation: [[stats.keyPasses, "key passes"], [stats.assists, "assists"]],
    defensiveIntervention: [[stats.tackles, "tackles"], [stats.interceptions, "interceptions"]],
    keeperHandling: [[stats.saves, "saves"]],
  };
  const line = actions[question]?.filter(([n]) => Number.isInteger(n) && Number(n) > 0).map(([n, label]) => label + " " + n);
  return line?.length ? "Match record · " + line.join(", ") + "." : undefined;
}

const fieldContexts = new Set<Observation["context"]>(["liveMatch","followUpSession","schoolMatch","streetFootball",
  "grassrootsTournament","youthFestival","youthTournament","trainingGround","academyVisit","academyTrialDay","reserveMatch","trialMatch","agentShowcase"]);

export function markedDetail(entry: Pick<ReflectionJournalEntry, "eyeTestMarks" | "eyeTestClips"> | undefined, playerId: string, question: FollowUpQuestionId) {
  let withheld: { evidenceId?: string; detail: string } | undefined;
  for (const mark of entry?.eyeTestMarks ?? []) {
    if (mark.contextual || mark.playerId !== playerId) continue;
    const clip = entry?.eyeTestClips?.find(c => c.id === mark.clipId);
    if (!clip || clip.v === 1) continue;
    const t = mark.atSeconds ?? mark.frameIndex * 2;
    // Attribute only the actor's already visible action to a marked frame.
    const event = clip.events.findLast(e => e.actorId === playerId && e.at <= t && t - e.at <= 1.95);
    const receiving = event?.kind === "receive";
    const underPressure = receiving && mark.supported.includes("pressureResponse");
    const shirt = clip.actors.find(a => a.id === playerId);
    const lastBall = clip.ballTravel.findLast(ball => ball.toId === playerId && ball.end <= t && t - ball.end <= 1.2);
    const lastPasser = lastBall && clip.actors.find(a => a.id === lastBall.fromId);
    const intervening = lastPasser && shirt && lastPasser.side !== shirt.side;
    const keeper = shirt?.position === "GK" && (event?.capture === "save" || event?.capture === "saveAttempt");
    const shot = clip.events.findLast(e => e.capture === "shoot" && e.at <= t && t - e.at <= 1.2);
    const shotPass = shot && clip.ballTravel.findLast(b => b.toId === shot.actorId && b.end <= shot.at);
    const createdChance = shot && shot.actorId !== playerId && shotPass?.fromId === playerId
      && clip.actors.some(a => a.id === shot.actorId && a.side === shirt?.side);
    if (recordedRoleAction([clip], playerId, question, t) || (question === "firstTouch" && receiving) || (question === "receivingPressure" && underPressure)
      || (question === "chanceCreation" && createdChance) || (question === "defensiveIntervention" && intervening) || (question === "keeperHandling" && keeper)) {
      if (mark.interpretation === "noConclusion" || mark.reaction === "needs_more_data" || !mark.supported.includes(mark.interpretation)) {
        withheld = { detail: mark.description + " Your note left this question open." };
        continue;
      }
      return { evidenceId: mark.id, detail: mark.description };
    }
  }
  return withheld;
}

/** Consume only newly filed firsthand material. Old reports, calendars and public scorelines alone cannot settle a question. */
export function recordOwnerFollowUps(before: GameState, after: GameState): GameState {
  if (!before.followUpQuestions || !Object.keys(before.followUpQuestions).length) return after;
  let state = after;
  for (const observation of Object.values(after.observations)) {
    const id = observation.playerId;
    const question = before.followUpQuestions[id];
    if (!question || question.latest?.evidenceId || before.observations[observation.id] || observation.scoutId !== before.scout.id
      || !fieldContexts.has(observation.context) || !(observation.matchId || observation.sourceSessionId || observation.activityInstanceId)) continue;
    const journal = observation.sourceSessionId ? after.reflectionJournal?.[observation.sourceSessionId] : undefined;
    if (observation.context === "followUpSession" && !observation.eyeTestMarkIds?.length && !journal?.eyeTestMarks?.length
      && !before.schedule.activities.some(slot => slot?.observationGround && slot.targetId === id && slot.type === "followUpSession")) continue;
    const match = observation.matchId && after.fixtures[observation.matchId];
    if (match && (match.week !== observation.week || (match.season !== undefined && match.season !== observation.season))) continue;
    const rating = match && after.matchRatings?.[match.id]?.[id];
    const stats = rating && rating.source === "attended" && !journal && (rating.witnessedStats ?? rating.stats);
    const matchDetail = stats && matchQuestionDetail(question.question, stats);
    const touch = question.question === "firstTouch" && observation.attributeReadings.find(r => r.attribute === "firstTouch" && r.confidence > 0
      && Number.isInteger(r.rangeLow) && Number.isInteger(r.rangeHigh));
    const marked = markedDetail(journal, id, question.question);
    const observed = !journal && documentedRoleAction(observation, question.question);
    const detail = marked?.detail || observed || matchDetail || (touch && "Your field estimate for first touch was " + touch.rangeLow + "–" + touch.rangeHigh + "/20.");
    state = recordFollowUpReading(state, id, question.question, {
      season: observation.season, week: observation.week, sourceId: observation.watchSourceId ?? observation.matchId ?? observation.activityInstanceId ?? observation.id,
      observer: "You", place: match ? after.clubs[match.homeClubId].shortName + " v " + after.clubs[match.awayClubId].shortName : observation.context.replace(/([A-Z])/g," $1").toLowerCase(),
      ...(marked?.evidenceId ? { evidenceId: marked.evidenceId } : !marked && detail ? { evidenceId: observation.id } : {}),
      detail: detail || "This watch produced no recorded action that answers the question.",
    });
  }
  for (const entry of Object.values(after.reflectionJournal ?? {})) {
    if (before.reflectionJournal?.[entry.id] || !entry.attendedPassages?.length || entry.watchedDayIndex === undefined) continue;
    const slot = before.schedule.activities[entry.watchedDayIndex];
    const id = slot?.fieldVisitReturn && slot.targetId;
    const question = id && before.followUpQuestions[id];
    if (!id || !question || !entry.fieldworkRoster?.includes(id) || !entry.watchSourceId) continue;
    state = recordFollowUpReading(state, id, question.question, { sourceId: entry.watchSourceId, observer: "You",
      place: slot?.observationGround?.groundName ?? "Return visit", season: entry.season, week: entry.week,
      detail: "You attended the return game. No marked passage answered this question." });
  }
  return state;
}
