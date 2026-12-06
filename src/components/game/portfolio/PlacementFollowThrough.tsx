"use client";

import { isSourcedAlumniEvent } from "@/engine/youth/alumniEvidence";
import { useState } from "react";
import type { GameDate, GameState } from "@/engine/core/types";
import type { AgencyPlacementAgreement } from "@/engine/core/types/agencyPlacement";
import { gameDateOrdinal, getWeekFixtureIds } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { canAttendReturnWatch } from "@/engine/world/observationBooking";
import { academyPitchRecommendation, reportRecommendation, type PlacementRecommendation } from "@/engine/finance/placementRecommendationMemory";
import { minutesConversationKey, playingTimeEvidence } from "@/engine/finance/placementFollowThrough";
import { placementScoutingRecord } from "@/engine/finance/placementScoutingRecord";
import { registeredAgencyLoans } from "@/engine/finance/agencyLoanPlacements";
import type { PlayerPortfolioRow } from "@/engine/youth/playerPortfolio";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import { TrialReturnReceiptNote } from "../calendar/TrialReturnReceipt";
import { portfolioMoney } from "./PlayerPortfolioAgreements";

const dated = (date: GameDate) => "S" + date.season + " W" + date.week;

function Judgment({ row }: { row: PlacementRecommendation }) {
  return <>
    <TrialReturnReceiptNote receipt={row.returnEvidence} />
    {row.judgment && <p><strong>{row.judgment.fromComparison ? "Your trial preference" : "Your report"} · {dated(row.judgment.date)}</strong> · {row.judgment.reason}</p>}
    {row.witness && <p>{row.witness.name} · {dated(row.witness.date)}{row.witness.detail ? " · " + row.witness.detail : " · personally watched this player."}</p>}
  </>;
}

