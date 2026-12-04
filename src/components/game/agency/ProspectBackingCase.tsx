"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { addGameWeeks, gameDateOrdinal } from "@/engine/core/gameDate";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import type { GameDate, GameState } from "@/engine/core/types";
import type { BackingOption, BackingStatus, ProspectBackingCase as Case, ProspectBackingDecision } from "@/engine/core/types/prospectBacking";
import { backingWatchEvidence } from "@/engine/finance/backingWatch";
import { backingOpenApproaches, prospectBackingOptions } from "@/engine/reports/prospectBacking";
import { currentBackingCase, prospectBackingCases } from "@/engine/reports/prospectBackingRecords";
import { canWorkBackingCase, hasBackingApproach } from "@/engine/reports/prospectBackingAccess";
import { backingRegistrationTiming } from "@/engine/reports/backingRegistrationTiming";
import { backingOfficeReply } from "@/engine/reports/prospectBackingMarket";
import { backingCircularPayroll, type CircularPayroll } from "@/engine/reports/backingCircularPayroll";
import { prospectBackingSummary } from "@/engine/reports/prospectBackingSummary";
import { useGameStore } from "@/stores/gameStore";
import { BackingWatch } from "../calendar/BackingWatch";
import { OtherPlayerApproaches, ReserveDeadlines } from "./OtherPlayerApproaches";
import { PlacementAgreementChoices } from "./PlacementAgreementChoices";

const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
const when = (d: GameDate) => `S${d.season} W${d.week}`;
const muted = "text-[var(--muted-foreground)]";
const control = "min-h-11 w-full max-w-lg rounded border border-[var(--border)] bg-[var(--background)] px-2 text-sm";
const statusLabel: Record<BackingStatus,string> = { open: "Decision open", investigating: "Investigating", revisit: "Reminder booked",
  referred: "Recommendation sent", registered: "Player registered", closed: "Case closed", expired: "Opportunity ended" };
const active = (item: Case) => item.status === "open" || item.status === "investigating" || item.status === "revisit";
function currentStatus(state: GameState, item: Case) {
  if (active(item) && !canWorkBackingCase(state,item)) {
    return gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }) > gameDateOrdinal(item.expires)
      ? "Decision window ended" : "Archived";
  }
  return statusLabel[item.status];
}
type Decide = (input: ProspectBackingDecision) => Promise<void>;

const feeSignal = { withinRange: "Within fee range", aboveRange: "Above fee range", unknown: "Fee range unknown" };
const signalOrder = { withinRange: 0, unknown: 1, aboveRange: 2 };

function PayrollIndication({ entry }: { entry: CircularPayroll }) {
  let room = "Our weekly wage budget is fully committed.";
  if (entry.lower > 0) {
    const lower = money.format(entry.lower);
    const range = entry.upperExclusive === undefined ? lower + " or more"
      : entry.lower === 1 ? "under " + money.format(entry.upperExclusive)
      : lower + " to under " + money.format(entry.upperExclusive);
    room = "We have " + range + " per week available for wages.";
  }
  const comparisons = { noRoom: "The club has no room for this estimate.", covered: "That fits the published allowance.",
    above: "That exceeds the published allowance.", uncertain: "The circular is too broad to confirm a fit.", unknown: "" };
  return <div className="border-l-2 border-[var(--border)] pl-3">
    <p><strong>Club payroll circular · {when(entry.date)}</strong></p>
    <p>{room}</p>
    <p className={muted}>{entry.estimate === undefined ? "Your agency has no filed weekly wage estimate for this player."
      : "Your filed estimate is " + money.format(entry.estimate) + " per week. " + comparisons[entry.comparison]}</p>
  </div>;
}

function ReceiverReply({ reply }: { reply: NonNullable<BackingOption["market"]["reply"]> }) {
  return <div role="status" className="border-l-2 border-[var(--border)] pl-3">
    <p className="font-semibold">Recruitment office · {when(reply.date)}</p>
    <p>{reply.detail}</p>
  </div>;
}

