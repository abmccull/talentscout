import type { Activity, FinancialRecord, GameState, PlayerMatchRating, TournamentEvent } from "../core/types";
import { officialStaffWitness, localStaffFixture, localStaffWitness } from "./fixtureWitness";
import { questionRole } from "../observation/trialRoleQuestions";
import { rangeAttribute } from "./fixtureObservationFocus";
import { describeRolePassage, rolePassageAnswers } from "../match/rolePassages";
import { getWeekFixtureIds } from "../core/gameDate";
import { getFixtureCoverageOptions, getStandingFixtureCover, settleFixtureCoverage, type CoverageFixture } from "./fixtureCoverage";
import { resolveScoutPerkModifiers } from "../specializations/perks";
import { getTournamentVisitCosts } from "./tournamentVisitCosts";
import { hasTerritoryAccess, markTerritoryAttendance, trialIsOpen } from "./territoryTrials";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { normalizeCountryKey } from "@/lib/country";
import { hasWeeklyFixtureDuty } from "./staffAttendance";
import { createRNG } from "../rng";
import { getScoutHomeCountry, isScoutAbroad } from "../world/travel";
import { getContactCoverageCountry } from "../network/contacts";
import { delegableFieldVisits, type CoveredFieldSource } from "./fieldFixtureHandoff";
import { removeActivity } from "../core/calendar";
import { CONTINENTAL_MATCH_DAY } from "../world/continentalCompetition";
import { FOLLOW_UP_QUESTIONS, matchQuestionDetail, recordFollowUpReading, type FollowUpQuestionId } from "../observation/followUpQuestions";

export interface OrdinaryCoverageEvent {
  id: string;
  label: string;
  country: string;
  type: Activity["type"];
  handoff?: ReturnType<typeof delegableFieldVisits>[number];
  fixedDay?: number;
}
export interface OrdinaryFixtureBooking extends CoverageFixture {
  eventId: string;
  mode?: "delegate" | "coAttend";
  /** A visit commissioned for this named backing case. Removed if the appointment is cancelled. */
  backingCaseId?: string;
  backingClubId?: string;
  label: string;
  observerId: string;
  observerName: string;
  observerKind: "associate" | "employee";
  fee: number;
  expenses: number;
  specificPlayer: boolean;
  question?: FollowUpQuestionId;
  standing?: boolean;
  fieldSource?: CoveredFieldSource;
  /** The observer owns their own booking even if the owner later frees that diary slot. */
  sharedGround?: Activity["observationGround"];
  originalSlots?: Activity[];
}
type TeamSheet = (state: GameState, activity: Activity, day: number) => Activity;

/** Published team fixtures can be browsed abroad. A local introduction is required to buy cover there. */
export function canHireOrdinaryAssociate(state: GameState, visit: CoverageFixture) {
  const country = normalizeCountryKey(visit.country);
  if (!country) return false;
  return normalizeCountryKey(getScoutHomeCountry(state.scout)) === country
    || (isScoutAbroad(state.scout, state.currentWeek, state.currentSeason) && normalizeCountryKey(state.scout.travelBooking?.destinationCountry) === country)
    || state.finances?.satelliteOffices.some(o => normalizeCountryKey(o.region) === country)
    || state.finances?.territoryTrials?.some(t => normalizeCountryKey(t.country) === country && trialIsOpen(state,t))
    || (!!visit.tournamentId && state.finances?.tournamentAccreditations?.includes(visit.tournamentId))
    || Object.values(state.contacts ?? {}).some(c => !c.dormant && c.relationship >= 40
      && !["journalist","agent","youthAgent"].includes(c.type) && getContactCoverageCountry(c) === country);
}

export function ordinaryFixtureObservers(state: GameState, visit: CoverageFixture) {
  const local = canHireOrdinaryAssociate(state,visit);
  return getFixtureCoverageOptions(state,visit).filter(o => o.kind === "employee" || local);
}

function permitsCoverage(state: GameState) {
  return state.scout.careerPath === "independent" && state.finances?.careerPath === "independent"
    && state.finances?.agencySolvency?.status !== "bankrupt";
}

