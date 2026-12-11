"use client";

import { useState } from "react";
import type { Activity, GameState } from "@/engine/core/types";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { useGameStore } from "@/stores/gameStore";
import { getCountryDisplayName } from "@/lib/country";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { Button } from "@/components/ui/button";
import { TerritoryStatements } from "./TerritoryStatements";
import { availableAccreditations, canAttendTerritoryEdition, hasTerritoryAccess, territoryContacts, territoryResults, trialIsOpen, trialStartReason } from "@/engine/finance/territoryTrials";
import { availableFilmColleagues, ownsRecordingKit, recordedMarks } from "@/engine/finance/colleagueFilm";
import {
  VIDEOGRAPHER_HIRE_PRICE,
  getScoutHindsightProfile,
  hasAgencyVideographer,
} from "@/engine/finance/tapeReview";
import { FRAME_READ_LABELS } from "@/engine/observation/frameComparison";

const money = (value: number) => `£${value.toLocaleString("en-GB")}`;
const fieldClass = "block max-w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-2 text-sm text-zinc-100";
const summaryClass = "cursor-pointer py-2 text-sm font-medium text-zinc-200";

export function TerritoryCalendarNotice({ onSelect }: { onSelect?: (activity: Activity) => void } = {}) {
  const state = useGameStore(s => s.gameState);
  const getAvailable = useGameStore(s => s.getAvailableCalendarActivities);
  if (!state || !state.finances?.territoryTrials?.length && !state.finances?.tournamentAccreditations?.length) return null;
  const due = Object.values(state.youthTournaments).filter(t => hasTerritoryAccess(state, t.id) && !t.attended && t.season === state.currentSeason
    && t.startWeek <= state.currentWeek && t.endWeek >= state.currentWeek && (!t.territoryTrialId
      || state.finances?.territoryTrials?.some(trial => trial.id === t.territoryTrialId && trialIsOpen(state, trial))));
  if (!due.length) return null;
  const available = getAvailable();
  return <section aria-label="Territory invitations" className="space-y-2 border-y border-zinc-800 py-3">
    <h3 className="text-sm font-semibold">Territory invitations this week</h3>
    {due.map(t => {
      const activity = available.find(a => a.targetId === t.id);
      const booked = state.schedule.activities.some(a => a?.targetId === t.id);
      return <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>{t.name} · {getCountryDisplayName(t.country)}</span>
        {booked ? <span>Booked</span> : activity && onSelect && !isWeekPlanningLocked(state)
          ? <Button variant="outline" size="sm" onClick={() => onSelect(activity)}>Choose day for {t.name}</Button>
          : <span className="text-xs text-zinc-400">{canAttendTerritoryEdition(state, t) ? "See available work" : "Travel to the host country to attend"}</span>}
      </div>;
    })}
  </section>;
}