function RegistrationWindow({ timing, sent = false }: { timing: NonNullable<ReturnType<typeof backingRegistrationTiming>>; sent?: boolean }) {
  return <p className="text-sm leading-6">{timing.status === "outOfTime"
    ? `The referral deadline is ${when(timing.deadline)}. The earliest the club can register this player is ${when(timing.firstPossible)}, after this report expires.`
    : `Registration ${timing.status === "waiting" ? "opens" : "is open from"} ${when(timing.opens)} through ${when(timing.closes)}. ${sent ? "The club can act on the referral" : "If you send the report this week, the club can act on it"} through ${when(timing.deadline)}. The agency earns its registration fee when the player signs.`}</p>;
}

function OtherClientWork({ state, playerId }: { state: GameState; playerId: string }) {
  const currentScreen = useGameStore(s => s.currentScreen);
  const call = state.finances?.seniorScoutingCall;
  if (!call || call.closed || call.nominationId || state.scout.primarySpecialization === "youth" ||
    gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }) > gameDateOrdinal(call.expires)) return null;
  const club = state.clubs[call.clubId];
  const subject = state.players[call.playerId];
  if (!club || !subject || subject.id === playerId) return null;
  const name = subject.firstName + " " + subject.lastName;
  return <aside aria-label="Other client work" className="border-l-2 border-[var(--border)] pl-3">
    <p><strong>{club.name}</strong> {call.kind === "openVacancy"
      ? `has a ${call.position} trial place. The director mentioned ${name}.`
      : `is waiting for your opinion on ${name}.`} Reply by {when(call.expires)}.</p>
    {currentScreen !== "calendar" && <Button size="sm" variant="link" className="min-h-11 px-0" onClick={() => useGameStore.getState().setScreen("calendar")}>Open scouting calendar</Button>}
  </aside>;
}

function ClubChoice({ state, item, options, disabled, decide }: {
  state: GameState; item: Case; options: BackingOption[]; disabled: boolean; decide: Decide;
}) {
  const [selectedId, select] = useState("");
  const [open, setOpen] = useState(false);
  const payroll = useMemo(() => open ? backingCircularPayroll(state, options) : {}, [state, options, open]);
  const available = options.filter(option => item.status !== "investigating" || option.clubId !== item.destination?.clubId)
    .sort((a,b) => {
      const aClosed = a.restriction || a.market.reply?.status === "decline";
      const bClosed = b.restriction || b.market.reply?.status === "decline";
      return Number(Boolean(aClosed)) - Number(Boolean(bClosed)) || signalOrder[a.market.signal] - signalOrder[b.market.signal];
    });
  const selected = available.find(option => option.clubId === (selectedId || item.destination?.clubId)) ?? available[0];
  const resuming = selected && hasBackingApproach(state, item, selected.clubId);
  const canPay = !selected?.fee || (state.finances?.balance ?? 0) >= selected.fee;
  const timing = selected?.reportId && selected.market.reply?.status !== "decline"
    ? backingRegistrationTiming(state,item,selected.reportId,selected.clubId) : undefined;
  return <details className="mt-2" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="min-h-11 w-fit cursor-pointer py-3 font-medium">{item.destination ? item.status === "investigating" ? "Consider another club" : "Reopen a club enquiry" : "Find another club"}</summary>
    {!selected ? <p className={muted}>Your agency has no other club with a known opening or relevant contact for this player. You can revisit the case before it expires.</p> : <div className="space-y-2 pb-3">
      <label className="grid gap-1">Known destination
        <select className={control} value={selected.clubId} onChange={e => select(e.target.value)}>
          {available.map(option => <option key={option.clubId} value={option.clubId}>{option.clubName} · {option.position} · {option.market.reply?.status === "decline" ? "Enquiry declined" : feeSignal[option.market.signal]}
            {payroll[option.clubId]?.comparison === "noRoom" ? " · Payroll full" : payroll[option.clubId]?.comparison === "above" ? " · Wage estimate too high" : ""}</option>)}
        </select>
      </label>
      <p>{selected.need}</p>
      <p>{selected.market.detail}</p>
      {payroll[selected.clubId] && <PayrollIndication entry={payroll[selected.clubId]} />}
      {!selected.advertisedPosition && !selected.market.reply && <p className={muted}>This office has not published its weekly wage allowance.</p>}
      <p className={muted}>{selected.contact} · {selected.context}</p>
      {timing && <RegistrationWindow timing={timing} />}
      {selected.market.reply && <ReceiverReply reply={selected.market.reply} />}
      {selected.market.reply?.status !== "decline" && <>
        <p className="font-medium">{selected.label}</p>
        {selected.evidenceRequest && <p>{selected.evidenceRequest}</p>}
      </>}
      {!selected.restriction && selected.market.reply?.status !== "decline" && <p>{resuming
        ? "You can resume this enquiry without using another call."
        : `This uses your one outgoing trial call this week. ${selected.fee ? money.format(selected.fee) + " leaves the agency account when you call." : "There is no introduction fee."}`}</p>}
      {selected.market.reply?.status !== "decline" && <Button size="sm" variant="outline" disabled={disabled || !canPay || !!selected.restriction} onClick={() => decide({ kind: "chooseClub", clubId: selected.clubId, reportId: selected.reportId })}>
        {resuming ? "Resume with" : "Approach"} {selected.clubName} · {money.format(selected.fee)}
      </Button>}
      {selected.restriction && selected.market.reply?.status !== "decline" && <p className={muted}>{selected.restriction}</p>}
      {!selected.restriction && !canPay && <p className={muted}>Available agency cash is {money.format(state.finances?.balance ?? 0)}.</p>}
    </div>}
  </details>;
}

