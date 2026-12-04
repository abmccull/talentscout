import type { GameState, MatchPlayerStats, Observation, ReflectionJournalEntry } from "../core/types";
import { isWeekPlanningLocked } from "../core/quickScout";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";

import { FOLLOW_UP_QUESTIONS, type FollowUpQuestionId, type FollowUpReading } from "./watchQuestionDefinitions";
import { questionRole } from "./trialRoleQuestions";
import { returnEstimateBasis, returnWatchBrief } from "./returnWatchDecision";
import { rangeAttribute } from "../finance/fixtureObservationFocus";
import { documentedRoleAction, recordedRoleAction } from "./trialRoleEvidence";
export { FOLLOW_UP_QUESTIONS, watchQuestionLens, type FollowUpQuestion, type FollowUpQuestionId } from "./watchQuestionDefinitions";

// Older match, film and delegated receipts use different prefixes for the same football.
const footballKey = (source: string) => source.replace(/^ordinary-visit\/\d+\/\d+\//,"").replace(/^(?:fixture|match):/,"");
export function returnSourceKey(read: FollowUpReading) {
  return footballKey(read.footballSourceId ?? read.sourceId);
}

export function questionReadings(state: GameState, playerId: string, question: FollowUpQuestionId): FollowUpReading[] {
  const history = state.followUpWatchHistory?.[playerId]?.[question] ?? [];
  const active = state.followUpQuestions?.[playerId];
  const old = active?.question === question ? [active.previous,active.latest] : [];
  const unique = new Map<string,FollowUpReading>();
  for (const read of [...history,...old]) if (read) unique.set(returnSourceKey(read),read);
  return [...unique.values()].sort((a,b) => a.season-b.season || a.week-b.week);
}

function remember(state: GameState, id: string, q: FollowUpQuestionId, rows: FollowUpReading[]): GameState {
  if (!rows.length) return state;
  return { ...state, followUpWatchHistory: { ...state.followUpWatchHistory,
    [id]: { ...state.followUpWatchHistory?.[id], [q]:rows } } };
}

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
    return { ...remember(state,playerId,previous.question,questionReadings(state,playerId,previous.question)), followUpQuestions: remaining };
  }
  const known = knownScoutingIds(state);
  const briefPosition = questionRole(question);
  const disputed = rangeAttribute(question);
  const onPublishedSheet = state.schedule.activities.some(slot =>
    slot?.identifiableYouthIds?.includes(playerId) || slot?.hostIntroductions?.includes(playerId));
  if (!Object.hasOwn(FOLLOW_UP_QUESTIONS, question) || person.isRetired || state.retiredPlayerIds?.includes(playerId)
    || (!onPublishedSheet && !known.has(playerId) && !known.has(person.unsignedYouth?.id ?? "")) || (question === "keeperHandling" && person.player.position !== "GK")
    || (briefPosition && person.player.position !== briefPosition && !person.player.secondaryPositions?.includes(briefPosition))
    || (disputed && !state.finances?.staffWorkProducts.some(work => work.playerId === playerId
      && work.fixtureVisit?.attribute === disputed && work.fixtureVisit.disagreement))) return state;
  const archived = previous ? remember(state,playerId,previous.question,questionReadings(state,playerId,previous.question)) : state;
  const receipts = questionReadings(archived,playerId,question);
  const earlier = receipts.findLast(row => !!row.evidenceId) ?? receipts.at(-1);
  const brief = returnWatchBrief(archived,playerId);
  const basis = brief?.question === question && !earlier ? returnEstimateBasis(state,playerId,brief) : undefined;
  const priorSourceIds = new Set<string>();
  for (const obs of Object.values(state.observations)) {
    if (obs.playerId === playerId && obs.scoutId === state.scout.id) priorSourceIds.add(footballKey(obs.watchSourceId ?? obs.matchId ?? obs.sourceSessionId ?? obs.activityInstanceId ?? obs.id));
  }
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    if (entry.playerIds?.includes(playerId) || entry.fieldworkRoster?.includes(playerId)) priorSourceIds.add(footballKey(entry.watchSourceId ?? "session:" + entry.id));
  }
  for (const work of state.finances?.staffWorkProducts ?? []) {
    if (work.playerId === playerId && work.fixtureVisit) priorSourceIds.add(footballKey(work.fixtureVisit.originalWatchSourceId ?? work.fixtureVisit.id));
  }
  return { ...archived, followUpQuestions: { ...state.followUpQuestions,
    [playerId]: { question, opened: { season: state.currentSeason, week: state.currentWeek },
      ...(priorSourceIds.size && {priorSourceIds:[...priorSourceIds]}),
      ...(brief && (brief.question === question || briefPosition) && {commissionedFrom:brief.sourceId}),
      ...(basis && {basis}),
      ...(earlier && { previous: earlier }) } } };
}

