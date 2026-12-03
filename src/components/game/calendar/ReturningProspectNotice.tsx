"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Activity, GameState } from "@/engine/core/types";
import { gameDateOrdinal, getWeekFixtureIds } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { returningProspect } from "@/engine/reports/prospectReturns";
import { canAttendReturnWatch } from "@/engine/world/observationBooking";
import { continentalVisitRestriction, CONTINENTAL_MATCH_DAY } from "@/engine/world/continentalCompetition";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { getScoutHomeCountry, isScoutAbroad } from "@/engine/world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { useGameStore } from "@/stores/gameStore";
import { resolvePendingFeaturedActivity } from "./pendingFocus";
import { findEyeTestSourceMark } from "@/engine/observation/eyeTestFollowUp";
import { findSavedFilm, identifiedFilmMark } from "@/engine/observation/frameComparison";

const ReportFilm = dynamic(() => import("../observation/ArchivedFilmReplay").then(m => m.OriginalReportFilm));
const ArchivedFilm = dynamic(() => import("../observation/ArchivedFilmReplay").then(m => m.ArchivedFilmReplay));

function availableFixture(state: GameState, playerId: string) {
  const player = state.players[playerId];
  if (!player?.clubId || state.scout.primarySpecialization === "youth") return;
  const location = normalizeCountryKey(isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout));
  for (const id of getWeekFixtureIds(state.fixtures, state.currentSeason, state.currentWeek)) {
    const fixture = getAttendableFixture(state, id);
    if (!fixture || (fixture.homeClubId !== player.clubId && fixture.awayClubId !== player.clubId)
      || fixture.simulationDetail === "abstract" || continentalVisitRestriction(state, fixture, CONTINENTAL_MATCH_DAY)) continue;
    if (normalizeCountryKey(fixture.continentalHostCountry ?? state.leagues[fixture.leagueId]?.country) === location) return fixture;
  }
}

export function ReturningProspectNotice({ state, onSelect }: { state: GameState; onSelect: (activity: Activity) => void }) {
  const lead = useMemo(() => returningProspect(state), [state]);
  const simulating = useGameStore(s => Boolean(s.weekSimulation));
  const [feedback, setFeedback] = useState<{ id: string; message: string }>();
  if (!lead) return null;
  const store = useGameStore.getState();
  const locked = simulating || isWeekPlanningLocked(state);
  const { playerId, pass, signal, name } = lead;
  const game = availableFixture(state, playerId);
  const booked = game && state.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === game.id);
  const filed = pass.report?.evidenceAssessment;
  const filedMarks = filed?.witnessedMarks?.filter(m => m.playerId === playerId && !m.contextual) ?? [];
  let visit = pass.journalId ? state.reflectionJournal?.[pass.journalId] : undefined;
  let citedMarkId: string | undefined;
  if (!visit && !filedMarks.some(m => findSavedFilm(filed?.filedFilm, m.clipId))) {
    for (const citation of filedMarks) {
      const source = findEyeTestSourceMark(state, playerId, citation.id);
      if (source && gameDateOrdinal(source.entry) <= gameDateOrdinal(pass.at) && findSavedFilm(source.entry.eyeTestClips, citation.clipId)) {
        visit = source.entry;
        citedMarkId = citation.id;
        break;
      }
    }
  }
  const mark = visit?.eyeTestMarks?.find(m => (!citedMarkId || citedMarkId === m.id) && m.playerId === playerId
    && identifiedFilmMark(m, visit?.eyeTestClips) && findSavedFilm(visit?.eyeTestClips, m.clipId));
  const canRevisit = state.players[playerId]?.clubId || Object.values(state.unsignedYouth ?? {}).some(y => y.player.id === playerId && !y.retired && !y.placed);
  const followUp = !game && canRevisit && canAttendReturnWatch(state, playerId)
    ? resolvePendingFeaturedActivity(store.getAvailableCalendarActivities(), { type: "followUpSession", targetId: playerId, label: "Revisit " + name }, state.players)
    : undefined;
  return <section aria-label="Back on your radar" className="my-2 space-y-2 border-y border-[var(--border)] py-3 text-sm">
    <h2 className="font-editorial text-xl">Back on your radar · {name}</h2>
    <p>{signal.source} · S{signal.season} W{signal.week}. {signal.description}</p>
    <blockquote className="border-l-2 border-[var(--border)] pl-3">
      <span className="block text-[var(--muted-foreground)]">Your pass · S{pass.at.season} W{pass.at.week}</span>{pass.note}
    </blockquote>
    {pass.report && !mark && <ReportFilm report={pass.report} playerId={playerId} />}
    {mark && <ArchivedFilm mark={mark} clip={findSavedFilm(visit?.eyeTestClips, mark.clipId)} />}
    <div className="flex flex-wrap items-center gap-2">
      {game && <Button size="sm" variant="outline" disabled={locked} onClick={() => {
        if (booked) {
          store.startMatch(game.id);
          const active = useGameStore.getState().activeMatch;
          if (active?.fixtureId === game.id && (active.homeStarterIds?.includes(playerId) || active.awayStarterIds?.includes(playerId))) store.setFocus(playerId, "general");
          return;
        }
        store.scheduleMatch(game.id);
        if (!useGameStore.getState().gameState?.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === game.id)) {
          setFeedback({ id: signal.id, message: "Make room on your calendar to book this match." });
        }
      }}>{booked ? "Watch booked match" : "Book " + state.clubs[game.homeClubId].shortName + " v " + state.clubs[game.awayClubId].shortName}</Button>}
      {followUp && <Button size="sm" variant="outline" disabled={locked} onClick={() => onSelect(followUp)}>Plan a return watch</Button>}
      {pass.report && <Button size="sm" variant="ghost" onClick={() => store.openFiledReport(pass.report!.id)}>Open original report</Button>}
      <Button size="sm" variant="ghost" disabled={locked} onClick={() => store.resolveProspectReturn(playerId, signal.id, "track")}>Track again</Button>
      <Button size="sm" variant="ghost" disabled={locked} onClick={() => store.resolveProspectReturn(playerId, signal.id, "stand")}>Let the pass stand</Button>
    </div>
    {feedback?.id === signal.id && !booked && <p role="status">{feedback.message}</p>}
  </section>;
}