type Approaches = ReturnType<typeof backingOpenApproaches>;
type InvestigationProps = {
  state: GameState; item: Case; option: BackingOption; disabled: boolean; decide: Decide; approaches: Approaches;
};

function offerDeadlines(state: GameState, item: Case, reportId?: string) {
  const report = reportId ? state.reports[reportId] : undefined;
  const call = state.finances?.seniorScoutingCall;
  return {
    caseEnds: item.expires,
    reportEnds: report?.decisionDeadlineSeason && report.decisionDeadlineWeek
      ? { season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek } : undefined,
    sourceEnds: call && call.id === report?.staffVacancySource?.callId ? call.expires : undefined,
  };
}

function Refer({ state, item, option, disabled, decide, approaches }: InvestigationProps) {
  const [terms, choose] = useState<"guaranteed" | "upside">(item.reserve?.choice ?? "guaranteed");
  const [acceptedReport, accept] = useState("");
  const [primaryId, selectPrimary] = useState("");
  const primaries = option.market.reply?.status === "invite" && !option.restriction ? approaches.filter(row => row.quoted) : [];
  const club = item.destination!;
  const evidence = backingWatchEvidence(state,item.playerId,club.clubId,club.question,item.opened);
  const quote = option.quotes.find(row => row.choice === terms);
  const risk = !!option.reportId && acceptedReport === option.reportId;
  const canSend = !disabled && (Boolean(evidence) || (!option.requiresRoleEvidence && risk));
  const primary = primaries.find(p => p.id === primaryId) ?? primaries[0];
  const offer = quote && option.reportId ? { clubId: club.clubId, reportId: option.reportId, quoteId: quote.id,
    choice: terms, ...(!evidence && { acceptUncertainty: true }) } : undefined;
  return <details className="mt-2" open={approaches.length > 0 || Boolean(item.reserve?.ready) || undefined}>
    <summary className="min-h-11 w-fit cursor-pointer py-3 font-medium">Recommend to {club.clubName}</summary>
    <OtherPlayerApproaches playerId={item.playerId} playerName={item.playerName} approaches={approaches} />
    {!option.reportId ? <div className="space-y-2 pb-2">
      <p>The receiving club needs a report your agency can share with them.</p>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => useGameStore.getState().startReport(item.playerId)}>Prepare a report</Button>
    </div> : !quote || !offer ? <p className={muted}>This club has no funded registration terms available.</p> : <div className="space-y-2 pb-3">
      <PlacementAgreementChoices state={state} sourceId={quote.sourceId} clubName={club.clubName} quotes={option.quotes} selected={terms} onChoose={choose} />
      {!evidence && !option.requiresRoleEvidence && <label className="flex min-h-11 items-start gap-2 py-2">
        <input type="checkbox" className="mt-1" checked={risk} disabled={disabled} onChange={e => accept(e.target.checked ? option.reportId! : "")} />
        <span>Send with the role question still open. I’ll tell the director what my evidence leaves uncertain.</span>
      </label>}
      {primary && !item.reserve && <>
        {primaries.length > 1 && <label className="grid gap-1">Wait for a reply from
          <select className={control} value={primary.id} disabled={disabled} onChange={event => selectPrimary(event.target.value)}>
            {primaries.map(row => <option key={row.id} value={row.id}>{row.clubName} · sent {when(row.sent)}</option>)}
          </select>
        </label>}
        <ReserveDeadlines primary={primary} secondClub={club.clubName} {...offerDeadlines(state, item, option.reportId)} />
        <p className={muted}>Keeping {club.clubName} in reserve sets a reminder. You decide whether to send if the opportunity is still open.</p>
      </>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!canSend} onClick={() => decide({ kind: "refer", ...offer })}>Send recommendation</Button>
        {primary && !item.reserve && <Button size="sm" variant="outline" className="max-w-full whitespace-normal text-start"
          disabled={!canSend} onClick={() => decide({ kind: "reserve", primaryReferralId: primary.id, ...offer })}>
          Keep {club.clubName} in reserve
        </Button>}
      </div>
    </div>}
  </details>;
}

