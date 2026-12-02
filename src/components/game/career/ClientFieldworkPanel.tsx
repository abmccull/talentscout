"use client";

import { useMemo, useState } from "react";
import type { GameState } from "@/engine/core/types";
import { ClientAdviceHistory } from "./ClientAdviceHistory";
import { ClientAdviceForm } from "./ClientAdviceForm";
import { CommissionCoverage, OfferVisitTerms } from "./CommissionCoverage";
import { offerVisitRestriction } from "@/engine/finance/clientCoverage";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/stores/gameStore";
import {
  clientFieldworkOffers,
  fieldworkProspects,
  fieldworkReports,
  findAvailableFieldwork,
} from "@/engine/finance/clientFieldwork";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { isAgencyCareer } from "@/engine/finance/agency";
import { getCommissionDisclosureRisk } from "@/engine/youth/caseWork";

export function ClientFieldworkPanel({ state }: { state: GameState }) {
  const requested = useGameStore(s => s.requestedClientWork);
  const [offerId, setOfferId] = useState(requested?.offerId ?? "");
  const [playerId, setPlayerId] = useState(requested?.playerId ?? "");
  const [comparisonId, setComparisonId] = useState("");
  const [acceptError, setAcceptError] = useState("");
  const suggested = useMemo(() => findAvailableFieldwork(state), [state]);
  const store = useGameStore.getState();
  const finances = state.finances;
  if (!finances || state.scout.careerPath === "club") return null;
  const work = finances.clientFieldwork ?? [];
  const job = work.find((j) => j.status === "active");
  const last = work.findLast(item => item.closed);
  const offers = clientFieldworkOffers(state);
  const offer = offers.find((o) => o.id === offerId) ?? suggested?.offer ?? offers[0];
  if (!job && !offer && !last) return null;
  const options = offer && fieldworkProspects(state, offer);
  const targetId = options?.find((p) => p.id === playerId)?.id ?? (suggested?.offer.id === offer?.id ? suggested?.playerId : undefined) ?? options?.[0]?.id;
  const visitRestriction = offer && targetId ? offerVisitRestriction(state, offer, targetId) : undefined;
  const compareOptions = options?.filter(candidate => candidate.id !== targetId) ?? [];
  const compare = compareOptions.find(candidate => candidate.id === comparisonId)?.id;
  const isComparison = offer?.question?.scope === "comparison";
  const player = job && resolvePlayerEntity(state, job.playerId)?.player;
  const comparisonPlayer = job?.comparisonPlayerId ? resolvePlayerEntity(state, job.comparisonPlayerId)?.player : undefined;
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
        : "Open recruitment brief";
  const date = { season: state.currentSeason, week: state.currentWeek };
  const available = job ? fieldworkReports(state, job) : [];
  const risk = job && getCommissionDisclosureRisk(state, job.playerId, job.clubId);
  return (
    <section aria-label="Client fieldwork" className="space-y-3 border-t border-white/15 py-4">
      <h2 className="font-editorial text-2xl">Client fieldwork</h2>
      {last?.closed && (
        <p role="status" className="text-sm">
          <strong>{state.clubs[last.clubId]?.name}</strong> · {last.clientResponse}
          {last.status === "delivered" && ` Received £${(last.advice?.feePaid ?? last.fee).toLocaleString("en-GB")}.`}
        </p>
      )}
      {job ? (
        <>
          <p>
            <strong>{state.clubs[job.clubId]?.name}</strong> · {label(job.kind)} · £{job.fee}
          </p>
          {job.question && <div className="space-y-1">
            <h3 className="font-editorial text-xl">{job.question.prompt}</h3>
            <p className="text-sm">{job.question.decisionContext}</p>
          </div>}
          <p className="text-sm">
            {job.question ? "Advice due for " : "File a supported assessment of "}
            {player ? `${player.firstName} ${player.lastName}` : "your assigned prospect"}{comparisonPlayer && ` and ${comparisonPlayer.firstName} ${comparisonPlayer.lastName}`} by S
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
          {job.question && job.question.evidenceRule !== "commissionVisit" && <ClientAdviceForm key={job.id} state={state} job={job} />}
          {job.visit && <CommissionCoverage state={state} job={job} />}
          {!job.visit && !job.employeeId &&
            gameDateOrdinal(date) < gameDateOrdinal(job.due) &&
            employees.map((e) => (
              <Button key={e.id} variant="outline" onClick={() => store.delegateClientFieldwork(e.id)}>
                Assign {e.name} a second watch
              </Button>
            ))}
          {!job.visit && job.employeeId && !job.staffNote && (
            <p className="text-sm">
              Second watch assigned to{" "}
              {finances.employees.find((e) => e.id === job.employeeId)?.name ?? "former employee"}.
            </p>
          )}
          {!job.visit && job.staffNote && (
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
          {job.question?.evidenceRule === "commissionVisit" && <ClientAdviceForm key={job.id} state={state} job={job} />}
          <Button variant="outline" onClick={store.withdrawClientFieldwork}>
            Return commission unpaid
          </Button>
          {!job.question && available.length > 0 && risk && (
            <p className="text-sm text-[var(--signal-warn)]">
              Sending this assessment to {state.clubs[job.clubId]?.name ?? "the client"} would break your
              confidentiality promise to {String(risk.metadata?.actorName ?? "the source")}.
            </p>
          )}
          {!job.question && available.map((r) => (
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
                className="min-h-11 max-w-full rounded border border-[var(--border)] bg-[var(--background)] p-2"
                value={offer.id}
                onChange={(e) => {
                  setOfferId(e.target.value);
                  setPlayerId("");
                  setComparisonId("");
                  setAcceptError("");
                }}
              >
                {offers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {state.clubs[o.clubId]?.name} · {label(o.kind)} ·{" "}
                    {o.positions.join("/") || "any position"}{o.question?.scope === "comparison" ? " · compare two prospects" : ""}
                  </option>
                ))}
              </select>
            </label>
            {offer.question && <div className="space-y-1">
              <h3 className="font-editorial text-xl">{offer.question.prompt}</h3>
              <p className="text-sm">{offer.question.decisionContext}</p>
            </div>}
            <p className="text-sm">
              {offer.reason && <span className="mb-1 block">{offer.reason}</span>}
              Age {offer.maxAge} or younger · Deadline S{offer.due.season} W{offer.due.week} · £{offer.fee} on
              delivery
              {offer.kind === "grassroots" && " · Local work, no entry or travel fee"}
            </p>
            {options?.length ? (
              <>
                <label className="block text-sm">
                  Prospect from your book{" "}
                  <select
                    value={targetId}
                    className="min-h-11 max-w-full rounded border border-[var(--border)] bg-[var(--background)] p-2"
                    onChange={event => { setPlayerId(event.target.value); setAcceptError(""); }}
                  >
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.position}
                      </option>
                    ))}
                  </select>
                </label>
                {isComparison && <label className="grid gap-1 text-sm">Prospect to compare
                  <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2" value={compare ?? ""}
                    onChange={event => { setComparisonId(event.target.value); setAcceptError(""); }}>
                    <option value="">Choose a second prospect</option>
                    {compareOptions.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.position}</option>)}
                  </select>
                </label>}
                {targetId && <OfferVisitTerms state={state} offer={offer} playerId={targetId} />}
                <Button disabled={!targetId || Boolean(visitRestriction) || (isComparison && !compare)} onClick={() => {
                  if (!targetId) return;
                  store.acceptClientFieldwork(offer.id, targetId, isComparison ? compare : undefined);
                  const accepted = useGameStore.getState().gameState?.finances?.clientFieldwork?.some(item => item.id === offer.id && item.status === "active");
                  setAcceptError(accepted ? "" : "These terms are unavailable for the selected prospect. Check who can cover the visit or choose another brief.");
                }}>
                  Take commission
                </Button>
                {acceptError && <p role="status" className="text-sm">{acceptError}</p>}
              </>
            ) : (
              <p className="text-sm">Find a prospect who meets this brief to take the commission.</p>
            )}
            <Button variant="outline" onClick={() => store.declineClientOffer(offer.id)}>
              Decline this brief
            </Button>
          </>
        )
      )}
      <ClientAdviceHistory state={state} />
    </section>
  );
}
