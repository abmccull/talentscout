"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Activity, GameDate, GameState } from "@/engine/core/types";
import { gameDateOrdinal, getWeekFixtureIds, WEEKDAY_NAMES as days } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { ordinaryCoverageEvents, ordinaryFixtureObservers, ordinaryFixtureVisit } from "@/engine/finance/ordinaryFixtureCoverage";
import { FOLLOW_UP_QUESTIONS, practiceConditions, questionPracticeFormat, watchQuestionLens, type FollowUpQuestionId } from "@/engine/observation/watchQuestionDefinitions";
import { questionRole } from "@/engine/observation/trialRoleQuestions";
import { rangeAttribute } from "@/engine/finance/fixtureObservationFocus";
import { canScheduleFieldworkPlan, fieldworkDays } from "@/engine/observation/fieldworkPlanning";
import { getReturnMatchOpponents } from "@/engine/observation/eyeTestFollowUp";
import { allowsReservationFocus, compareReturnReadings, ownerReturnFixtureDay, returnDayAlternative, returnWatchBrief } from "@/engine/observation/returnWatchDecision";
import { questionReadings } from "@/engine/observation/followUpQuestions";
import { getAttendableFixture, isFixtureInSeason } from "@/engine/world/fixtures";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";
import { canAttendReturnWatch } from "@/engine/world/observationBooking";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { useGameStore } from "@/stores/gameStore";

const pickerLabel = "grid min-w-0 max-w-full gap-1";
const control = "min-h-10 w-full min-w-0 max-w-full rounded border border-[var(--border)] bg-[var(--background)] px-2";