function Investigation(props: InvestigationProps) {
  const { state, item, option } = props;
  const [review, setReview] = useState(false);
  const visit = <BackingWatch state={state} caseId={item.id} playerId={item.playerId} clubId={option.clubId} question={option.question} opened={item.opened} />;
  return <>
    {option.evidenceRequest && <p>{option.evidenceRequest}</p>}
    <Refer {...props} />
    {option.requiresRoleEvidence || !option.reportId ? visit : <details onToggle={event => setReview(event.currentTarget.open)}>
      <summary className="min-h-11 w-fit cursor-pointer py-3 font-medium">Review the role evidence or book a return visit</summary>
      {review && visit}
    </details>}
  </>;
}

function Record({ state, item, showReport }: { state: GameState; item: Case; showReport: boolean }) {
  const [open, setOpen] = useState(false);
  const facts = useMemo(() => open ? prospectBackingSummary(state,item) : undefined, [open,state,item]);
  return <details className="mt-2" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="min-h-11 w-fit cursor-pointer py-3 font-medium">Judgment and outcomes</summary>
    {facts && <div className="space-y-2 pb-3">
      {facts.judgment ? <blockquote className="border-l-2 border-[var(--border)] pl-3"><strong>{when(facts.judgment.date)} · Your original judgment</strong><p>{facts.judgment.reason}</p></blockquote>
        : <p className={muted}>The original written judgment is unavailable in this save.</p>}
      {facts.witness && <p>{when(facts.witness.date)} · {facts.witness.name}{facts.witness.detail && " · " + facts.witness.detail}</p>}
      {facts.report && showReport && <Button size="sm" variant="ghost" onClick={() => useGameStore.getState().openFiledReport(item.reportId)}>Open original report</Button>}
      {!!item.history.length && <ol className="space-y-1">{item.history.map((event,i) => <li key={item.id + "/" + i}>
        <span className={muted}>{when(event.date)}</span> · {event.text}
      </li>)}</ol>}
      {facts.lastAppearance ? <p>{facts.minutes} verified minutes in {facts.appearances} {facts.appearances === 1 ? "match" : "matches"} after the original decision.
        {" "}Latest · {when(facts.lastAppearance)} · {facts.lastAppearance.club} · {facts.lastAppearance.minutes} min.</p>
        : <p className={muted}>No later minutes appear on the available match sheets.</p>}
      {facts.archived && <p>Season {facts.archived.season} archive · {facts.archived.stats!.minutesPlayed} minutes.</p>}
      <p>Recorded case expenses · {money.format(item.history.reduce((total,event) => total + (event.cost ?? 0),0))}</p>
      <p className="font-medium">Agency receipts from this referral · {money.format(facts.totalPaid)}</p>
      {facts.payment && <p className={muted}>Latest receipt · {when(facts.payment.date)} · {money.format(facts.payment.amount)}</p>}
    </div>}
  </details>;
}

