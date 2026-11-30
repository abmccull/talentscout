"use client";

import { useState } from "react";
import type { GameState } from "@/engine/core/types";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/stores/gameStore";
import {
  clientFieldworkOffers,
  fieldworkProspects,
  fieldworkReports,
} from "@/engine/finance/clientFieldwork";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { isAgencyCareer } from "@/engine/finance/agency";
import { getCommissionDisclosureRisk } from "@/engine/youth/caseWork";

export function ClientFieldworkPanel({ state }: { state: GameState }) {
  const requested = useGameStore(s => s.requestedClientWork);
  const [offerId, setOfferId] = useState(requested?.offerId ?? "");
  const [playerId, setPlayerId] = useState(requested?.playerId ?? "");
  const store = useGameStore.getState();
  const finances = state.finances;
  if (!finances || state.scout.careerPath === "club") return null;
  const work = finances.clientFieldwork ?? [];
  const job = work.find((j) => j.status === "active");
  const last = work.at(-1);
  const offers = clientFieldworkOffers(state);
  const offer = offers.find((o) => o.id === offerId) ?? offers[0];
  if (!job && !offer && !last) return null;
  const options = offer && fieldworkProspects(state, offer);
  const targetId = options?.find((p) => p.id === playerId)?.id ?? options?.[0]?.id;
  const player = job && resolvePlayerEntity(state, job.playerId)?.player;
  const employees = isAgencyCareer(state.scout, finances)
    ? finances.employees.filter(
        (e) =>
          !e.onLeave &&
          (!e.currentAssignment || e.currentAssignment.type === "idle") &&
          (e.role === "scout" || e.role === "mentee") &&
          !finances.satelliteOffices.some((office) => office.employeeIds.includes(e.id)),
      )
    : [];
  const label = (kind: "brief" | "repeat" | "grassroots") =>
    kind === "grassroots"
      ? "Grassroots recovery visit"
      : kind === "repeat"
        ? "Repeat commission"
        : "Recruitment brief";
  const date = { season: state.currentSeason, week: state.currentWeek };
  const available = job ? fieldworkReports(state, job) : [];
  const risk = job && getCommissionDisclosureRisk(state, job.playerId, job.clubId);
  return (
    <section aria-label="Client fieldwork" className="space-y-3 border-t border-white/15 py-4">
      <h2 className="font-editorial text-2xl">Client fieldwork</h2>
      {last?.closed && (
        <p role="status" className="text-sm">
          {state.clubs[last.clubId]?.name}: {last.clientResponse}
          {last.status === "delivered" && ` Fee received: £${last.fee}.`}
        </p>
      )}
      {job ? (
        <>
          <p>
            <strong>{state.clubs[job.clubId]?.name}</strong> · {label(job.kind)} · £{job.fee}
          </p>
          <p className="text-sm">
            File a supported assessment of{" "}
            {player ? `${player.firstName} ${player.lastName}` : "your assigned prospect"} by S
            {job.due.season} W{job.due.week}.
          </p>
          <Button
            variant="outline"
            onClick={() => {
              store.selectPlayer(job.playerId);
              store.setScreen("playerProfile");
            }}
          >
            Open prospect dossier
          </Button>
          {!job.employeeId &&
            gameDateOrdinal(date) < gameDateOrdinal(job.due) &&
            employees.map((e) => (
              <Button key={e.id} variant="outline" onClick={() => store.delegateClientFieldwork(e.id)}>
                Assign {e.name} a second watch
              </Button>
            ))}
          {job.employeeId && !job.staffNote && (
            <p className="text-sm">
              Second watch assigned to{" "}
              {finances.employees.find((e) => e.id === job.employeeId)?.name ?? "former employee"}.
            </p>
          )}
          {job.staffNote && (
            <div className="space-y-1">
              <p className="font-medium">
                {job.staffNote.employeeName} · S{job.staffNote.date.season} W{job.staffNote.date.week}
              </p>
              <p className="text-sm">{job.staffNote.readings.join(" · ")}</p>
              {!job.verifyingFrom && gameDateOrdinal(date) < gameDateOrdinal(job.due) && (
                <Button variant="outline" onClick={store.verifyClientFieldwork}>
                  Verify on another watch before delivery
                </Button>
              )}
            </div>
          )}
          {job.verifyingFrom && (
            <p className="text-sm">
              Watch the prospect in a later week and cite that observation in your filed report. The original
              deadline still applies.
            </p>
          )}
          <Button variant="outline" onClick={store.withdrawClientFieldwork}>
            Return commission unpaid
          </Button>
          {available.length > 0 && risk && (
            <p className="text-sm text-[var(--signal-warn)]">
              Sending this assessment to {state.clubs[job.clubId]?.name ?? "the client"} would break your
              confidentiality promise to {String(risk.metadata?.actorName ?? "the source")}.
            </p>
          )}
          {available.map((r) => (
            <Button key={r.id} onClick={() => store.deliverClientFieldwork(r.id)}>
              Send filed assessment · S{r.submittedSeason} W{r.submittedWeek}
            </Button>
          ))}
        </>
      ) : (
        offer && (
          <>
            <label className="block text-sm">
              Client brief{" "}
              <select
                className="bg-[var(--background)] p-2"
                value={offer.id}
                onChange={(e) => {
                  setOfferId(e.target.value);
                  setPlayerId("");
                }}
              >
                {offers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {state.clubs[o.clubId]?.name} · {label(o.kind)} ·{" "}
                    {o.positions.join("/") || "any position"}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-sm">
              {offer.reason && <span className="mb-1 block">{offer.reason}</span>}
              Age {offer.maxAge} or younger · Deadline S{offer.due.season} W{offer.due.week} · £{offer.fee} on
              delivery
              {offer.kind === "grassroots" && " · Local work, no entry or travel fee"}
            </p>
            {options?.length ? (
              <>
                <label className="block text-sm">
                  Observed prospect{" "}
                  <select
                    value={targetId}
                    className="bg-[var(--background)] p-2"
                    onChange={(e) => setPlayerId(e.target.value)}
                  >
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.position}
                      </option>
                    ))}
                  </select>
                </label>
                <Button onClick={() => targetId && store.acceptClientFieldwork(offer.id, targetId)}>
                  Take commission
                </Button>
              </>
            ) : (
              <p className="text-sm">Watch an eligible prospect to take this commission.</p>
            )}
            <Button variant="outline" onClick={() => store.declineClientOffer(offer.id)}>
              Decline this brief
            </Button>
          </>
        )
      )}
    </section>
  );
}
