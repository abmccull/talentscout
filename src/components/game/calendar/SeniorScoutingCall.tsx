"use client";

import { RoleDemandLine } from "./RoleRecommendationCondition";
import type { GameState } from "@/engine/core/types";
import { useEffect, useRef, useState } from "react";
import { currentSeniorCallFixture, seniorCallEvidence } from "@/engine/finance/seniorScoutingCalls";
import { seniorReportWatch, seniorStaffRead, seniorVacancyBook, vacancyBrief } from "@/engine/finance/seniorVacancy";
import { getWeeklyStaffSignoffs } from "@/engine/finance/staffWorkReview";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { SeniorIntroductionPanel } from "../agency/SeniorIntroductionPanel";
import { RecordedTrialPreference, TrialComparison } from "./TrialComparison";
import { TrialEnquiries } from "./TrialEnquiries";
import { VacancyLoanChoice, VacancyLoanStatus } from "./VacancyLoanChoice";
import { TrialReturnReceiptNote } from "./TrialReturnReceipt";
import { TrialRoleCase } from "./TrialRoleCase";

export function SeniorScoutingCallPanel({ state, focusOnOpen, onFocusHandled }: { state: GameState; focusOnOpen: boolean; onFocusHandled: () => void }) {
  const schedule = useGameStore(s => s.scheduleMatch);
  const openMatch = useGameStore(s => s.startMatch);
  const select = useGameStore(s => s.selectPlayer);
  const open = useGameStore(s => s.setScreen);
  const close = useGameStore(s => s.closeSeniorScoutingCall);
  const approve = useGameStore(s => s.approveStaffWorkProduct);
  const endorse = useGameStore(s => s.endorseVacancyFieldReport);
  const busy = useGameStore(s => Boolean(s.weekSimulation));
  const [picked, pick] = useState("");
  const [bookingFeedback, setBookingFeedback] = useState("");
  const candidatePicker = useRef<HTMLSelectElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!focusOnOpen || !title.current) return;
    title.current.focus({ preventScroll: true });
    title.current.scrollIntoView({ block: "start", behavior: "instant" });
    onFocusHandled();
  }, [focusOnOpen, onFocusHandled]);
  const call = state.finances?.seniorScoutingCall;
  if (!call || state.scout.careerPath !== "independent" || state.scout.primarySpecialization === "youth" ||
    gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }) > gameDateOrdinal(call.expires)) return null;
  const club = state.clubs[call.clubId];
  if (!club) return null;
  const named = state.players[call.playerId];
  const book = seniorVacancyBook(state, call);
  const player = book.find(p => p.id === picked) ?? book[0];
  const name = player ? player.firstName + " " + player.lastName : "";
  const fixture = player && currentSeniorCallFixture(state, call, player.id);
  const booked = fixture && state.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === fixture.id);
  const watched = call.kind === "openVacancy"
    ? Object.values(state.observations).find(o => o.playerId === player?.id && o.scoutId === state.scout.id && o.context === "liveMatch" && o.matchId)
    : seniorCallEvidence(state, call);
  const field = player && call.kind === "openVacancy" ? seniorStaffRead(state, player.id) : undefined;
  const filed = Object.values(state.reports).filter(r => r.playerId === player?.id && (r.conviction !== "note" || r.recommendedAction === "pass")
    && seniorReportWatch(state, call, r)).sort((a,b) => b.submittedSeason - a.submittedSeason || b.submittedWeek - a.submittedWeek || (b.revision ?? 0) - (a.revision ?? 0))[0];
  const nominee = call.nominationId && state.seniorIntroductions?.[call.nominationId];
  const loan = call.nominationId && state.loanRecommendations?.find(row => row.id === call.nominationId);
  const locked = busy || isWeekPlanningLocked(state);
  const openVacancy = call.kind === "openVacancy";
  return <section aria-label="First-team scouting call" className="mb-5 border-b border-[var(--border)] pb-4 [&_button]:max-w-full [&_button]:whitespace-normal [&_button]:[overflow-wrap:anywhere]">
    <h2 tabIndex={-1} ref={title} className="scroll-mt-28 font-semibold text-white">First-team call from {club.name}</h2>
    <p className="mt-1 text-sm">{call.reason}. {openVacancy ? <>One trial place for a {call.position} who can {vacancyBrief[call.position].request}.
      {named && <> The director has mentioned {named.firstName} {named.lastName}.</>} You can put forward someone your agency has watched.</>
      : <>The director wants your view on {name} ({call.position}).</>} Reply by S{call.expires.season} W{call.expires.week}.</p>
    <RoleDemandLine demand={call.roleDemand} />
    {loan ? <VacancyLoanStatus recommendationId={loan.id} /> : call.closed ? <p className="mt-2 text-sm">{call.closed}</p> : nominee ? <SeniorIntroductionPanel playerId={nominee.playerId}
      reportId={nominee.source.kind === "report" ? nominee.source.id : undefined} preferredClubId={club.id} onlyPreferred /> : <>
      {openVacancy && book.length > 0 && <label className="mt-3 grid min-w-0 max-w-md grid-cols-[minmax(0,1fr)] gap-1 text-sm">Choose a candidate
        <select ref={candidatePicker} value={player?.id} onChange={e => { pick(e.target.value); setBookingFeedback(""); }}
          className="min-h-11 w-full min-w-0 max-w-full rounded border border-[var(--border)] bg-[var(--background)] px-2">
          {book.map(p => <option key={p.id} value={p.id}>{p.firstName} {p.lastName} · {p.id === call.playerId ? "Director’s suggestion" : "Agency scouting book"}</option>)}
        </select></label>}
      {openVacancy && player && <TrialRoleCase state={state} playerId={player.id} position={call.position} name={name} />}
      {openVacancy && <TrialComparison vacancyId={call.id} deadline={call.expires} nomineeId={picked || undefined} onReview={id => {
        pick(id); setBookingFeedback(""); candidatePicker.current?.focus();
      }} />}
      {openVacancy && player && <TrialEnquiries vacancyId={call.id} playerId={player.id} />}
      {openVacancy && player && filed && <VacancyLoanChoice callId={call.id} playerId={player.id} reportId={filed.id} />}
      {player && fixture && <div className="mt-2">
        <p className="mb-1 text-sm">{state.clubs[fixture.homeClubId]?.name} v {state.clubs[fixture.awayClubId]?.name} · W{fixture.week}. Check the team sheet for {name} at kickoff.</p>
        <Button size="sm" variant="outline" className="min-h-11"
          disabled={isWeekPlanningLocked(state)} onClick={() => {
          const callId = player.id === call.playerId && call.fixtureIds.includes(fixture.id) ? call.id : undefined;
          if (booked) {
            openMatch(fixture.id, callId);
            const store = useGameStore.getState(), match = store.activeMatch;
            if (match?.fixtureId === fixture.id && [...(match.homeStarterIds ?? []), ...(match.awayStarterIds ?? [])].includes(player.id))
              store.setFocus(player.id, "general");
            return;
          }
          schedule(fixture.id, callId);
          const saved = useGameStore.getState().gameState?.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === fixture.id);
          setBookingFeedback(saved ? "" : "Make room in this week's calendar before booking the match.");
        }}>
          {booked ? "Watch the booked match" : "Book the match for " + name}
        </Button>
        {bookingFeedback && !booked && <p role="status" className="mt-1 text-sm">{bookingFeedback}</p>}
      </div>}
      {!watched && !field && !fixture && <p className="mt-2 text-sm">Check the next team sheet for another chance to watch.</p>}
      {field && !filed && <div className="my-3 text-sm">
        <p>{field.employeeName} · S{field.createdSeason} W{field.createdWeek} · {field.fixtureVisit?.groundName ?? "Fixture coverage"}</p>
        {field.fixtureVisit?.disagreement && <p>{field.fixtureVisit.disagreement}</p>}
        {field.status === "approved" ? <Button disabled={locked} variant="outline" onClick={() => endorse(call.id, field.id)}>
          Back {field.employeeName}’s report</Button> : getWeeklyStaffSignoffs(state.finances!, state.scout, { week: state.currentWeek, season: state.currentSeason }).remaining > 0 ?
          <Button disabled={locked} variant="outline" onClick={() => approve(field.id)}>Sign off {field.employeeName}’s work</Button>
          : <p>Weekly report sign-offs used. Review again next week.</p>}
      </div>}
      {player && watched && <div className="mt-2 text-sm">Watched in S{watched.season} W{watched.week}. {!filed && <Button size="sm" variant="outline" onClick={() => {
        select(player.id); open("reportWriter");
      }}>Write a report on {name}</Button>}</div>}
      {filed && <details className="my-2 text-sm"><summary className="cursor-pointer py-2">Your report · S{filed.submittedSeason} W{filed.submittedWeek}</summary><p>{filed.summary}</p></details>}
      {player && filed && (filed.recommendedAction === "pass"
        ? filed.seniorPassDeliveries?.some(d => d.clubId === club.id)
          ? <p>{club.name} received your advice to pass on {name}. {openVacancy && "The trial place is still open."}</p>
          : <Button variant="outline" disabled={locked} onClick={() => close(call.id, filed.id)}>Send advice to pass on {name}</Button>
        : <SeniorIntroductionPanel key={player.id} playerId={player.id} reportId={filed.id} preferredClubId={club.id} onlyPreferred />)}
      <Button size="sm" variant="ghost" disabled={locked} onClick={() => close(call.id)}>Close without a recommendation</Button>
    </>}
    {call.nominationId && <TrialReturnReceiptNote receipt={state.placementFollowThrough?.recommendations?.[call.nominationId]?.returnEvidence} />}
    {(call.closed || call.nominationId) && <RecordedTrialPreference vacancyId={call.id} />}
  </section>;
}