function competitionEvent(state: GameState, t: TournamentEvent): OrdinaryCoverageEvent | undefined {
  if (t.attended || t.season !== state.currentSeason || !t.discovered || t.startWeek > state.currentWeek || t.endWeek < state.currentWeek) return;
  // Private leagues and self-hosted showcases require their own organizer/attendance workflow.
  if (t.sourceLeagueId || t.category === "agencyShowcase") return;
  if (t.territoryTrialId && !state.finances?.territoryTrials?.some(trial => trial.id === t.territoryTrialId && trialIsOpen(state, trial))) return;
  const grassroots = t.prestige === "local" || t.prestige === "regional";
  if (!hasTerritoryAccess(state, t.id) && !(grassroots ? resolveScoutPerkModifiers(state.scout).hasGrassrootsAccess : state.scout.careerTier >= 2)) return;
  return { id: t.id, label: t.name, country: t.country, type: grassroots ? "grassrootsTournament" : "youthFestival" };
}

/** Only published fixtures have a stable match identity that can survive a career reload. */
export function ordinaryCoverageEvents(state: GameState): OrdinaryCoverageEvent[] {
  if (!permitsCoverage(state)) return [];
  const events: OrdinaryCoverageEvent[] = delegableFieldVisits(state, true).map(h => ({
    id:h.eventId, fixedDay:h.day, label:h.activity.observationGround!.groundName + " · your " + h.activity.description,
    country:h.activity.observationGround!.country, type:h.activity.type, handoff:h,
  }));
  for (const t of Object.values(state.youthTournaments ?? {})) {
    const event = competitionEvent(state, t);
    if (event && !events.some(row => row.id === event.id)) events.push(event);
  }
  for (const id of getWeekFixtureIds(state.fixtures, state.currentSeason, state.currentWeek)) {
    if (events.some(event => event.handoff && event.id === id)) continue;
    const fixture = state.fixtures[id];
    const home = state.clubs[fixture.homeClubId], away = state.clubs[fixture.awayClubId];
    const country = fixture.continentalHostCountry ?? state.leagues[home?.leagueId]?.country ?? state.leagues[fixture.leagueId]?.country;
    if (!home || !away || !country || fixture.played) continue;
    const fixedDay = fixture.continentalHostCountry ? CONTINENTAL_MATCH_DAY : undefined;
    if (fixedDay !== undefined && fixedDay < (state.schedule.decisionProgress?.day ?? 0)) continue;
    const cup = fixture.continentalHostCountry && state.continentalCompetitions?.find(c => c.id === fixture.leagueId && c.season === fixture.season);
    events.push({ id, label: home.name + " v " + away.name + (cup ? " · " + cup.name : ""), country, fixedDay, type: "attendMatch" });
  }
  return events;
}

function ownerBooked(state: GameState, eventId: string) {
  return state.schedule.activities.some(slot => slot?.targetId === eventId && slot.observationGround);
}

export function ordinaryFixtureVisit(state: GameState, event: OrdinaryCoverageEvent, day: number, sheet: TeamSheet) {
  if (!Number.isInteger(day) || day < (state.schedule.decisionProgress?.day ?? 0) || day > 6 || (!event.handoff && ownerBooked(state, event.id))) return;
  if (event.fixedDay !== undefined && event.fixedDay !== day) return;
  const booked = event.handoff?.activity ?? sheet(state, { type: event.type, slots: 1, targetId: event.id, description: event.label }, day);
  const roster = booked.groundRoster?.filter(id => {
    const p = resolvePlayerEntity(state, id);
    return p && !p.player.injured && !p.isRetired && !p.unsignedYouth?.placed;
  });
  if (!roster?.length || !booked.observationGround) return;
  const tournament = state.youthTournaments?.[event.id];
  const watchlist = new Set(state.watchlist ?? []);
  const rng = createRNG([state.seed, event.id, state.currentSeason, state.currentWeek, day, "field-assignment"].join("/"));
  const known = roster.filter(id => watchlist.has(id));
  const playerId = rng.pick(known.length ? known : roster);
  const visit: CoverageFixture = { id: ["ordinary-visit", state.currentSeason, state.currentWeek, event.id].join("/"),
    season: state.currentSeason, week: state.currentWeek, day, country: booked.observationGround.country, groundId: booked.observationGround.groundId,
    groundName: booked.observationGround.groundName, roster, playerId,
    ...(tournament && { tournamentId: tournament.id, participantCountries: tournament.participantCountries }),
    sourceKind: "discovery" };
  // A local delegate still incurs a field trip. Travel and admission published by the organizer replace the basic travel allowance.
  const listedCosts = tournament ? getTournamentVisitCosts(state, tournament) : [];
  const expenses = listedCosts.reduce((sum, item) => sum - item.amount, tournament?.travelCost ? 0 : 45);
  return { visit, expenses };
}