function FilmDesk({ state, locked }: { state: GameState; locked: boolean }) {
  const buy = useGameStore(s => s.buyTouchlineCamera);
  const hireVideographer = useGameStore(s => s.hireAgencyVideographer);
  const review = useGameStore(s => s.askForFilmOpinion);
  const [selectedMark, setMark] = useState("");
  const [selectedColleague, setColleague] = useState("");
  const marks = recordedMarks(state);
  const candidates = availableFilmColleagues(state);
  const selected = marks.find(m => m.mark.id === selectedMark) ?? marks[0];
  const colleague = candidates.find(c => c.id === selectedColleague) ?? candidates[0];
  const opinion = selected?.entry.filmOpinions?.find(o => o.markId === selected.mark.id);
  const kit = ownsRecordingKit(state);
  const videographer = hasAgencyVideographer(state);
  const hindsight = getScoutHindsightProfile(state);
  return <details className="border-t border-zinc-800 py-2">
    <summary className={summaryClass}>Recorded visits, Videographer &amp; Tape Review</summary>
    <div className="space-y-3 text-sm text-zinc-300">
      <p className="text-xs text-zinc-400">
        <strong className="text-zinc-200">{hindsight.label}:</strong> {hindsight.description}
      </p>
      {!kit && <div className="space-y-2">
        <p>Invest in recording capability so you can spend fatigue reviewing tagged moments on tape, spot misreads, tighten player attributes, and sharpen your Hindsight.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={locked || (state.finances?.balance ?? 0) < 180} onClick={buy}>Buy touchline camera · £180</Button>
          <Button size="sm" disabled={locked || (state.finances?.balance ?? 0) < VIDEOGRAPHER_HIRE_PRICE} onClick={hireVideographer}>Hire Agency Videographer · £{VIDEOGRAPHER_HIRE_PRICE}</Button>
        </div>
      </div>}
      {kit && !videographer && <div className="space-y-1.5">
        <p className="text-xs text-zinc-400">Upgrade to an Agency Videographer for multi-angle tape, lower fatigue per review (5 vs 8), and ±1 attribute precision.</p>
        <Button size="sm" variant="outline" disabled={locked || (state.finances?.balance ?? 0) < VIDEOGRAPHER_HIRE_PRICE} onClick={hireVideographer}>Hire Agency Videographer · £{VIDEOGRAPHER_HIRE_PRICE}</Button>
      </div>}
      {videographer && <p className="text-xs text-emerald-300">Agency Videographer active — every attended visit captures multi-angle tape for your Film Room.</p>}
      {kit && !marks.length && <p>Your recording setup is ready. Log Strength or Red Flag moments during a visit to review tape in any player&apos;s Dossier.</p>}
      {selected && <>
        <label className="block">Recorded passage
          <select className={fieldClass} value={selected.mark.id} onChange={e => setMark(e.currentTarget.value)}>
            {marks.map(({ mark, entry, fact }) => <option key={mark.id} value={mark.id}>S{entry.season} W{entry.week} · {resolvePlayerDisplayName(state, mark.playerId)} · {fact ? fact.minute + "′" : (mark.atSeconds ?? mark.frameIndex * 2) + "s"} · {mark.description}</option>)}
          </select>
        </label>
        <p>{selected.mark.description} Your reading was {FRAME_READ_LABELS[selected.mark.interpretation].toLowerCase()}.</p>
        {opinion ? <p><strong>{opinion.employeeName}</strong> · {FRAME_READ_LABELS[opinion.reading]}. {opinion.nextWatch}</p>
          : colleague ? <>
            <label className="block">Ask for a second opinion
              <select className={fieldClass} value={colleague.id} onChange={e => setColleague(e.currentTarget.value)}>
                {candidates.map(e => <option key={e.id} value={e.id}>{e.name} · {e.role === "mentee" ? "intern" : e.role}</option>)}
              </select>
            </label>
            <Button size="sm" variant="outline" disabled={locked} onClick={() => review(selected.mark.id, colleague.id)}>Review this passage</Button>
          </> : <p>A scout, intern or analyst can review one saved passage each week when available.</p>}
      </>}
    </div>
  </details>;
}