function CaseBody({ state, item }: { state: GameState; item: Case }) {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [weeks, setWeeks] = useState<1 | 2 | 4>(1);
  const simulating = useGameStore(s => Boolean(s.weekSimulation));
  const disabled = saving || simulating || isWeekPlanningLocked(state);
  const today = { season: state.currentSeason, week: state.currentWeek };
  const canAct = state.finances?.agencySolvency?.status !== "bankrupt" && canWorkBackingCase(state,item);
  const options = useMemo(() => canAct ? prospectBackingOptions(state,item.id) : [],[state,item,canAct]);
  const dates = ([1,2,4] as const).map(w => ({ weeks: w, date: addGameWeeks(state.fixtures,today,w) })).filter(d => gameDateOrdinal(d.date) <= gameDateOrdinal(item.expires));
  const next = dates.find(d => d.weeks === weeks) ?? dates[0];
  const latest = item.history.at(-1);
  const destinationOption = options.find(option => option.clubId === item.destination?.clubId);
  const reply = item.destination && backingOfficeReply(item,item.destination.clubId);
  const timing = item.status === "referred" || (item.status === "investigating" && destinationOption?.reportId && reply?.status !== "decline")
    ? backingRegistrationTiming(state,item,destinationOption?.reportId) : undefined;
  const approaches = useMemo(() => canAct ? backingOpenApproaches(state, item) : [], [canAct, state, item]);
  const pendingReserve = item.reserve && !item.reserve.ready;
  const heldPrimary = item.reserve && approaches.find(row => row.id === item.reserve!.primaryReferralId);
  const showInvestigation = canAct && item.status === "investigating" && reply?.status !== "decline" && timing?.status !== "outOfTime" && !pendingReserve;
  async function decide(input: ProspectBackingDecision) {
    if (disabled || !canAct) return;
    setSaving(true);
    const before = useGameStore.getState().gameState;
    try {
      await useGameStore.getState().applyProspectBackingDecision(item.id,input);
      const after = useGameStore.getState().gameState;
      setFeedback(after?.prospectBacking?.[item.id] !== before?.prospectBacking?.[item.id] ? "" : "The decision could not be saved. Check the current club, report and available calendar time.");
    } catch { setFeedback("The decision could not be saved. Reopen the case to check its current status."); }
    finally { setSaving(false); }
  }
  return <section aria-label={"Backing " + item.playerName} className="min-w-0 space-y-1 border-y border-[var(--border)] py-3 text-sm">
    <h3 className="font-semibold">Backing {item.playerName}</h3>
    <p className={muted}>{item.position} · {item.clubName} · {when(item.opened)} · {currentStatus(state,item)}</p>
    <p className="leading-6">{item.originalReason}</p>
    {latest && !latest.reply && latest.text !== item.originalReason && <p role="status"><strong>{when(latest.date)}</strong> · {latest.text}</p>}
    {canAct && <p className={muted}>Decision window through {when(item.expires)}.</p>}
    {item.status === "revisit" && item.due && <p role="status">Revisit booked for {when(item.due)}.</p>}
    {item.destination && <p><strong>{item.destination.clubName}</strong> · {item.destination.need}</p>}
    {reply && <ReceiverReply reply={reply} />}
    {timing && <RegistrationWindow timing={timing} sent={Boolean(item.referralId)} />}
    {canAct && timing?.status === "outOfTime" && <Button size="sm" variant="outline" disabled={disabled}
      onClick={() => useGameStore.getState().startReport(item.playerId)}>Prepare a fresh report</Button>}
    {canAct && reply?.status === "decline" && <p>That enquiry is closed. You can try a different club or set the case aside.</p>}
    {canAct && <OtherClientWork state={state} playerId={item.playerId} />}
    {(!showInvestigation || !destinationOption) &&
      <OtherPlayerApproaches playerId={item.playerId} playerName={item.playerName} approaches={approaches} />}
    {canAct && item.reserve && item.destination && <div className="space-y-1 py-2">
      {latest?.sourceId !== item.reserve.primaryReferralId && <p role="status">{pendingReserve
        ? `${item.destination.clubName} has been in reserve since ${when(item.reserve.held)}. You’re waiting for ${item.reserve.primaryClubName}’s approach to end.`
        : `Review ${item.destination.clubName}’s current terms. The reminder opened ${when(item.reserve.ready!)} after ${item.reserve.primaryClubName}’s approach ended.`}</p>}
      {pendingReserve && heldPrimary && <ReserveDeadlines primary={heldPrimary} secondClub={item.destination.clubName}
        {...offerDeadlines(state, item, item.reserve.reportId)} />}
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => decide({ kind: "cancelReserve" })}>Cancel reserve</Button>
    </div>}
    {showInvestigation && (destinationOption ? <Investigation key={destinationOption.clubId} state={state} item={item} option={destinationOption}
      disabled={disabled} decide={decide} approaches={approaches} /> : <p className={muted}>The club no longer has an available route for this referral.</p>)}
    {canAct && <fieldset disabled={disabled} className="min-w-0">
      {!item.reserve && <ClubChoice state={state} item={item} options={options} disabled={disabled} decide={decide} />}
      <div className="flex flex-wrap items-center gap-x-4">{next && !item.reserve && <details>
        <summary className="min-h-11 cursor-pointer py-3">Revisit later</summary>
        <div className="flex flex-wrap items-end gap-2 pb-3"><label className="grid gap-1">Review date
          <select className={control} value={next.weeks} onChange={e => setWeeks(Number(e.target.value) as 1|2|4)}>
            {dates.map(d => <option key={d.weeks} value={d.weeks}>{when(d.date)} · in {d.weeks} {d.weeks === 1 ? "week" : "weeks"}</option>)}
          </select></label>
          <Button size="sm" variant="outline" onClick={() => decide({ kind: "revisit", weeks: next.weeks })}>Set reminder</Button>
        </div>
      </details>}
      <Button size="sm" variant="ghost" onClick={() => decide({ kind: "close" })}>Close this case</Button></div>
    </fieldset>}
    {feedback && <p role="status">{feedback}</p>}
    <Record state={state} item={item} showReport={!isWeekPlanningLocked(state)} />
  </section>;
}