export function bookOrdinaryFixture(state: GameState, eventId: string, day: number, observerId: string, playerId: string | undefined,
  sheet: TeamSheet, standing = false, mode: "delegate" | "coAttend" = "delegate"): GameState {
  const f = state.finances;
  if (!f || state.schedule.completed || f.ordinaryFixtureBookings?.some(row => row.eventId === eventId)) return state;
  const event = ordinaryCoverageEvents(state).find(row => row.id === eventId);
  if (!event || (mode === "coAttend" && (!event.handoff || standing)) || (mode === "delegate" && event.handoff?.sharedOnly)) return state;
  const details = ordinaryFixtureVisit(state, event, day, sheet);
  if (!details) return state;
  const { visit, expenses } = details;
  const pending = playerId && state.followUpQuestions?.[playerId];
  if (playerId && (!(pending || state.watchlist?.includes(playerId) || event.handoff?.publicFocus.includes(playerId)) || !visit.roster?.includes(playerId))) return state;
  const observer = ordinaryFixtureObservers(state, visit).find(row => row.id === observerId);
  const reserved = (f.ordinaryFixtureBookings ?? []).reduce((sum, row) => sum + row.fee + row.expenses, 0);
  if (!observer || f.balance - reserved < observer.fee + expenses) return state;
  const booking: OrdinaryFixtureBooking = { ...visit, eventId, mode, label: event.label, playerId: playerId ?? visit.playerId,
    specificPlayer: !!playerId, observerId, observerName: observer.name, observerKind: observer.kind, fee: observer.fee, expenses, standing,
    ...(mode === "coAttend" && event.handoff && {sharedGround:event.handoff.activity.observationGround}),
    ...(pending && !pending.latest?.evidenceId && { question: pending.question }),
    ...(event.handoff && { fieldSource:event.handoff.source, originalWatchSourceId:event.handoff.source.id,
      originalSlots:mode === "coAttend" ? undefined : event.handoff.source.occupiedDays.map(i => {
        const { targetPool: _choices, ...original } = state.schedule.activities[i]!;
        return original;
      }) }) };
  const replaceOwner = event.handoff && mode === "delegate";
  const schedule = replaceOwner ? removeActivity(state.schedule, event.handoff!.day) : state.schedule;
  if (replaceOwner && schedule === state.schedule) return state;
  return { ...state, schedule, finances: { ...f, ordinaryFixtureBookings: [...(f.ordinaryFixtureBookings ?? []), booking] } };
}

export function cancelOrdinaryFixture(state: GameState, id: string): GameState {
  const entries = state.finances?.ordinaryFixtureBookings;
  const visit = entries?.find(v => v.id === id);
  if (!visit || !entries || state.schedule.completed || visit.day < (state.schedule.decisionProgress?.day ?? 0)) return state;
  const source = visit.originalWatchSourceId;
  if (state.fixtures[visit.eventId]?.played || state.activeFixtureWatch?.fixtureId === visit.eventId
    || (visit.mode === "coAttend" && source && (state.activeObservationSession?.watchSourceId === source ||
      Object.values(state.fieldVisitRosters ?? {}).some(v=>v.season===visit.season && v.week===visit.week && v.fixtureSourceId===source) ||
      Object.values(state.reflectionJournal ?? {}).some(v=>v.watchSourceId===source)))) return state;
  const prior = state.finances!.declinedStandingFixtures;
  const sameWeek = prior?.week === visit.week && prior.season === visit.season;
  let schedule = state.schedule;
  if (visit.originalSlots && visit.fieldSource?.occupiedDays.every(i => !schedule.activities[i])) {
    const activities = [...schedule.activities];
    visit.fieldSource.occupiedDays.forEach((i,j) => { activities[i] = visit.originalSlots![j]; });
    schedule = { ...schedule, activities };
  }
  return { ...state, schedule, finances: { ...state.finances!, ordinaryFixtureBookings: entries.filter(v => v !== visit),
    declinedStandingFixtures: { season: visit.season, week: visit.week, eventIds: [...new Set([...(sameWeek ? prior.eventIds : []), visit.eventId])] } } };
}

