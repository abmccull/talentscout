"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import type { GameDate, GameState } from "@/engine/core/types";
import { gameDateOrdinal, WEEKDAY_NAMES } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { backingWatchEvidence, backingWatchMark } from "@/engine/finance/backingWatch";
import { backingQuestionOpen, backingWatchFixtures } from "@/engine/finance/backingWatchFixtures";
import { FOLLOW_UP_QUESTIONS, type FollowUpQuestionId } from "@/engine/observation/watchQuestionDefinitions";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { useGameStore } from "@/stores/gameStore";

const Replay = dynamic(() => import("./TrialEvidenceReplay").then(m => m.TrialEvidenceReplay));
const control = "min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-3 py-2 disabled:opacity-50";

export function BackingWatch({ state, playerId, clubId, question, opened, caseId }: {
  state: GameState; playerId: string; clubId: string; question: FollowUpQuestionId; opened: GameDate; caseId?: string;
}) {
  const [chosenFixture, chooseFixture] = useState("");
  const [chosenObserver, chooseObserver] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useGameStore(s => !!s.weekSimulation || !!s.activeMatch);
  const evidence = useMemo(() => backingWatchEvidence(state,playerId,clubId,question,opened),[state,playerId,clubId,question,opened]);
  const mark = useMemo(() => evidence?.kind === "mark" && backingWatchMark(state,playerId,clubId,question),[evidence,state,playerId,clubId,question]);
  const fixtures = useMemo(() => evidence ? [] : backingWatchFixtures(state,playerId,bookDelegateTeamSheet),[state,playerId,evidence]);
  const fixture = fixtures.find(f => f.fixtureId === chosenFixture) ?? fixtures[0];
  const observer = fixture?.observers.find(o => o.id === chosenObserver) ?? fixture?.observers[0];
  const staff = observer?.kind === "employee" && state.finances?.employees.find(e => e.id === observer.id);
  const id = caseId ?? Object.values(state.prospectBacking ?? {}).find(c => c.status === "investigating" && c.playerId === playerId &&
    c.destination?.clubId === clubId && c.destination.question === question)?.id;
  const receipt = backingQuestionOpen(state,playerId,question);
  const assigned = state.finances?.ordinaryFixtureBookings?.find(b => b.specificPlayer && b.playerId === playerId && b.question === question);
  const booked = fixture && state.schedule.activities.some(a => a?.targetId === fixture.fixtureId && a.watchQuestionPlayerId === playerId && a.backingWatch?.caseId === id && a.backingWatch?.clubId === clubId)
    && state.followUpQuestions?.[playerId]?.question === question;
  const locked = pending || busy || isWeekPlanningLocked(state);
  async function book(observerId: string) {
    if (!id || !fixture || locked) return;
    setPending(true);
    try {
      await useGameStore.getState().bookBackingVisit(id,fixture.fixtureId,observerId);
      const latest = useGameStore.getState().gameState;
      const saved = observerId === "owner" ? latest?.schedule.activities.some(a => a?.targetId === fixture.fixtureId && a.watchQuestionPlayerId === playerId)
        : latest?.finances?.ordinaryFixtureBookings?.some(b => b.eventId === fixture.fixtureId && b.playerId === playerId && b.observerId === observerId && b.question === question);
      setNotice(saved ? "Visit booked." : "No booking made. Check the calendar and the player’s current watch assignment.");
    } catch { setNotice("The booking could not be saved. Check the calendar before trying again."); }
    finally { setPending(false); }
  }
  return <section aria-label="Watch for the receiving club" className="my-3 space-y-2 border-y border-[var(--border)] py-3 text-sm">
    <h4 className="font-medium">{FOLLOW_UP_QUESTIONS[question]}</h4>
    {evidence ? <div>
      <p>{evidence.observer} · S{evidence.season} W{evidence.week}{evidence.atSeconds !== undefined && " · " + evidence.atSeconds.toFixed(2) + "s"}</p>
      <p>{evidence.detail}</p>
      {mark && <Replay source={{ playerId, kind:"mark",roleReading:true,mark:mark.mark,clip:mark.clip,
        sourceId:evidence.evidenceId,season:evidence.season,week:evidence.week,observer:evidence.observer,detail:evidence.detail }}/>}
    </div> : <>
      {receipt && gameDateOrdinal(receipt) >= gameDateOrdinal(opened) && !receipt.evidenceId ? <p>
        {receipt.observer} · S{receipt.season} W{receipt.week} · {receipt.place}. {receipt.detail}</p> : <p>No shareable observation answers this question yet.</p>}
      {assigned ? <p>{assigned.observerName} will watch {assigned.label} on {WEEKDAY_NAMES[assigned.day]}. £{assigned.fee + assigned.expenses} due on attendance.</p>
        : !fixture ? <p>No published fixture for this player is available this week.</p> : <>
        {fixtures.length > 1 ? <label className="grid gap-1">Fixture to watch<select className={control} value={fixture.fixtureId}
          onChange={e => { chooseFixture(e.target.value); chooseObserver(""); setNotice(""); }}>
          {fixtures.map(f => <option key={f.fixtureId} value={f.fixtureId}>{f.label}</option>)}</select></label>
          : <p className="font-medium">{fixture.label}</p>}
        {booked ? <button type="button" className={control} disabled={locked} onClick={() => useGameStore.getState().startMatch(fixture.fixtureId)}>
          Watch the booked match</button> : <>
          {fixture.canBookOwner ? <p>{fixture.ownerBooked ? "Add this question to the visit already in your calendar."
            : "Your visit starts " + WEEKDAY_NAMES[fixture.day] + " and takes " + fixture.activity.slots + " calendar slots."}</p>
            : <p>{fixture.ownerReason ?? "Your calendar has no room for this visit."}</p>}
          {fixture.canBookOwner && <button type="button" className={control} disabled={locked || !id} onClick={() => void book("owner")}>Book owner visit</button>}
          {observer && <div className="space-y-2">
            <label className="grid max-w-lg gap-1">Field observer<select className={control} value={observer.id} onChange={e => chooseObserver(e.target.value)}>
              {fixture.observers.map(o => <option key={o.id} value={o.id}>{o.name} · {o.kind === "employee" ? "staff" : "local associate"} · £{o.fee + fixture.expenses}</option>)}
            </select></label>
            <p>{observer.availability} {staff ? "Salary £" + staff.salary + "/month. " : "Visit fee £" + observer.fee + ". "}Travel and admission £{fixture.expenses}.</p>
            <button type="button" disabled={locked || !id} className={control} onClick={() => void book(observer.id)}>Book delegated visit</button>
          </div>}
        </>}
      </>}
    </>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