export function ProspectBackingCase({ caseId }: { caseId: string }) {
  const state = useGameStore(s => s.gameState);
  const found = useMemo(() => state && currentBackingCase(state,caseId), [state,caseId]);
  return state && found ? <CaseBody key={caseId} state={state} item={found} /> : null;
}

export function ProspectBackingList({ state, playerId }: { state: GameState; playerId?: string }) {
  const cases = useMemo(() => prospectBackingCases(state,playerId).slice().sort((a,b) => Number(active(b)) - Number(active(a))
    || gameDateOrdinal(b.opened) - gameDateOrdinal(a.opened) || a.id.localeCompare(b.id)),[state,playerId]);
  const [expanded,expand] = useState("");
  const [limit,setLimit] = useState(6);
  if (!cases.length) return null;
  if (playerId && cases.length === 1) return <CaseBody state={state} item={cases[0]} />;
  return <section aria-label="Player backing cases" className="my-3 min-w-0 space-y-2">
    <h2 className="font-editorial text-xl">Players you considered backing</h2>
    <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
      {cases.slice(0,limit).map(c => <li key={c.id}><button type="button" aria-expanded={expanded === c.id}
        onClick={() => expand(expanded === c.id ? "" : c.id)} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 py-2 text-left text-sm">
        <strong>{c.playerName} · {c.clubName}</strong><span className={muted}>{when(c.opened)} · {currentStatus(state,c)}</span>
      </button>{expanded === c.id && <CaseBody key={c.id} state={state} item={c} />}</li>)}
    </ul>
    {cases.length > limit && <Button size="sm" variant="outline" onClick={() => setLimit(limit+10)}>Show more cases</Button>}
  </section>;
}