/** Apply the employee's existing regional instruction to an actual occupied field day. */
export function reserveOrdinaryClashes(state: GameState, sheet: TeamSheet): GameState {
  if (state.finances?.ordinaryFixtureBookings?.some(b => b.standing)) {
    const bookings = state.finances.ordinaryFixtureBookings;
    const keep = bookings.filter(b => {
      const assignment = state.finances!.employees.find(e => e.id === b.observerId)?.currentAssignment;
      return !b.standing || (!!state.schedule.activities[b.day]?.observationGround && !ownerBooked(state,b.eventId)
        && assignment?.coverFixtureClashes && normalizeCountryKey(assignment.targetRegion) === normalizeCountryKey(b.country));
    });
    if (keep.length !== bookings.length) state = { ...state, finances: { ...state.finances, ordinaryFixtureBookings: keep } };
  }
  if (!permitsCoverage(state) || !state.finances?.employees.some(e => e.currentAssignment?.coverFixtureClashes)) return state;
  const fieldDays = state.schedule.activities.flatMap((a, i) => a?.observationGround && i >= (state.schedule.decisionProgress?.day ?? 0) ? [i] : []);
  if (!fieldDays.length) return state;
  let next = state;
  const events = ordinaryCoverageEvents(state);
  const skipped = state.finances.declinedStandingFixtures;
  for (const e of state.finances.employees) {
    const assignment = e.currentAssignment;
    if (assignment?.type !== "scoutRegion" || !assignment.coverFixtureClashes || e.onLeave || e.activeTraining) continue;
    if (hasWeeklyFixtureDuty(next.finances, e.id, { season: state.currentSeason, week: state.currentWeek })) continue;
    for (const event of events) {
      if (event.handoff) continue;
      const day = event.fixedDay ?? fieldDays[0];
      if (!fieldDays.includes(day)) continue;
      if (skipped?.season === state.currentSeason && skipped.week === state.currentWeek && skipped.eventIds.includes(event.id)) continue;
      if (normalizeCountryKey(event.country) !== normalizeCountryKey(assignment.targetRegion)
        || ownerBooked(next, event.id) || next.finances?.ordinaryFixtureBookings?.some(b => b.eventId === event.id || b.observerId === e.id)) continue;
      const details = ordinaryFixtureVisit(next, event, day, sheet);
      if (!details || getStandingFixtureCover(next, details.visit)?.id !== e.id) continue;
      const result = bookOrdinaryFixture(next, event.id, day, e.id, undefined, sheet, true);
      if (result !== next) { next = result; break; }
    }
  }
  return next;
}

export function ordinaryCoverageCashEvents(f: FinancialRecord) {
  return (f.ordinaryFixtureBookings ?? []).map(b => ({ date: { season:b.season, week:b.week },
    label: b.observerName + " at " + b.label, amount: -(b.fee + b.expenses), requiresAvailableCash: true }));
}