/** One receipt per actual source. Once there is relevant evidence the owner decides whether to commission another look. */
export function recordFollowUpReading(state: GameState, playerId: string, question: FollowUpQuestionId, latest: FollowUpReading): GameState {
  const existing = state.followUpQuestions?.[playerId];
  if (!existing || existing.question !== question || existing.latest?.evidenceId
    || latest.season > state.currentSeason || (latest.season === state.currentSeason && latest.week > state.currentWeek)
    || latest.season < existing.opened.season || (latest.season === existing.opened.season && latest.week < existing.opened.week)) return state;
  const rows = questionReadings(state,playerId,question);
  const key = returnSourceKey(latest);
  if (existing.priorSourceIds?.includes(key) || rows.some(row => returnSourceKey(row) === key)) return state;
  const booked = state.schedule.activities.find(a => a?.returnAlternative && (a.watchQuestionPlayerId === playerId || a.targetId === playerId)
    && (a.targetId === key || (!!a.fieldFixtureSourceId && (a.fieldFixtureSourceId === latest.footballSourceId || a.fieldFixtureSourceId === latest.sourceId))
      || a.instanceId === latest.sourceId));
  const receipt = {...latest, ...(existing.commissionedFrom && {commissionedFrom:existing.commissionedFrom}),
    ...(booked?.returnAlternative && {otherWork:booked.returnAlternative.description})};
  return { ...remember(state,playerId,question,[...rows,receipt]), followUpQuestions: { ...state.followUpQuestions, [playerId]: { ...existing, latest:receipt } } };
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
    const match = observation.matchId ? after.fixtures[observation.matchId] : undefined;
    if (match && (match.week !== observation.week || (match.season !== undefined && match.season !== observation.season))) continue;
    const rating = match && after.matchRatings?.[match.id]?.[id];
    const stats = rating && rating.source === "attended" && !journal && (rating.witnessedStats ?? rating.stats);
    const matchDetail = stats && matchQuestionDetail(question.question, stats);
    const attribute = question.question === "firstTouch" ? "firstTouch" : rangeAttribute(question.question);
    const touch = attribute && observation.attributeReadings.find(r => r.attribute === attribute && r.confidence > 0
      && Number.isInteger(r.rangeLow) && Number.isInteger(r.rangeHigh));
    const marked = markedDetail(journal, id, question.question);
    const observed = !journal && documentedRoleAction(observation, question.question);
    const footage = match && !journal && rating?.source === "attended"
      ? match.attendedFilm?.filter(clip => clip.officialFixture?.id === match.id) : undefined;
    const recordedRole = recordedRoleAction(footage,id,question.question);
    const reception = question.question === "receivingPressure" && footage?.find(clip => clip.v === 3
      && clip.pressureReception?.receiverId === id && clip.actors.some(actor => actor.id === id && !actor.contextual));
    const outcome = reception && reception.v === 3 && reception.pressureReception?.outcome;
    const filmDetail = recordedRole ? "Recorded match footage · " + recordedRole.detail
      : outcome ? "Recorded match footage · " + ({turn:"The receiver turned away from the marker.",protect:"The receiver protected the ball from the marker.",
        heavy:"The receiver's touch left the ball loose under pressure."} as const)[outcome] : undefined;
    const detail = marked?.detail || observed || filmDetail || matchDetail || (touch && "Your field estimate for "
      + touch.attribute.replace(/([A-Z])/g," $1").toLowerCase() + " was " + touch.rangeLow + "–" + touch.rangeHigh + "/20.");
    state = recordFollowUpReading(state, id, question.question, {
      season: observation.season, week: observation.week, sourceId: observation.watchSourceId ?? observation.matchId ?? observation.activityInstanceId ?? observation.id,
      ...(observation.matchId && {footballSourceId:observation.matchId}),
      observer: "You", place: match ? after.clubs[match.homeClubId].shortName + " v " + after.clubs[match.awayClubId].shortName : observation.context.replace(/([A-Z])/g," $1").toLowerCase(),
      ...(marked?.evidenceId ? { evidenceId: marked.evidenceId } : !marked && detail ? { evidenceId: observation.id } : {}),
      ...(journal?.watchedDayIndex !== undefined && before.schedule.activities[journal.watchedDayIndex]?.returnAlternative &&
        {otherWork:before.schedule.activities[journal.watchedDayIndex]!.returnAlternative!.description}),
      ...(!marked && !observed && !filmDetail && !matchDetail && touch && {estimate:{attribute:touch.attribute,low:touch.rangeLow!,high:touch.rangeHigh!}}),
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
