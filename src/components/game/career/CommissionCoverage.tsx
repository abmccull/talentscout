"use client";

import type { GameState, ClientFieldwork } from "@/engine/core/types";
import { WEEKDAY_NAMES } from "@/engine/core/gameDate";
import { buildCommissionVisit, canBookOwnerCommissionVisit, eligibleCoverageStaff, hasCommissionDayPassed, offerVisitRestriction } from "@/engine/finance/clientCoverage";
import type { ClientFieldworkOffer } from "@/engine/finance/clientFieldwork";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";

export function OfferVisitTerms({ state, offer, playerId }: { state: GameState; offer: ClientFieldworkOffer; playerId?: string }) {
  if (!playerId) return null;
  if (offer.question.evidenceRule !== "commissionVisit") {
    return <p className="text-sm">You can answer from qualifying evidence already in your notebook.</p>;
  }
  const visit = buildCommissionVisit(state, { ...offer, playerId });
  const restriction = offerVisitRestriction(state, offer, playerId);
  if (!visit) return <p className="text-sm">{restriction}</p>;
  const weekday = WEEKDAY_NAMES[visit.day];
  const slot = state.schedule.activities[visit.day];
  return <p className="text-sm"><strong>{weekday} · {visit.ground.groundName}</strong>{" · S"}{visit.season} W{visit.week}.{" "}
    {slot ? "You have " + slot.description + " booked that day. " : "Your visit takes this day in the planner. "}
    Paid advice requires a recorded observation from this visit or a named employee’s return. {restriction}</p>;
}

export function CommissionCoverage({ state, job }: { state: GameState; job: ClientFieldwork }) {
  const visit = job.visit;
  if (!visit) return null;
  const weekday = WEEKDAY_NAMES[visit.day];
  const isThisWeek = state.currentWeek === visit.week && state.currentSeason === visit.season;
  const slot = isThisWeek ? state.schedule.activities[visit.day] : undefined;
  const personallyBooked = slot?.commissionVisitId === job.id;
  const employeeName = job.staffNote?.employeeName ?? state.finances?.employees.find(e => e.id === visit.employeeId)?.name;
  const store = useGameStore.getState();
  const staff = eligibleCoverageStaff(state, job);
  const subject = resolvePlayerEntity(state, job.playerId)?.player;
  return <section aria-label="Commission visit" className="space-y-2 border-l-2 border-[var(--border)] pl-3 text-sm">
    <p className="font-semibold">{weekday} · {visit.ground.groundName}</p>
    <p>{subject && subject.firstName + " " + subject.lastName + " · "}{visit.ground.pitchName} · S{visit.season} W{visit.week}</p>
    {visit.status === "missed" ? <p>This visit passed without coverage.</p>
      : visit.status === "attended" ? <><p>{employeeName ? employeeName + " attended for the agency." : "You attended this visit."}</p>
        {job.staffNote && job.staffNote.readings.length > 0 && <p>{job.staffNote.readings.join(" · ")}</p>}</>
      : isThisWeek && hasCommissionDayPassed(state, visit.day) ? <p>{personallyBooked || visit.status === "assigned"
        ? "The booked visit has passed. Its outcome will appear at the end of the week." : "This visit passed without coverage."}</p>
      : visit.status === "assigned" ? <p>{employeeName ?? "Your employee"} covers the client visit. You can book your own work on {weekday}.</p>
      : <><p>{personallyBooked ? "Your calendar includes the client visit." : slot
        ? "Your " + weekday + " is booked for " + slot.description + ". Change that booking to attend personally."
        : "Choose who will cover this visit."}</p>
        {personallyBooked && job.question?.evidenceRule === "commissionVisit" && <p>During a personal watch, use “Interpret this frame” to record a reading for the club.</p>}
        <div className="flex flex-wrap gap-2">
          {!personallyBooked && <Button variant="outline" disabled={!canBookOwnerCommissionVisit(state, job)}
            onClick={() => store.bookPersonalClientVisit()}>Cover the visit personally</Button>}
          {staff.map(employee => <Button key={employee.id} variant="outline" onClick={() => store.delegateClientFieldwork(employee.id)}>
            Assign {employee.name}
          </Button>)}
        </div></>}
  </section>;
}
