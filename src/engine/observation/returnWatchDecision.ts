import type { Activity, GameDate, GameState } from "../core/types";
import { ACTIVITY_SLOT_COSTS, canScheduleActivity } from "../core/calendar";
import { gameDateOrdinal } from "../core/gameDate";
import { getAttendableFixture } from "../world/fixtures";
import { continentalVisitRestriction, CONTINENTAL_MATCH_DAY } from "../world/continentalCompetition";
import { getScoutHomeCountry, isScoutAbroad } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";
import { isUnannotatedBookmark } from "./frameComparison";
import { readArchivedObservationSituation } from "./archivedSituationText";
import { getReturnWatchAlternative } from "./eyeTestFollowUp";
import { trialRoleQuestion, vacancyBrief } from "./trialRoleQuestions";
import { disputedAttributeQuestion, rangeAttribute } from "../finance/fixtureObservationFocus";
import type { FollowUpQuestionId, FollowUpReading } from "./watchQuestionDefinitions";

export interface ReturnWatchBrief {
  question: FollowUpQuestionId;
  source: string;
  sourceId: string;
  at: GameDate;
  reason: string;
}

export function returnEstimateBasis(state:GameState, playerId:string, brief:ReturnWatchBrief): FollowUpReading | undefined {
  const attribute = brief.question === "firstTouch" ? "firstTouch" : rangeAttribute(brief.question);
  if (!attribute) return;
  const obs = state.observations[brief.sourceId];
  const range = obs?.playerId === playerId && obs.scoutId === state.scout.id &&
    obs.attributeReadings.find(r => r.attribute === attribute && r.confidence > 0);
  if (range && range.rangeLow !== undefined && range.rangeHigh !== undefined) return {
    ...brief.at,sourceId:obs.watchSourceId ?? obs.matchId ?? obs.id, observer:"You",place:plain(obs.context),evidenceId:obs.id,
    estimate:{attribute,low:range.rangeLow,high:range.rangeHigh},detail:"Your estimate was " + range.rangeLow + "–" + range.rangeHigh + "/20.",
  };
  const work = state.finances?.staffWorkProducts.find(row => row.id === brief.sourceId && row.playerId === playerId);
  const visit = work?.fixtureVisit;
  if (work && visit?.attribute === attribute) return {...brief.at,sourceId:visit.originalWatchSourceId ?? visit.id,
    observer:work.employeeName,place:visit.groundName ?? "Field visit",evidenceId:work.id,estimate:{attribute,low:visit.low,high:visit.high},
    detail:"The estimate was " + visit.low + "–" + visit.high + "/20."};
}

