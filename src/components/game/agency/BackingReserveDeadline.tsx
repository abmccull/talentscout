"use client";

import { useMemo } from "react";
import type { GameState } from "@/engine/core/types";
import type { ProspectBackingCase } from "@/engine/core/types/prospectBacking";
import { addGameWeeks, gameDateOrdinal } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { backingWatchEvidence } from "@/engine/finance/backingWatch";
import { prospectBackingOptions, backingReservePrimaries } from "@/engine/reports/prospectBacking";
import { backingReports } from "@/engine/reports/prospectBackingAccess";
import { backingRegistrationTiming } from "@/engine/reports/backingRegistrationTiming";
import { collectYouthCasePlayerIds } from "@/engine/youth/youthCaseFocus";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { useGameStore } from "@/stores/gameStore";
import { ProspectBackingCase as CaseFile } from "./ProspectBackingCase";

// Only dated constraints can make this the final week. A squad or price can change at any time.
function canFileLater(state: GameState, item: ProspectBackingCase, clubId: string) {
  const next = addGameWeeks(state.fixtures, { season: state.currentSeason, week: state.currentWeek }, 1);
  if (gameDateOrdinal(item.expires) < gameDateOrdinal(next)) return false;
  const dated = { ...state, currentSeason: next.season, currentWeek: next.week };
  return backingReports(state, item, clubId).some(report => {
    if (report.decisionDeadlineSeason && report.decisionDeadlineWeek && gameDateOrdinal(next) >
      gameDateOrdinal({ season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek })) return false;
    return backingRegistrationTiming(dated, item, report.id, clubId)?.status !== "outOfTime";
  });
}

function closingReserves(state: GameState, visiblePlayers?: ReadonlySet<string>) {
  if (isWeekPlanningLocked(state) || state.finances?.agencySolvency?.status === "bankrupt") return [];
  return Object.values(state.prospectBacking ?? {}).flatMap(item => {
    const held = item.reserve;
    if (!held || held.ready || item.status !== "investigating" || item.destination?.clubId !== held.clubId) return [];
    if (visiblePlayers && !visiblePlayers.has(item.playerId)) return [];
    if (canFileLater(state, item, held.clubId)) return [];
    const primary = backingReservePrimaries(state, item).find(p => p.id === held.primaryReferralId && p.clubId === held.primaryClubId);
    if (!primary) return [];
    const offer = prospectBackingOptions(state, item.id).find(o => o.clubId === held.clubId);
    if (!offer?.reportId || offer.restriction || offer.market.reply?.status !== "invite" || !offer.quotes.length) return [];
    if (offer.requiresRoleEvidence && !backingWatchEvidence(state, item.playerId, held.clubId, offer.question, item.opened)) return [];
    return [{ item, primary, club: offer.clubName }];
  });
}

export function BackingReserveDeadline({ state, reviewing, review }: {
  state: GameState; reviewing?: string; review: (id?: string) => void;
}) {
  const busy = useGameStore(s => Boolean(s.weekSimulation || s.activeMatch || s.activeSession));
  const visiblePlayers = useMemo(() => IS_YOUTH_EARLY_ACCESS ? collectYouthCasePlayerIds(state) : undefined, [state]);
  const rows = useMemo(() => busy ? [] : closingReserves(state, visiblePlayers), [state, busy, visiblePlayers]);
  const file = reviewing && state.prospectBacking?.[reviewing];
  const visibleFile = file && (!visiblePlayers || visiblePlayers.has(file.playerId)) ? file : undefined;
  if (busy || isWeekPlanningLocked(state) || state.finances?.agencySolvency?.status === "bankrupt" || (!rows.length && !visibleFile)) return null;
  return <section aria-label="Reserve filing deadlines" className="mb-4 border-l-2 border-amber-400 pl-3 text-sm">
    {rows.map(({ item, primary, club }) => <div key={item.id} className="py-1">
      <h2 className="font-semibold">Last week to recommend {item.playerName} to {club}</h2>
      <p>{primary.clubName} can still reply through S{primary.expires.season} W{primary.expires.week}.
        {" "}You can keep waiting or cancel the reserve to review {club}’s current terms.</p>
      {reviewing !== item.id && <button type="button" className="min-h-11 text-start font-semibold text-[var(--primary)] underline underline-offset-4"
        onClick={() => review(item.id)}>Review {item.playerName}’s file</button>}
    </div>)}
    {visibleFile && <><CaseFile caseId={visibleFile.id} /><button type="button" className="min-h-11 underline" onClick={() => review()}>Close file</button></>}
  </section>;
}