export function PlacementFollowThrough({ state, player, agreements }: { state: GameState; player: PlayerPortfolioRow; agreements: AgencyPlacementAgreement[] }) {
  const [feedback, setFeedback] = useState("");
  const store = useGameStore.getState();
  const clubId = player.currentClubId;
  const currentCall = clubId && state.placementFollowThrough?.minutesCalls?.[minutesConversationKey(player.playerId, clubId)];
  const calls = Object.values(state.placementFollowThrough?.minutesCalls ?? {}).filter(call => call.playerId === player.playerId);
  const callable = !!clubId && playingTimeEvidence(state, player, clubId);
  const archived = state.finances?.agencySolvency?.status === "bankrupt";
  const fixture = currentCall && !archived && !isWeekPlanningLocked(state) && state.scout.primarySpecialization !== "youth"
    && canAttendReturnWatch(state, player.playerId) ? getWeekFixtureIds(state.fixtures, state.currentSeason, state.currentWeek)
      .map(id => getAttendableFixture(state,id)).find(f => f && (f.homeClubId === clubId || f.awayClubId === clubId)) : undefined;
  const booked = fixture && state.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === fixture.id);
  const notes: { id: string; clubId: string; signed: GameDate; row?: PlacementRecommendation; origin?: string; outcome?: string; payment?: string; loanTerms?: string }[] = [];
  for (const loan of registeredAgencyLoans(state)) {
    if (loan.playerId !== player.playerId) continue;
    const rec = state.loanRecommendations?.find(r => r.id === loan.recommendationId);
    const row = state.placementFollowThrough?.recommendations?.[loan.recommendationId] ?? (rec && reportRecommendation(
      state, loan.recommendationId, loan.playerId, loan.clubId, { season: rec.season, week: rec.week }, state.reports?.[loan.reportId]));
    const roleLabels = { key: "key player", regular: "regular first-team player", rotation: "rotation player", prospect: "development prospect" };
    const appearance = state.placementFollowThrough?.firstAppearances?.[loan.movementId];
    notes.push({ id: loan.loanDealId, clubId: loan.clubId, signed: loan.signed, row, loanTerms:
      "Loan from " + (state.clubs[loan.parentClubId]?.name ?? "the parent club") + (loan.role ? " as a " + roleLabels[loan.role] : "")
      + " · planned return " + dated(loan.plannedReturn) + ".",
      outcome: appearance && "First recorded appearance at the borrowing club · " + dated(appearance.date) + " · " + appearance.opponent + " · " + appearance.minutes + " min.",
      payment:
      "£0 agency fee for this loan." + (loan.clubLoanFee ? " Club-to-club loan fee " + portfolioMoney(loan.clubLoanFee) + "." : "") });
  }
  for (const agreement of agreements) {
    const row = agreement.scoutingRecord?.recommendation ?? placementScoutingRecord(state, { ...agreement, id: agreement.quoteId })?.recommendation;
    const source = state.placementFollowThrough?.firstAppearances?.[agreement.id];
    const paid = agreement.clauses.flatMap(c => (c.payments ?? []).filter(p => p.amount > 0).map(p => ({ ...p, kind: c.kind })))
      .sort((a,b) => gameDateOrdinal(b.date) - gameDateOrdinal(a.date) || b.amount - a.amount)[0];
    const origin = agreement.staffOrigin;
    notes.push({ id: agreement.id, clubId: agreement.clubId, signed: agreement.signed, row, origin: origin?.employeeName
      && (origin.employeeName + " brought this player to the agency" + (origin.retainedOn ? " in " + dated(origin.retainedOn) : "") + "."),
      outcome: source && "First recorded senior appearance for the placement club · " + dated(source.date) + " · " + source.opponent + " · " + source.minutes + " min.",
      payment: paid && dated(paid.date) + " · " + portfolioMoney(paid.amount) + " received for " + (paid.kind === "registration" ? "registration" : "the " + paid.kind + " clause") + "." });
  }
  for (const alum of state.alumniRecords ?? []) {
    if (alum.playerId !== player.playerId) continue;
    const signed = { season: alum.placedSeason, week: alum.placedWeek };
    const twin = notes.find(note => note.clubId === alum.placedClubId && gameDateOrdinal(note.signed) === gameDateOrdinal(signed));
    const debut = alum.milestones?.find(m => m.type === "firstTeamDebut" && isSourcedAlumniEvent(m) && gameDateOrdinal(m) > gameDateOrdinal(signed));
    if (twin) { if (!twin.outcome && debut) twin.outcome = debut.description; continue; }
    const pitch = alum.placementReportId && state.placementReports?.[alum.placementReportId];
    const source = alum.originatingReportId ? state.reports?.[alum.originatingReportId] : undefined;
    const row = (pitch && pitch.targetClubId === alum.placedClubId && academyPitchRecommendation(state, pitch.id, player.playerId))
      || (source && reportRecommendation(state, alum.id, player.playerId, alum.placedClubId, signed, source));
    notes.push({ id: alum.id, clubId: alum.placedClubId, signed, row, outcome: debut?.description });
  }
  return <section className="space-y-3 border-t border-[var(--border)] pt-3" aria-label="Placement follow-through">
    <h3 className="font-semibold">Why you backed this player</h3>
    {notes.length ? notes.map(note => <div key={note.id} className="space-y-1">
      <h4 className="font-medium">{state.clubs[note.clubId]?.name ?? "Placement club"} · {note.loanTerms ? "loan started" : "signed"} {dated(note.signed)}</h4>
      {note.loanTerms && <p>{note.loanTerms}</p>}
      {note.row?.judgment || note.row?.witness ? <Judgment row={note.row} /> : <p className="text-[var(--muted-foreground)]">No dated recommendation survives for this placement.</p>}
      {note.origin && <p>{note.origin}</p>}
      {note.outcome && <p>{note.outcome}</p>}{note.payment && <p>{note.payment}</p>}
    </div>) : <p className="text-[var(--muted-foreground)]">No dated recommendation survives for this placement.</p>}
    {calls.map(call => <div key={minutesConversationKey(call.playerId,call.clubId)} className="space-y-1 border-l-2 border-[var(--border)] pl-3">
      <h4 className="font-medium">{call.speaker} · {dated(call.date)}</h4><p>{call.detail}</p>
      <p className="text-[var(--muted-foreground)]">{call.fixtures.map(f => f.opponent + " " + dated(f) + " · " + f.minutes + " min").join(" / ")}</p>
      {call.update && <p>{dated(call.update.date)} · {call.update.detail}</p>}
    </div>)}
    {callable && clubId && <Button size="sm" variant="outline" onClick={() => store.enquirePlacementMinutes(player.playerId, clubId)}>Ask the club about playing time</Button>}
    {fixture && <Button size="sm" variant="outline" onClick={() => {
      if (booked) {
        store.startMatch(fixture.id);
        const match = useGameStore.getState().activeMatch;
        if (match?.fixtureId === fixture.id && [...(match.homeStarterIds ?? []), ...(match.awayStarterIds ?? [])].includes(player.playerId))
          store.setFocus(player.playerId, "general");
        return;
      }
      const hasQuestion = !!state.followUpQuestions?.[player.playerId];
      store.scheduleMatch(fixture.id, undefined, hasQuestion ? player.playerId : undefined);
      if (useGameStore.getState().gameState?.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === fixture.id)) setFeedback("Return watch booked.");
      else setFeedback("The watch could not be booked. Check your available calendar slots and travel.");
    }}>{booked ? "Watch the booked match" : "Book a return watch"} · {state.clubs[fixture.homeClubId].name} v {state.clubs[fixture.awayClubId].name}</Button>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}