export function TerritoryTrialPanel() {
  const state = useGameStore(s => s.gameState);
  const start = useGameStore(s => s.startTerritoryTrial);
  const withdraw = useGameStore(s => s.withdrawTerritoryTrial);
  const accredit = useGameStore(s => s.buyTournamentAccreditation);
  const setScreen = useGameStore(s => s.setScreen);
  const [hostId, setHostId] = useState("");
  const [editionId, setEditionId] = useState("");
  if (!state?.finances || state.finances.careerPath !== "independent") return null;
  const hosts = territoryContacts(state);
  const host = hosts.find(h => h.contact.id === hostId) ?? hosts[0];
  const events = availableAccreditations(state);
  const event = events.find(t => t.id === editionId) ?? events[0];
  const locked = isWeekPlanningLocked(state);
  const reason = host && trialStartReason(state, host.contact.id);
  const trials = [...(state.finances.territoryTrials ?? [])].reverse();
  return <section aria-label="Territory scouting" className="space-y-4 text-sm">
    <div className="space-y-2">
      <h2 className="text-base font-semibold text-zinc-100">Try a territory</h2>
      <p className="text-zinc-300">A local contact offers two youth fixtures over four weeks. You choose which visits earn a place on your calendar. The introduction ends automatically.</p>
      {host ? <>
        <label className="block text-zinc-300">Local contact
          <select className={fieldClass} value={host.contact.id} onChange={e => setHostId(e.currentTarget.value)}>
            {hosts.map(h => <option key={h.contact.id} value={h.contact.id}>{getCountryDisplayName(h.country)} · {h.contact.name} · {h.contact.organization}</option>)}
          </select>
        </label>
        <p className="text-zinc-400">{host.contact.organization} Youth Invitational · week {state.currentWeek}. {host.contact.organization} Development Cup · week {state.currentWeek + 2}.</p>
        <Button size="sm" variant="outline" disabled={locked || !!reason} onClick={() => start(host.contact.id)}>Book introductions · £120</Button>
        {reason && <p className="text-zinc-400">{reason}</p>}
      </> : <p>Meet a local coach, organizer or scout to arrange an introduction.</p>}
    </div>
    {trials.map((trial, i) => {
      const r = territoryResults(state, trial);
      const open = trialIsOpen(state, trial);
      const booked = state.schedule.activities.some(a => a?.targetId && trial.visits.some(v => v.id === a.targetId))
        || state.finances?.ordinaryFixtureBookings?.some(b => trial.visits.some(v => v.id === b.eventId));
      return <details key={trial.id} open={i === 0 ? true : undefined} className="border-t border-zinc-800 py-2">
        <summary className={summaryClass}>{getCountryDisplayName(trial.country)} · S{trial.started.season}, weeks {trial.started.week}–{trial.withdrawn?.week ?? trial.throughWeek} · {open ? "In progress" : "Territory statement"}</summary>
        <div className="space-y-2 text-zinc-300">
          <p>{trial.contactName} introduced these fixtures.</p>
          <ul className="space-y-1">{trial.visits.map(v => <li key={v.id}>W{v.week} · {v.name} · {v.attended ? "Attended" : open && state.currentWeek <= v.week ? "Invited" : "Missed"}</li>)}</ul>
          <p>Direct costs {money(r.costs)} · Receipts during trial {money(r.receipts)} · Receipts to date {money(r.lifetimeReceipts)}</p>
          <p>First discoveries · {r.discoveries.length ? r.discoveries.map(d => resolvePlayerDisplayName(state, d.playerId)).join(", ") : "None this period"}</p>
          <p>Clubs calling back · {r.callbacks.length ? r.callbacks.map(id => state.clubs[id]?.name ?? id).join(", ") : "None this period"}</p>
          {open && <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setScreen("calendar")}>Open scouting calendar</Button>
            <Button size="sm" variant="outline" disabled={locked || booked} onClick={() => withdraw(trial.id)}>Withdraw remaining invitations</Button>
            {booked && <span>Remove the booked visit from your calendar to withdraw.</span>}
          </div>}
        </div>
      </details>;
    })}
    <details className="border-t border-zinc-800 py-2"><summary className={summaryClass}>Competition accreditation</summary>
      <div className="space-y-2 text-zinc-300">
        {event ? <>
          <label className="block">Competition offered by your local network
            <select className={fieldClass} value={event.id} onChange={e => setEditionId(e.currentTarget.value)}>
              {events.map(t => <option key={t.id} value={t.id}>{t.name} · {getCountryDisplayName(t.country)} · W{t.startWeek}–{t.endWeek}</option>)}
            </select>
          </label>
          <p>One scouting place at this edition. Book it during the event and arrange your own travel.</p>
          <Button size="sm" variant="outline" disabled={locked || state.finances.balance < 85} onClick={() => accredit(event.id)}>Accredit for {event.name} · £85</Button>
        </> : <p>No additional editions are on offer from your contacts this season.</p>}
        {(state.finances.tournamentAccreditations ?? []).map(id => state.youthTournaments[id]).filter(Boolean).map(t => <p key={t.id}>{t.name} · S{t.season}, W{t.startWeek}–{t.endWeek} · {t.attended ? "Attended" : "Accredited"}</p>)}
      </div>
    </details>
    <TerritoryStatements statements={state.finances.territoryStatements ?? []} />
    <FilmDesk state={state} locked={locked}/>
  </section>;
}