const plain = (text: string) => text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** Select only material the agency actually holds. An invitation or a world rating cannot supply a prior read. */
export function returnWatchBrief(state: GameState, playerId: string): ReturnWatchBrief | undefined {
  const person = resolvePlayerEntity(state, playerId);
  if (!person || person.isRetired) return;
  const known = knownScoutingIds(state);
  if (!known.has(person.playerId) && !known.has(person.unsignedYouth?.id ?? "")) return;
  const id = person.playerId;
  const position = person.player.position;
  const role = trialRoleQuestion(position);
  const roleTest = "Watch the player " + vacancyBrief[position].request + ".";
  const notes: (ReturnWatchBrief & { priority: number })[] = [];
  for (const work of state.finances?.staffWorkProducts ?? []) {
    if (work.playerId !== id) continue;
    const visit = work.fixtureVisit;
    if (visit?.disagreement) {
      const attr = visit.attribute;
      const question = disputedAttributeQuestion(attr) ?? role;
      notes.push({ priority: 3, question, source: work.employeeName + " · " + (visit.groundName ?? "field report"), sourceId: work.id,
        at: { season: work.createdSeason, week: work.createdWeek },
        reason: work.employeeName + " estimated " + plain(attr) + " at " + visit.low + "–" + visit.high + "/20. " + visit.disagreement
          + " " + (work.limitation || roleTest) });
    } else if (work.signals.length) {
      notes.push({ priority: 1, question: role, source: work.employeeName + " · scout report", sourceId: work.id,
        at: { season: work.createdSeason, week: work.createdWeek }, reason: work.signals[0].statement + " " + roleTest });
    }
  }
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    const mark = entry.eyeTestMarks?.findLast(m => m.playerId === id && !m.contextual && !isUnannotatedBookmark(m));
    if (!mark) continue;
    const q = mark.interpretation;
    const question = q === "pressureResponse" || q === "preReceiveDecision" ? "receivingPressure" : role;
    notes.push({ priority: 2, question, at: entry, sourceId: mark.id, source: "Your touchline notebook",
      reason: mark.description + " " + (mark.nextTest.trim() || roleTest) });
  }
  for (const report of Object.values(state.reports ?? {})) {
    const test = report.evidenceAssessment?.nextTest;
    if (report.playerId !== id || !test) continue;
    notes.push({ priority: 2, question: test.questionId === "pressure" ? "receivingPressure" : role,
      sourceId: report.id, source: "Your filed report", at: {season: report.submittedSeason, week: report.submittedWeek},
      reason: [test.description, test.contextRequirement].filter(Boolean).join(" ") });
  }
  const profile = state.scout.primarySpecialization === "data" && state.statisticalProfiles?.[id];
  if (profile) {
    const attacking = ["RW","LW","CAM","ST"].includes(position);
    const attribute = attacking ? "assists" : "interceptions";
    const question = position === "GK" ? role : attacking ? "chanceCreation" : "defensiveIntervention";
    notes.push({ priority: 1, question, source: "Statistical profile", sourceId: ["profile",id,profile.season,profile.lastUpdated].join(":"),
      at: { season: profile.season, week: profile.lastUpdated }, reason: position === "GK"
        ? "The statistical profile records distribution. A cross will test the keeper’s decision to come or stay."
        : "The profile records " + profile.per90[attribute].toFixed(1) + " " + attribute + " per 90. "
          + (attacking ? "Watch who creates the opening before the shot." : "Watch the starting position before the interception.") });
  }
  const anomaly = state.scout.primarySpecialization === "data" && state.anomalyFlags?.findLast(flag => flag.playerId === id);
  if (anomaly) notes.push({priority:2,question:position === "GK" ? "keeperHandling" : ["RW","LW","ST","CAM"].includes(position)
    ? "chanceCreation" : "defensiveIntervention", at:anomaly, source:"Flagged in the database", sourceId:anomaly.id,
    reason:anomaly.description + " Watch the next match to see which actions explain the figures."});
  for (const observation of Object.values(state.observations ?? {})) {
    if (observation.playerId !== id || observation.scoutId !== state.scout.id) continue;
    const moment = observation.flaggedMoments?.at(-1)?.description;
    const range = observation.attributeReadings?.find(a => a.attribute === "firstTouch" && a.confidence > 0 && a.rangeLow !== undefined && a.rangeHigh !== undefined);
    const question = range ? "firstTouch" : observation.matchId
      ? position === "GK" ? "keeperHandling" : ["RW","LW","CAM","ST","CM"].includes(position) ? "chanceCreation" : "defensiveIntervention"
      : role;
    notes.push({ priority: 1, question, at: observation, sourceId: observation.id,
      source: "Your " + plain(observation.context), reason: range
        ? "Your first-touch estimate was " + range.rangeLow + "–" + range.rangeHigh + "/20. Compare the next reception, particularly if a marker arrives with the ball."
        : [moment ?? readArchivedObservationSituation(observation.situation, state.archivedObservationText)?.contextTags?.[0],
          question === "keeperHandling" ? "Watch the keeper's response to the next shot."
          : question === "chanceCreation" ? "Look for a pass that gives a teammate a shot." : question === "defensiveIntervention" ?
            "Watch the player's position before a tackle or interception." : roleTest].filter(Boolean).join(" ") });
  }
  const today = gameDateOrdinal({season:state.currentSeason,week:state.currentWeek});
  const history = state.followUpWatchHistory?.[id];
  const best = notes.filter(n => gameDateOrdinal(n.at) <= today && !history?.[n.question]?.some(r => r.evidenceId &&
    (r.commissionedFrom === n.sourceId || r.evidenceId === n.sourceId)))
    .sort((a,b) => b.priority - a.priority || gameDateOrdinal(b.at) - gameDateOrdinal(a.at))[0];
  return best && {question:best.question, source:best.source, sourceId:best.sourceId,
    at:{season:best.at.season,week:best.at.week}, reason:best.reason};
}

/** An existing club assignment keeps its named subject when a scout adds a return question. */
export function allowsReservationFocus(state: GameState, activity: Activity, playerId: string): boolean {
  if (activity.watchQuestionPlayerId && activity.watchQuestionPlayerId !== playerId) return false;
  if (!activity.seniorCallId) return true;
  const call = state.finances?.seniorScoutingCall;
  return !!call && call.id === activity.seniorCallId && !call.closed && !call.nominationId
    && call.playerId === playerId && !!activity.targetId && call.fixtureIds.includes(activity.targetId)
    && gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }) <= gameDateOrdinal(call.expires);
}