function BookingChoices({ state, playerId, deadline }: { state: GameState; playerId: string; deadline?: GameDate }) {
  const [eventId, setEvent] = useState("");
  const [observerId, setObserver] = useState("");
  const [feedback, setFeedback] = useState("");
  const [dayChoice, setDay] = useState(5);
  const who = resolvePlayerEntity(state, playerId)!;
  const store = useGameStore.getState();
  const available = useMemo(() => store.getAvailableCalendarActivities(), [store]);
  const earliest = state.schedule.decisionProgress?.day ?? 0;
  const day = Math.max(earliest, dayChoice);
  const fixtures = useMemo(() => getWeekFixtureIds(state.fixtures, state.currentSeason, state.currentWeek)
    .map(id => getAttendableFixture(state, id)).filter(f => f && (f.homeClubId === who.player.clubId || f.awayClubId === who.player.clubId)),
  [state, who.player.clubId]);
  const personal = state.scout.primarySpecialization !== "youth" && canAttendReturnWatch(state, playerId);
  const options = useMemo(() => ordinaryCoverageEvents(state).flatMap(event => {
    // Only surface existing football. A previously anonymous shirt must never be used to name a future field visit.
    if (event.type === "attendMatch" && !fixtures.some(f => f?.id === event.id)) return [];
    if (event.handoff && !event.handoff.publicFocus.includes(playerId)
      && !(state.watchlist ?? []).includes(playerId)) return [];
    const when = event.fixedDay ?? day;
    const details = ordinaryFixtureVisit(state, event, when, bookDelegateTeamSheet);
    return details?.visit.roster?.includes(playerId) ? [{ event, when, details }] : [];
  }), [state, day, fixtures, playerId]);
  const option = options.find(o => o.event.id === eventId) ?? options[0];
  const observers = option ? ordinaryFixtureObservers(state, option.details.visit) : [];
  const observer = observers.find(o => o.id === observerId) ?? observers[0];
  const reserved = state.finances?.ordinaryFixtureBookings?.find(b => b.specificPlayer && b.playerId === playerId);
  const ownerMatch = personal ? fixtures.find(f => f && ownerReturnFixtureDay(state,f.id) !== undefined
    && !state.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === f.id &&
      !allowsReservationFocus(state, a, playerId))) : undefined;
  const ownerDay = ownerMatch && ownerReturnFixtureDay(state,ownerMatch.id);
  const nextFixture = !ownerMatch && who.player.clubId && state.scout.primarySpecialization !== "youth" ? Object.values(state.fixtures)
    .filter(f => isFixtureInSeason(f,state.currentSeason) && !f.played && f.week > state.currentWeek && (f.homeClubId === who.player.clubId || f.awayClubId === who.player.clubId))
    .sort((a,b) => a.week-b.week)[0] : undefined;
  const booked = ownerMatch && state.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === ownerMatch.id);
  const question = state.followUpQuestions![playerId].question;
  const prior = Object.values(state.reflectionJournal ?? {}).findLast(entry => entry.fieldworkRoster?.includes(playerId));
  const match = questionPracticeFormat(question);
  const opponent = useMemo(() => prior && getReturnMatchOpponents(state, playerId)[match], [state, prior, playerId, match]);
  const returnVisit: Activity | undefined = prior && opponent ? { type: "followUpSession", slots: 1, targetId: playerId,
    fieldVisitReturn: { sourceSessionId: prior.id, match }, scoutingQuestionId: watchQuestionLens[question],
    attendPersonally: true, description: who.player.lastName + " · return game against " + opponent.name } : undefined;
  const returnBooked = state.schedule.activities.some(a => a?.fieldVisitReturn && a.targetId === playerId);
  const returnDay = returnVisit && prior && !returnBooked && !reserved && canScheduleFieldworkPlan(state,returnVisit,available)
    ? fieldworkDays(state, returnVisit, prior)[0] : undefined;
  function otherWork(onDay: number | undefined, fixtureId?: string) {
    if (onDay === undefined) return null;
    const alternative = returnDayAlternative(state,available,playerId,onDay,fixtureId);
    if (!alternative) return <p>You can leave {days[onDay]} free.</p>;
    return <div className="mt-1 text-sm"><p>Other work available on {days[onDay]} · {alternative.description}</p>
      <Button variant="ghost" size="sm" onClick={() => {
        store.scheduleActivity(alternative,onDay);
        const slot = useGameStore.getState().gameState?.schedule.activities[onDay];
        setFeedback(slot?.type === alternative.type && slot.targetId === alternative.targetId
          ? alternative.description + " is on the calendar. The question stays open." : "That work could not be booked.");
      }}>Book the other work</Button></div>;
  }
  return <div className="mt-3 space-y-2">
    {reserved && <p>{reserved.observerName} is booked at {reserved.label} on {days[reserved.day]}.</p>}
    {personal && ownerMatch && <div>
      <p>{state.clubs[ownerMatch.homeClubId].name} v {state.clubs[ownerMatch.awayClubId].name} · {ownerDay !== undefined && days[ownerDay]} · W{state.currentWeek}</p>
      <Button variant="outline" size="sm" onClick={() => {
        if (booked) {
          if (store.scheduleMatch(ownerMatch.id,undefined,playerId)) store.startMatch(ownerMatch.id);
          else setFeedback("This fixture already has a commitment or can no longer be watched.");
        } else {
          store.scheduleMatch(ownerMatch.id, undefined, playerId);
          const saved = useGameStore.getState().gameState?.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === ownerMatch.id);
          setFeedback(saved ? "" : "The fixture could not be booked. Check travel and clear enough calendar slots.");
        }
      }}>{booked ? "Watch the booked match" : "Book this match"}</Button>
      {!booked && otherWork(ownerDay,ownerMatch.id)}
    </div>}
    {nextFixture && <p>Next published fixture · W{nextFixture.week} · {state.clubs[nextFixture.homeClubId]?.name} v {state.clubs[nextFixture.awayClubId]?.name}. {deadline && gameDateOrdinal({ season: state.currentSeason, week: nextFixture.week }) > gameDateOrdinal(deadline)
      ? "This fixture takes place after the club’s deadline." : "Check that week’s calendar for access and selection."}</p>}
    {!reserved && option && <div className="space-y-2">
      <label className={pickerLabel}>Fixture for a colleague
        <select className={control} value={option.event.id} onChange={e => { setEvent(e.target.value); setFeedback(""); }}>
          {options.map(o => <option key={o.event.id} value={o.event.id}>{o.event.label}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <label className={pickerLabel}>Visit day<select className={control} disabled={option.event.fixedDay !== undefined}
          value={option.when} onChange={e => setDay(Number(e.target.value))}>
          {days.map((label, i) => i >= earliest && <option key={label} value={i}>{label}</option>)}
        </select></label>
        {observer ? <><label className={pickerLabel}>Observer<select className={control} value={observer.id} onChange={e => setObserver(e.target.value)}>
          {observers.map(o => <option key={o.id} value={o.id}>{o.name} · £{o.fee + option.details.expenses}</option>)}
        </select></label>
          <Button variant="outline" size="sm" onClick={() => {
            store.bookOrdinaryFixture(option.event.id, option.when, observer.id, playerId);
            if (!useGameStore.getState().gameState?.finances?.ordinaryFixtureBookings?.some(b => b.eventId === option.event.id))
              setFeedback("Cover could not be booked. Check the observer's availability and the agency's cash.");
          }}>Delegate this watch</Button></> : <p>No available observer for this visit.</p>}
      </div>
    </div>}
    {returnBooked && <p>Your return game is on the calendar.</p>}
    {returnVisit && returnDay !== undefined && <div><p>{practiceConditions(match)}</p><Button size="sm" variant="outline" onClick={() => {
      store.scheduleActivity(returnVisit, returnDay);
      if (!useGameStore.getState().gameState?.schedule.activities.some(a => a?.fieldVisitReturn && a.targetId === playerId))
        setFeedback("That appointment is no longer available.");
    }}>Book {days[returnDay]} against {opponent?.name}</Button>{otherWork(returnDay)}</div>}
    {!reserved && !personal && returnDay === undefined && !returnBooked && <p>Check the calendar for a local fixture where you can watch in person.</p>}
    {feedback && <p role="status">{feedback}</p>}
  </div>;
}

export function QuestionWatchPanel({ state, playerId, defaultOpen = false, suggestedQuestion, deadline }: {
  state: GameState; playerId: string; defaultOpen?: boolean; suggestedQuestion?: FollowUpQuestionId; deadline?: GameDate;
}) {
  const saved = state.followUpQuestions?.[playerId];
  const [expanded, expand] = useState(defaultOpen);
  const [choice, choose] = useState<FollowUpQuestionId | undefined>();
  const change = useGameStore(s => s.setFollowUpQuestion);
  const locked = useGameStore(s => !!s.weekSimulation) || isWeekPlanningLocked(state);
  const known = useMemo(() => knownScoutingIds(state), [state]);
  const person = resolvePlayerEntity(state, playerId);
  const brief = useMemo(() => expanded ? returnWatchBrief(state,playerId) : undefined,[state,playerId,expanded]);
  if (!person || (!known.has(playerId) && !known.has(person.unsignedYouth?.id ?? ""))) return null;
  const current = choice ?? (deadline && suggestedQuestion) ?? saved?.question ?? suggestedQuestion ?? brief?.question ?? "receivingPressure";
  const receipts = expanded ? questionReadings(state,playerId,current) : [];
  const earlier = saved?.previous ?? saved?.basis;
  return <details open={expanded} className="mt-4 border-y border-[var(--border)] py-1 text-sm" onToggle={e => expand(e.currentTarget.open)}>
    <summary className="cursor-pointer py-3 font-medium">Question for the next watch{saved && (saved.latest?.evidenceId ? " · evidence received" : " · open")}</summary>
    {expanded && <div className="pb-3">
      {brief && <blockquote className="mb-2 border-l-2 border-[var(--border)] pl-3">
        <span className="block text-[var(--muted-foreground)]">{brief.source} · S{brief.at.season} W{brief.at.week}</span>{brief.reason}
      </blockquote>}
      {!brief && !saved && <p className="mb-2 text-[var(--muted-foreground)]">No outstanding question from the file. Keep the day free or choose what you want to test.</p>}
      {receipts.length > 0 && <details className="my-2"><summary className="cursor-pointer">{receipts.length} distinct {receipts.length === 1 ? "visit" : "visits"} on this question</summary>
        <ul>{receipts.map(row => <li key={row.sourceId}>{row.observer} · {row.place} · S{row.season} W{row.week}. {row.detail}
          {row.otherWork && <span> Other work that day · {row.otherWork}.</span>}</li>)}</ul></details>}
      {saved && <div className="mb-2" role="status"><p>{saved.question !== current && "Question currently on file · "}{FOLLOW_UP_QUESTIONS[saved.question]}</p>
        {earlier && <p>Earlier watch · {earlier.observer} · S{earlier.season} W{earlier.week}. {earlier.detail}</p>}
        {saved.latest ? <p>{saved.latest.observer} · {saved.latest.place} · S{saved.latest.season} W{saved.latest.week}. {saved.latest.detail} {compareReturnReadings(earlier,saved.latest)}</p>
          : <p>Waiting for a new field visit.</p>}
      </div>}
      <fieldset disabled={locked} className="min-w-0 max-w-full space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className={pickerLabel}>Scouting question<select className={control} value={current} onChange={e => choose(e.target.value as FollowUpQuestionId)}>
            {(Object.entries(FOLLOW_UP_QUESTIONS) as [FollowUpQuestionId, string][]).filter(([id]) =>
              ((!questionRole(id) && !rangeAttribute(id)) || id === suggestedQuestion || id === saved?.question || id === brief?.question)
                && (id !== "keeperHandling" || person.player.position === "GK"))
              .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <Button variant="outline" size="sm" disabled={saved?.question === current && !saved.latest?.evidenceId} onClick={() => change(playerId, current)}>
            {saved?.question === current && saved.latest?.evidenceId ? "Test this at another visit" : "Save question"}</Button>
          {saved && <Button size="sm" variant="ghost" onClick={() => { change(playerId, null); choose(undefined); }}>Close question</Button>}
        </div>
        {saved?.question === current && !saved.latest?.evidenceId && <BookingChoices state={state} playerId={playerId} deadline={deadline}/>}
      </fieldset>
    </div>}
  </details>;
}
