"use client";

import { useMemo, useState } from "react";
import { questionRole } from "@/engine/observation/trialRoleQuestions";
import type { GameState } from "@/engine/core/types";
import { canHireOrdinaryAssociate, ordinaryCoverageEvents, ordinaryFixtureVisit, ordinaryFixtureObservers } from "@/engine/finance/ordinaryFixtureCoverage";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { getCountryDisplayName } from "@/lib/country";
import { useGameStore } from "@/stores/gameStore";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { Button } from "@/components/ui/button";
import { FOLLOW_UP_QUESTIONS, type FollowUpQuestionId } from "@/engine/observation/watchQuestionDefinitions";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { PayrollDecisionPreview } from "../agency/AgencyCashCalendar";

const days = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const field = "block w-full min-w-0 rounded border border-zinc-700 bg-zinc-900 px-2 py-2 text-zinc-100";

export default function FixtureCoverageChoices({ state }: { state: GameState }) {
  const book = useGameStore(s => s.bookOrdinaryFixture);
  const cancel = useGameStore(s => s.cancelOrdinaryFixture);
  const simulating = useGameStore(s => !!s.weekSimulation);
  const [eventId, setEvent] = useState("");
  const [day, setDay] = useState(5);
  const [observerId, setObserver] = useState("");
  const [focus, setFocus] = useState("");
  const [attendance, setAttendance] = useState<"delegate" | "coAttend">("delegate");
  const bookings = state.finances?.ordinaryFixtureBookings ?? [];
  const events = useMemo(() => ordinaryCoverageEvents(state).filter(e =>
    !state.finances?.ordinaryFixtureBookings?.some(b => b.eventId === e.id)
    && (e.handoff || !state.schedule.activities.some(a => a?.targetId === e.id && a.observationGround))), [state]);
  const event = events.find(e => e.id === eventId) ?? events[0];
  const mode = event?.handoff?.sharedOnly ? "coAttend" : event?.handoff ? attendance : "delegate";
  const earliest = state.schedule.decisionProgress?.day ?? 0;
  const chosenDay = event?.fixedDay ?? Math.max(day, earliest);
  const details = useMemo(() => event && ordinaryFixtureVisit(state,event,chosenDay,bookDelegateTeamSheet), [state,event,chosenDay]);
  const options = useMemo(() => details ? ordinaryFixtureObservers(state,details.visit) : [], [state,details]);
  const option = options.find(o => o.id === observerId) ?? options[0];
  const known = [...new Set([...(state.watchlist ?? []), ...Object.keys(state.followUpQuestions ?? {}), ...(event?.handoff?.publicFocus ?? [])])].filter(id => details?.visit.roster?.includes(id));
  const chosenFocus = known.includes(focus) ? focus : "";
  const cost = (option?.fee ?? 0) + (details?.expenses ?? 0);
  const remaining = (state.finances?.balance ?? 0) - bookings.reduce((n,b) => n + b.fee + b.expenses,0);
  const locked = simulating || isWeekPlanningLocked(state);
  return <div className="space-y-3 pb-3 text-sm text-zinc-300">
    {bookings.map(b => <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
      <span>{b.observerName} · {b.label} · {days[b.day]} · £{b.fee + b.expenses}{b.standing ? " · standing assignment" : ""}</span>
      {b.mode === "coAttend" && <span>Booked alongside you · {b.specificPlayer ? resolvePlayerDisplayName(state,b.playerId) : "open scouting remit"}. Your appointment stays in the diary.</span>}
      {b.fieldSource && b.mode !== "coAttend" && <span>{b.fieldSource.occupiedDays.every(i => !state.schedule.activities[i]) ? "Cancelling returns the visit to your calendar." : "You have other work booked. Cancelling releases the observer and keeps your current schedule."}</span>}
      <Button variant="outline" size="sm" disabled={locked || b.day < earliest} onClick={() => cancel(b.id)}>Cancel cover</Button>
    </div>)}
    {event ? <>
      <label className="block">Fixture<select aria-label="Fixture" className={field} value={event.id} onChange={e => setEvent(e.target.value)}>
        {events.map(e => <option key={e.id} value={e.id}>{getCountryDisplayName(e.country)} · {e.label}</option>)}
      </select></label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label>Field day<select aria-label="Field day" className={field} disabled={event.fixedDay !== undefined} value={chosenDay} onChange={e => setDay(Number(e.target.value))}>
          {days.map((d,i) => i >= earliest && <option key={d} value={i}>{d}</option>)}
        </select></label>
        <label>Focus<select aria-label="Focus" className={field} value={chosenFocus} onChange={e => setFocus(e.target.value)}>
          <option value="">Find a player at this fixture</option>{known.map(id => <option key={id} value={id}>{resolvePlayerDisplayName(state,id)}</option>)}
        </select></label>
      </div>
      {chosenFocus && <label className="block">Question for this watch
        <select className={field} disabled={locked} value={state.followUpQuestions?.[chosenFocus]?.question ?? ""}
          onChange={e => useGameStore.getState().setFollowUpQuestion(chosenFocus, e.target.value as FollowUpQuestionId || null)}>
          <option value="">General assessment</option>{(Object.entries(FOLLOW_UP_QUESTIONS) as [FollowUpQuestionId,string][])
            .filter(([q]) => (!questionRole(q) || q === state.followUpQuestions?.[chosenFocus]?.question)
              && (q !== "keeperHandling" || resolvePlayerEntity(state,chosenFocus)?.player.position === "GK"))
            .map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>}
      {details && option ? <>
        {event.handoff && !event.handoff.sharedOnly && <label className="block">Who attends?
          <select className={field} value={attendance} onChange={e => setAttendance(e.target.value === "coAttend" ? "coAttend" : "delegate")}>
            <option value="delegate">Send the observer in my place</option>
            <option value="coAttend">Attend with the observer</option>
          </select>
        </label>}
        {event.handoff && <p>{mode === "coAttend" ? "You keep your appointment. Your colleague follows their own remit on the same pitch."
          : "Your observer takes the booked team sheet. This frees " + event.handoff.source.occupiedDays.map(i => days[i]).join(" and ") + " on your calendar."}</p>}
        <label className="block">Observer<select aria-label="Observer" className={field} value={option.id} onChange={e => setObserver(e.target.value)}>
          {options.map(o => <option key={o.id} value={o.id}>{o.name} · {o.kind === "employee" ? "on payroll" : "£" + o.fee + " per visit"}</option>)}
        </select></label>
        <p>{option.relationship} {option.availability}</p>
        <details><summary className="cursor-pointer">Sample report from {option.name}</summary><p className="my-2">{option.sampleReport}</p></details>
        <p>{details.visit.groundName} · £{details.expenses} travel and admission · £{cost} total on attendance.</p>
        <PayrollDecisionPreview state={state} events={[{
          date: { season: state.currentSeason, week: state.currentWeek }, label: option.name + " at " + event.label,
          requiresAvailableCash: true, amount: -cost,
        }]} />
        {remaining < cost && <p>Available cash after booked cover is £{remaining.toLocaleString("en-GB")}.</p>}
        <Button size="sm" disabled={locked || remaining < cost} onClick={() => book(event.id, chosenDay, option.id, chosenFocus || undefined, mode)}>{mode === "coAttend" ? "Book a second observer" : event.handoff ? "Hand visit to observer" : "Book fixture cover"}</Button>
      </> : <p>{details ? canHireOrdinaryAssociate(state,details.visit)
        ? bookings.some(b => b.observerKind === "associate" && b.country.toLowerCase() === details.visit.country.toLowerCase())
          ? "Your local associate is already booked for their one visit this week. Hire payroll staff or cancel an existing booking to cover another fixture."
          : "No observer is currently available within your budget."
        : "To cover this market, post a scout, arrange a local introduction or travel there." : "No eligible team sheet is available for this visit."}</p>}
    </> : <p>No additional published fixtures are available for cover this week.</p>}
  </div>;
}
