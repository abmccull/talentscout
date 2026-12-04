"use client";

import { useMemo, useState } from "react";
import { RoleRecommendationCondition } from "../calendar/RoleRecommendationCondition";
import { roleReplyText } from "@/engine/finance/vacancyRoleCondition";
import { Button } from "@/components/ui/button";
import { seniorIntroductionQuotes, seniorIntroductionRecipients } from "@/engine/reports/seniorIntroductions";
import { useGameStore } from "@/stores/gameStore";
import { PlacementAgreementChoices } from "./PlacementAgreementChoices";
import { ProspectBackingReceipt } from "./ProspectBackingEntry";

const summaries = {
  open: "Introduction sent", registered: "Registration confirmed", declined: "Club declined the introduction",
  expired: "Introduction expired", closed: "Introduction closed",
};

export function SeniorIntroductionPanel({ playerId, reportId, preferredClubId, onlyPreferred }: { playerId: string; reportId?: string; preferredClubId?: string; onlyPreferred?: boolean }) {
  const state = useGameStore(store => store.gameState);
  const busy = useGameStore(store => Boolean(store.weekSimulation));
  const send = useGameStore(store => store.sendSeniorIntroduction);
  const [condition, setCondition] = useState("");
  const [clubId, selectClub] = useState("");
  const [choice, choose] = useState<"guaranteed" | "upside">("guaranteed");
  const recipients = useMemo(() => state ? seniorIntroductionRecipients(state, playerId, reportId)
    .filter(r => !onlyPreferred || r.club.id === preferredClubId) : [], [state, playerId, reportId, onlyPreferred, preferredClubId]);
  const selected = recipients.find(row => row.club.id === (clubId || preferredClubId)) ?? recipients[0];
  const quotes = useMemo(() => selected && state ? seniorIntroductionQuotes(state, selected) : [], [state, selected]);
  if (!state || state.scout.careerPath !== "independent" || !state.players[playerId] || state.players[playerId].age < 18) return null;
  const previous = Object.values(state.seniorIntroductions ?? {}).filter(item => item.playerId === playerId
    && (!onlyPreferred || item.clubId === preferredClubId)
    && (!reportId || item.source.kind === "report" && item.source.id === reportId));
  const backing = Object.values(state.prospectBacking ?? {}).filter(c => c.playerId === playerId && c.destination
    && ["investigating","revisit","open"].includes(c.status) && (!onlyPreferred || preferredClubId === c.destination.clubId));
  if (!recipients.length && !previous.length && !backing.length) return onlyPreferred
    ? <p className="my-2 text-sm">The club cannot take this introduction on the current report and terms.</p> : null;
  const quote = quotes.find(item => item.choice === choice);
  const call = state.finances?.seniorScoutingCall;
  const roleReplies = call?.roleReplies?.filter(r => r.playerId === playerId && (!onlyPreferred || r.demand.clubId === preferredClubId)) ?? [];
  return <section aria-label="First-team introduction" className="my-4 border-y border-[var(--border)] py-3 text-sm">
    <h3 className="font-semibold">First-team introduction</h3>
    <div role="status">{roleReplies.map(r=><p key={r.evidenceId}>{roleReplyText(r)}</p>)}{previous.map(item => <p key={item.id} className="mt-1">
      {summaries[item.status]} · {state.clubs[item.clubId]?.name ?? "Unidentified club"} · S{item.sent.season} W{item.sent.week}
      {item.status === "open" && ` · Open through S${item.expires.season} W${item.expires.week}`}
      {item.vacancyTrial && <span className="block">{state.players[playerId].firstName} {state.players[playerId].lastName} · {item.vacancyTrial.status === "booked" && item.status === "open"
        ? `Trial booked for S${item.vacancyTrial.date.season} W${item.vacancyTrial.date.week}.` : item.vacancyTrial.reason}</span>}
    </p>)}</div>
    {(onlyPreferred || reportId) ? [...new Set([...previous.filter(item => item.status === "declined" && item.vacancyTrial).map(item => item.id),
      ...backing.map(item => item.id)])].map(id => <ProspectBackingReceipt key={id} id={id} />)
      : backing.length > 0 && <a className="inline-block py-2 underline" href="#player-backing-case">
        Continue your enquiry with {backing.map(c => c.destination!.clubName).join(", ")}
      </a>}
    {selected && <details className="mt-2">
      <summary className="cursor-pointer py-2 font-medium">Introduce to a club</summary>
      <label className="mt-2 grid max-w-md gap-1">Receiving club
        <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
          value={selected.club.id} onChange={event => { selectClub(event.target.value); choose("guaranteed"); setCondition(""); }}>
          {recipients.map(row => <option key={row.club.id} value={row.club.id}>{row.club.name}</option>)}
        </select>
      </label>
      <p className="mt-2 text-[var(--muted-foreground)]">{selected.reason}. The club decides whether to sign the player.
        {" "}The agreement starts on a completed registration.</p>
      {selected.introduction.vacancyTrial && reportId && <RoleRecommendationCondition state={state} demand={call?.roleDemand} playerId={playerId} report={state.reports[reportId]} value={condition} onChange={setCondition} />}
      {quotes.length > 0 && <PlacementAgreementChoices state={state} sourceId={selected.introduction.id} clubName={selected.club.name}
        quotes={quotes} selected={choice} onChoose={choose} />}
      {quote ? <Button disabled={busy} onClick={() => send(playerId, selected.club.id, choice, quote.id, reportId, selected.introduction.vacancyTrial ? condition || undefined : undefined)}>
        {selected.introduction.vacancyTrial ? "Send to the reserved trial" : "Send introduction"}
      </Button> : <p>No funded terms are currently available.</p>}
    </details>}
  </section>;
}