export function ownerReturnFixtureDay(state: GameState, fixtureId: string): number | undefined {
  const fixture = getAttendableFixture(state, fixtureId);
  if (!fixture || state.scout.primarySpecialization === "youth" || fixture.simulationDetail === "abstract"
    || state.finances?.ordinaryFixtureBookings?.some(book => book.eventId === fixtureId && book.mode !== "coAttend")
    || continentalVisitRestriction(state, fixture, CONTINENTAL_MATCH_DAY)) return;
  const location = isScoutAbroad(state.scout,state.currentWeek,state.currentSeason) ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout);
  if (normalizeCountryKey(fixture.continentalHostCountry ?? state.leagues[fixture.leagueId]?.country) !== normalizeCountryKey(location)) return;
  const earliest = state.schedule.decisionProgress?.day ?? 0;
  const booked = state.schedule.activities.findIndex((a,i) => i >= earliest && a?.type === "attendMatch" && a.targetId === fixtureId);
  if (booked >= 0) return booked;
  const activity: Activity = {type:"attendMatch", slots:ACTIVITY_SLOT_COSTS.attendMatch,targetId:fixtureId,description:"Match"};
  const day = state.schedule.activities.findIndex((_,day) => day >= earliest && (!fixture.continentalHostCountry || day === CONTINENTAL_MATCH_DAY)
    && canScheduleActivity(state.schedule,activity,day,state.scout));
  return day >= 0 ? day : undefined;
}

/** A real, still-bookable use of the same working day. A full calendar is never displaced automatically. */
export function returnDayAlternative(state: GameState, available: readonly Activity[], playerId: string, day: number, fixtureId?: string): Activity | undefined {
  const options = available.filter(a => canScheduleActivity(state.schedule,a,day,state.scout));
  const club = resolvePlayerEntity(state,playerId)?.player.clubId;
  for (const a of options) {
    const id = a.type === "attendMatch" && a.targetId;
    if (!id || id === fixtureId || ownerReturnFixtureDay(state,id) === undefined || state.schedule.activities.some(s => s?.targetId === id)) continue;
    const fixture = state.fixtures[id];
    if (fixture.homeClubId === club || fixture.awayClubId === club || (fixture.continentalHostCountry && day !== CONTINENTAL_MATCH_DAY)) continue;
    const match = state.clubs[fixture.homeClubId].name + " v " + state.clubs[fixture.awayClubId].name;
    const prospect = state.watchlist.map(key => state.players[key]).find(player =>
      player && player.id !== playerId && state.watchlistTags?.[player.id] !== "passedForNow"
      && !state.retiredPlayerIds?.includes(player.id)
      && (player.clubId === fixture.homeClubId || player.clubId === fixture.awayClubId));
    const description = prospect ? `${match} · ${prospect.firstName} ${prospect.lastName} is on your watchlist` : match;
    return { ...a, description };
  }
  return getReturnWatchAlternative(options,playerId)
    ?? options.find(a => ["databaseQuery","statsBriefing","schoolMatch","streetFootball","scoutingMission"].includes(a.type)
      && !a.targetPool?.length);
}

export function compareReturnReadings(previous: FollowUpReading | undefined, latest: FollowUpReading): string {
  if (!latest.evidenceId) return "Still open. This visit added no answer to the question.";
  if (latest.direction === "mixed") return "This visit contains both a strength and a concern.";
  if (latest.direction === "supports" || latest.direction === "concerns") {
    if (previous?.evidenceId && previous.direction && previous.direction !== "mixed") {
      if (previous.direction !== latest.direction) return "The two visits point in different directions.";
      return latest.direction === "supports" ? "Both visits support this part of the role." : "Both visits raise the same concern.";
    }
    return latest.direction === "supports" ? "This action supports the case." : "This action raises a concern.";
  }
  if (!previous?.evidenceId) return "First evidence for this question.";
  const before = previous.estimate, after = latest.estimate;
  if (before && after && before.attribute === after.attribute) {
    return before.low > after.high || after.low > before.high
      ? "The two estimates disagree. Keep both ranges in view."
      : "The estimates overlap across two independent visits.";
  }
  return latest.detail === previous.detail ? "A different visit repeated the earlier evidence." : "A different visit added evidence. Compare the two accounts.";
}