/** Weekly match results determine who played. A proposed XI or an anonymous shirt cannot create evidence. */
export function settleOrdinaryFixtureWeek(before: GameState, after: GameState,
  played: readonly { id: string; playerRatings?: Record<string, Partial<PlayerMatchRating>> }[]): GameState {
  const bookings = after.finances?.ordinaryFixtureBookings;
  if (!bookings?.length) return after;
  let next = after;
  for (const b of bookings) {
    if (b.week !== before.currentWeek || b.season !== before.currentSeason) continue;
    const f = next.finances!;
    const tournament = before.youthTournaments?.[b.eventId];
    const live = { ...before, finances: f, observations: next.observations, discoveryRecords: next.discoveryRecords,
      fieldVisitRosters:next.fieldVisitRosters, reflectionJournal:next.reflectionJournal, scoutingCases:next.scoutingCases, reports:next.reports };
    const official = played.find(match => match.id === b.eventId);
    const recorded = official?.playerRatings ?? next.matchRatings?.[b.eventId];
    const physicalSource = b.originalWatchSourceId ?? (before.fixtures[b.eventId] ? "fixture:" + b.eventId : b.eventId);
    const sharedSlot = b.fieldSource && before.schedule.activities[b.fieldSource.occupiedDays[0]];
    const savedPitch: Activity | undefined = b.sharedGround && b.fieldSource ? {type:b.fieldSource.type,description:b.label,slots:1,
      observationGround:b.sharedGround,groundRoster:[...(b.roster ?? [])]} : undefined;
    const originalActivity = b.originalSlots?.[0] ?? (sharedSlot?.observationGround?.pitchId === b.fieldSource?.pitchId ? sharedSlot ?? undefined : undefined) ?? savedPitch;
    const field = !before.fixtures[b.eventId] && originalActivity ? localStaffFixture(before,originalActivity,physicalSource) : undefined;
    const entrants = field ? field.participants.flatMap(p=>p.playerId ? [p.playerId] : []) : b.roster ?? [];
    const roster = b.fieldSource && !before.fixtures?.[b.eventId] ? entrants.filter(id => {
      const person = resolvePlayerEntity(before,id);
      return person && !person.isRetired && !person.unsignedYouth?.placed && !person.player.injured;
    }) : tournament && (b.mode === "coAttend" || competitionEvent(before, tournament) && !next.youthTournaments?.[b.eventId]?.attended)
      ? b.roster ?? [] : Object.entries(recorded ?? {}).filter(([,r])=>r.minutesPlayed !== 0).map(([id])=>id);
    const alternatives = !b.specificPlayer ? roster.filter(id => resolvePlayerEntity(before, id)) : [];
    const prospect = roster.includes(b.playerId) ? b.playerId : alternatives.length ? createRNG(b.id).pick(alternatives) : undefined;
    const visit = { ...b, roster, playerId: prospect ?? b.playerId, sourceKind: b.specificPlayer ? undefined : b.sourceKind };
    const kickoffValid = !before.fixtures?.[b.eventId]?.continentalHostCountry || b.day === CONTINENTAL_MATCH_DAY;
    const canAttend = kickoffValid && permitsCoverage(live) && roster.length > 0 && f.balance >= b.fee + b.expenses
      && ordinaryFixtureObservers(live, visit).some(o => o.id === b.observerId);
    const rating = prospect ? recorded?.[prospect] : undefined;
    const witness = canAttend && prospect ? (before.fixtures[b.eventId] ? officialStaffWitness(physicalSource,prospect,rating?.fieldworkPassage)
      : localStaffWitness(field,prospect)) : undefined;
    const settled = canAttend && prospect ? settleFixtureCoverage(live, visit, b.observerId,
      { witness, recheck: b.specificPlayer, requestedFirstTouch: b.question === "firstTouch", requestedRole: b.question && questionRole(b.question),
        disputedAttribute:rangeAttribute(b.question),
        fixturePosition: rating?.fixturePosition, stats: rating?.stats }) : undefined;
    const paid = !!settled || (canAttend && !prospect && b.specificPlayer);
    let money = settled?.finances ?? f;
    if (paid) {
      const amount = b.expenses + (settled ? 0 : b.fee);
      money = { ...money, balance: money.balance - amount, transactions: [...money.transactions, {
        week: b.week, season: b.season, amount: -amount, category: "operatingCost", referenceId: b.id + "/attendance",
        description: b.observerName + " · " + b.label + (settled ? " · travel and admission" : " · attended, target did not play"),
        counterpartyId: b.observerId, territoryEventId: b.tournamentId, territoryCosts: [{ country: b.country, amount }],
        employeeCredit: { employeeId: b.observerId, kind: "otherCost", label: "Field visit" },
      }] };
    }
    const person = prospect ? resolvePlayerEntity(before, prospect) : undefined;
    const subject = person?.player;
    let feedback = settled && subject ? b.observerName + " returned a report on " + subject.firstName + " " + subject.lastName + ". " + settled.report.summary
      : paid ? b.observerName + " attended. The requested player did not play, so the visit produced no player assessment."
      : "The visit could not be completed. The assignment, matchday team sheet or available cash changed.";
    if (b.question) {
      const work = settled && money.staffWorkProducts.findLast(w => w.id === settled.report.id && w.playerId === b.playerId);
      const drill = person?.unsignedYouth?.localCoachNote;
      const coach = work?.signals.find(s => s.source === "networkCheck" && !f.staffWorkProducts.some(old => old.signals.some(prior => prior.id === s.id)));
      const coachMatches = (b.question === "receivingPressure" && drill?.action === "receive")
        || (b.question === "defensiveIntervention" && drill?.action === "intercept");
      const touch = work?.fixtureVisit;
      const requested = b.question === "firstTouch" ? "firstTouch" : rangeAttribute(b.question);
      const estimate = requested && touch?.attribute === requested ? {attribute:touch.attribute,low:touch.low,high:touch.high} : undefined;
      const passage = rating?.rolePassage;
      const seenRole = work && passage && rolePassageAnswers(passage, b.question) ? passage : undefined;
      const roleDetail = seenRole && subject && seenRole.minute + "′ · " + subject.firstName + " " + subject.lastName + " " + describeRolePassage(seenRole) + ".";
      const detail = work && (roleDetail || matchQuestionDetail(b.question, rating?.stats)
        || (estimate && "Field estimate for " + estimate.attribute.replace(/([A-Z])/g," $1").toLowerCase() + ": " + estimate.low + "–" + estimate.high + "/20."));
      const roleEstimate = touch && questionRole(b.question) && "Field estimate for " + touch.attribute.replace(/([A-Z])/g," $1").toLowerCase()
        + " was " + touch.low + "–" + touch.high + "/20. This visit produced no recorded action that answers the question.";
      const result = detail || roleEstimate || (settled ? "This visit produced no recorded action that answers the question."
        : paid ? "The player did not play." : "The observer could not complete the visit.");
      const coachContext = coachMatches && coach ? " The host also shared an earlier drill. " + coach.statement : "";
      feedback += " " + FOLLOW_UP_QUESTIONS[b.question] + " " + result + coachContext;
      next = recordFollowUpReading(next, b.playerId, b.question, { sourceId: b.id, season: b.season, week: b.week,
        footballSourceId: b.originalWatchSourceId ?? b.eventId,
        place: b.label, observer: b.observerName, detail: result + coachContext, ...(detail && work && { evidenceId: work.id }),
        ...(seenRole && roleDetail && { rolePassage: seenRole, direction: seenRole.completed ? "supports" : "concerns" }),
        ...(detail && !roleDetail && estimate && {estimate}) });
    }
    next = { ...next, finances: { ...money, ordinaryFixtureBookings: money.ordinaryFixtureBookings!.filter(row => row.id !== b.id) },
      inbox: [...next.inbox, { id: b.id + "/outcome", week: next.currentWeek, season: next.currentSeason, type: "feedback", title: b.label + " · fixture cover",
        body: feedback + (paid ? " Total cost £" + (b.fee + b.expenses) + "." : " No charge."), read: false, actionRequired: false }] };
    const backing = b.backingCaseId && next.prospectBacking?.[b.backingCaseId];
    if (backing && backing.playerId === b.playerId && !backing.history.some(h => h.sourceId === b.id + "/attendance")) {
      const cost = money.transactions.slice(f.transactions.length).reduce((sum,t) =>
        t.counterpartyId === b.observerId && (t.referenceId === b.id + "/attendance" || t.referenceId === "fixture-coverage:" + b.id) ? sum - t.amount : sum, 0);
      next = { ...next, prospectBacking: { ...next.prospectBacking, [backing.id]: { ...backing, history: [...backing.history, {
        date: {season:b.season,week:b.week}, kind:"watch", clubId:b.backingClubId, sourceId:b.id + "/attendance", cost, text:feedback,
      }] } } };
    }
    if (paid && tournament && !next.youthTournaments?.[tournament.id]?.attended) {
      next = markTerritoryAttendance(next, tournament);
      if (next.youthTournaments[tournament.id]) next = { ...next, youthTournaments: { ...next.youthTournaments, [tournament.id]: { ...next.youthTournaments[tournament.id], attended: true } } };
    }
  }
  return next;
}
