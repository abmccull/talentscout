"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getSeasonLength } from "@/engine/core/gameDate";
import { isForcedRestRequired } from "@/engine/core/calendar";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import type { GameState } from "@/engine/core/types";
import { getWeeklyStaffSignoffs, rankStaffWorkProducts, staffDeliveryRestriction } from "@/engine/finance/staffWorkReview";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { availableStaffReferrals } from "@/engine/finance/staffReferralWatch";
import { useGameStore } from "@/stores/gameStore";

const views = { awaitingReview: "New leads", keptPrivate: "Kept privately", passedPrivate: "Passed", signed: "Signed off" } as const;
type View = keyof typeof views;

export function StaffWorkQueue({ state }: { state: GameState }) {
  const triage = useGameStore(store => store.triageStaffWorkProduct);
  const signOff = useGameStore(store => store.approveStaffWorkProduct);
  const focusCalendar = useGameStore(store => store.setPendingCalendarActivity);
  const selectPlayer = useGameStore(store => store.selectPlayer);
  const setScreen = useGameStore(store => store.setScreen);
  const [view, setView] = useState<View>("awaitingReview");
  const [page, setPage] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const finances = state.finances;
  if (!finances?.staffWorkProducts?.length) return null;
  const date = { season: state.currentSeason, week: state.currentWeek };
  const seasonLength = getSeasonLength(state.fixtures, date.season);
  const list = finances.staffWorkProducts.filter(product => {
    if (view === "signed") return product.status === "approved" || product.status === "delivered";
    return product.status === view || (view === "passedPrivate" && product.status === "rejected");
  });
  const ranked = rankStaffWorkProducts(list, finances, date, seasonLength);
  const pages = Math.max(1, Math.ceil(ranked.length / 4));
  const currentPage = Math.min(page, pages - 1);
  const slots = getWeeklyStaffSignoffs(finances, state.scout, date);
  const referrals = availableStaffReferrals(state);
  const planningClosed = isWeekPlanningLocked(state) || isForcedRestRequired(state.scout.fatigue);
  return (
    <Card id="report-staff-queue" className="mt-6" data-testid="staff-work-review-queue">
      <CardHeader>
        <CardTitle>Staff scouting desk</CardTitle>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label>Show <select value={view} className="min-h-11 rounded border border-zinc-600 bg-zinc-900 px-2"
            onChange={event => { setView(event.target.value as View); setPage(0); }}>
            {Object.entries(views).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <p className="text-sm text-zinc-300">Weekly sign-offs available: {slots.remaining} of {slots.capacity}</p>
        </div>
        <p role="status" aria-live="polite" className="text-sm">{announcement}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {!list.length && <p>No staff leads in this view.</p>}
        {ranked.slice(currentPage * 4, (currentPage + 1) * 4).map(({ product, preview }) => {
          const person = resolvePlayerEntity(state, product.playerId);
          const name = person ? `${person.player.firstName} ${person.player.lastName}` : "Former prospect";
          const client = product.clientClubId ? state.clubs[product.clientClubId] : undefined;
          const protectedLead = staffDeliveryRestriction(state, product, person);
          function change(status: "awaitingReview" | "keptPrivate" | "passedPrivate") {
            triage(product.id, status);
            setAnnouncement(`${name} · ${views[status]}`);
          }
          return <article key={product.id} aria-label={`Staff lead for ${name}`} className="border-t border-zinc-700 py-3">
            <h3 className="font-semibold">{name}</h3>
            <p className="text-sm text-zinc-300">{product.employeeName} · S{product.createdSeason} W{product.createdWeek}
              {product.unsignedYouthId && " · Unsigned at coverage"}</p>
            <ul className="my-2 space-y-1 text-sm">{product.signals.map(signal => <li key={signal.id}>{signal.statement}</li>)}</ul>
            {product.limitation && <p className="mb-2 text-sm text-zinc-300">{product.limitation}</p>}
            {product.fixtureVisit && <p className="mb-2 text-xs text-zinc-300">
              {product.fixtureVisit.groundName || "Booked fixture"} · {product.fixtureVisit.kind === "associate"
                ? `Local associate, £${product.fixtureVisit.fee} paid` : "Covered on payroll"}.
              {product.fixtureVisit.disagreement && ` Different reading · ${product.fixtureVisit.disagreement} Keep this report to arrange another watch.`}
            </p>}
            {client && view !== "signed" && <p className="mb-2 text-sm">{client.name} · {preview.priorityReason}
              {" "}Sign-off quality {preview.signedOffQualityScore}/100
              {preview.deadline && ` · Due S${preview.deadline.season} W${preview.deadline.week}`}
              {protectedLead && ` · ${protectedLead}`}
            </p>}
            {view === "signed" ? <p className="text-sm">{product.status === "delivered" ? `Delivered to ${client?.name ?? "client"}` : "Signed off privately"}
              {" "}· S{product.reviewedSeason} W{product.reviewedWeek} · {product.signedOffQualityScore ?? product.qualityScore}/100</p>
              : <div className="flex flex-wrap gap-2">
                {(view === "awaitingReview" || view === "passedPrivate") && product.status !== "rejected" &&
                  <Button size="sm" variant="outline" onClick={() => change("keptPrivate")}>Keep privately</Button>}
                {view !== "passedPrivate" && <Button size="sm" variant="ghost" onClick={() => change("passedPrivate")}>Pass for now</Button>}
                {view === "keptPrivate" && <Button size="sm" variant="ghost" onClick={() => change("awaitingReview")}>Return to new leads</Button>}
                {client && view !== "passedPrivate" && <Button size="sm" disabled={!slots.remaining || !!protectedLead}
                  onClick={() => {
                    signOff(product.id);
                    const status = useGameStore.getState().gameState?.finances?.staffWorkProducts.find(item => item.id === product.id)?.status;
                    setAnnouncement(status === "delivered" ? `${name} delivered to ${client.name}.` :
                      status === "approved" ? `${name} signed off. The client did not credit this delivery.` : "This lead could not be signed off.");
                  }}>Sign off for {client.name}</Button>}
              </div>}
            {(view === "keptPrivate" || view === "signed") && referrals.has(product.playerId) && (
              <Button size="sm" variant="outline" className="mt-2" disabled={planningClosed} onClick={() => {
                focusCalendar({ type: "followUpSession", targetId: product.playerId, label: `Watch ${name}`, staffReferralWatch: true });
                setScreen("calendar");
              }}>{planningClosed ? "Plan a watch next week" : "Arrange a personal watch"}</Button>
            )}
            {(view === "keptPrivate" || view === "signed") && person && !person.isRetired && !person.isUnsignedYouth &&
              <Button size="sm" variant="outline" className="mt-2" onClick={() => {
                selectPlayer(product.playerId);
                setScreen("playerProfile");
              }}>Open player dossier</Button>}
          </article>;
        })}
        {pages > 1 && <nav aria-label="Staff lead pages" className="flex items-center gap-3">
          <Button variant="outline" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</Button>
          <span>{currentPage + 1} of {pages}</span>
          <Button variant="outline" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</Button>
        </nav>}
      </CardContent>
    </Card>
  );
}
