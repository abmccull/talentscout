"use client";

import type { GameState } from "@/engine/core/types";
import { useEffect, useRef, useState } from "react";
import { currentSeniorCallFixture, seniorCallEvidence } from "@/engine/finance/seniorScoutingCalls";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { SeniorIntroductionPanel } from "../agency/SeniorIntroductionPanel";

export function SeniorScoutingCallPanel({ state, focusOnOpen, onFocusHandled }: { state: GameState; focusOnOpen: boolean; onFocusHandled: () => void }) {
  const schedule = useGameStore(s => s.scheduleMatch);
  const openMatch = useGameStore(s => s.startMatch);
  const select = useGameStore(s => s.selectPlayer);
  const open = useGameStore(s => s.setScreen);
  const [bookingFeedback, setBookingFeedback] = useState("");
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
  const player = state.players[call.playerId], club = state.clubs[call.clubId];
  if (!player || !club) return null;
  const name = player.firstName + " " + player.lastName;
  const fixture = currentSeniorCallFixture(state, call);
  const booked = fixture && state.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === fixture.id);
  const watched = seniorCallEvidence(state, call);
  const filed = watched && Object.values(state.reports).some(r => r.playerId === player.id && r.scoutId === state.scout.id
    && r.conviction !== "note" && r.recommendedAction !== "pass" && seniorCallEvidence(state, call, r.evidenceObservationIds ?? []));
  return <section aria-label="First-team scouting call" className="mb-5 border-b border-[var(--border)] pb-4">
    <h2 tabIndex={-1} ref={title} className="scroll-mt-28 font-semibold text-white">First-team call from {club.name}</h2>
    <p className="mt-1 text-sm">{call.reason}. The director wants your view on {name} ({player.position}) by S{call.expires.season} W{call.expires.week}.</p>
    {call.closed ? <p className="mt-2 text-sm">{call.closed}</p> : <>
      {!watched && fixture && <div className="mt-2">
        <p className="mb-1 text-sm">{state.clubs[fixture.homeClubId]?.name} v {state.clubs[fixture.awayClubId]?.name} · W{fixture.week}. Check the team sheet for {name} at kickoff.</p>
        <Button size="sm" variant="outline" disabled={isWeekPlanningLocked(state)} onClick={() => {
          if (booked) return openMatch(fixture.id, call.id);
          schedule(fixture.id, call.id);
          const saved = useGameStore.getState().gameState?.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === fixture.id);
          setBookingFeedback(saved ? "" : "Make room in this week's calendar before booking the match.");
        }}>
          {booked ? "Watch the booked match" : "Book the match for " + name}
        </Button>
        {bookingFeedback && !booked && <p role="status" className="mt-1 text-sm">{bookingFeedback}</p>}
      </div>}
      {!watched && !fixture && <p className="mt-2 text-sm">Check the next team sheet for another chance to watch.</p>}
      {watched && <div className="mt-2 text-sm">Watched in S{watched.season} W{watched.week}. {!filed && <Button size="sm" variant="outline" onClick={() => {
        select(player.id); open("reportWriter");
      }}>Write a report on {name}</Button>}</div>}
      {watched && filed && <SeniorIntroductionPanel playerId={player.id} preferredClubId={club.id} />}
    </>}
  </section>;
}
