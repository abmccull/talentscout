"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { GameState } from "@/engine/core/types";
import type { GoalkeeperMandate, GoalkeeperMandateChoice, MandateVisit } from "@/engine/core/types/goalkeeperMandate";
import { getGoalkeeperMandate, getMandateChoiceRestriction, mandateCoverageOptions } from "@/engine/finance/goalkeeperMandate";
import { mandateRoleName, mandateVisitSubject } from "@/engine/finance/mandateTerms";
import { academyTrialAlternatives } from "@/engine/finance/academyTrialNominations";
import { TrialReturnReceiptNote } from "./TrialReturnReceipt";
import { RoleDemandLine, RoleRecommendationCondition } from "./RoleRecommendationCondition";
import { roleReplyText } from "@/engine/finance/vacancyRoleCondition";
import { TrialRoleCase } from "./TrialRoleCase";
import { vacancyBrief } from "@/engine/observation/trialRoleQuestions";
import { MANDATE_TRAVEL } from "@/engine/finance/goalkeeperMandateCash";
import { getCountryDisplayName } from "@/lib/country";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import { useGameStore } from "@/stores/gameStore";
import { PayrollDecisionPreview } from "../agency/AgencyCashCalendar";
import { RecordedTrialPreference, TrialComparison } from "./TrialComparison";
import { TrialEnquiries } from "./TrialEnquiries";
const SeniorScoutingCallPanel = dynamic(() => import("./SeniorScoutingCall").then(module => module.SeniorScoutingCallPanel));

const pounds = new Intl.NumberFormat("en-GB", { currency: "GBP", style: "currency", maximumFractionDigits: 0 });
const secondary = "min-h-11 rounded border border-[var(--border)] px-3 py-2 text-sm font-semibold text-zinc-200 hover:border-zinc-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 disabled:opacity-50";
const primary = secondary + " bg-[var(--primary)] !text-[var(--primary-foreground)]";
const detail = "text-sm leading-6 text-zinc-300";
const date = (visit: MandateVisit) => "Saturday · Week " + visit.week;
const fixtureLabel = (visit: MandateVisit, mandate: GoalkeeperMandate) => visit.purpose === "trial" ? "Reserved trial"
  : visit.purpose === "callback" ? "Director’s invitation" : visit.role === "keeper" ? mandateRoleName(mandate).replace(/^./, c => c.toUpperCase()) + " fixture" : "Independent " + mandateRoleName(mandate, "winger") + " fixture";
let requestedMandateId: string | undefined;

export function MandateDeskNotice({ state, open }: { state: GameState; open: () => void }) {
  const mandate = useMemo(() => getGoalkeeperMandate(state), [state]);
  const firstTeam = state.finances?.seniorScoutingCall;
  if (firstTeam && !firstTeam.closed && !firstTeam.nominationId && state.scout.careerPath === "independent" && state.scout.primarySpecialization !== "youth" &&
    gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek }) <= gameDateOrdinal(firstTeam.expires) &&
    (state.scout.primarySpecialization === "firstTeam" || !mandate || mandate.season !== state.currentSeason || state.currentWeek > mandate.deadlineWeek)) {
    const player = state.players[firstTeam.playerId];
    return (
      <section aria-label="First-team scouting decision" className="mt-4">
        <button
          type="button"
          onClick={() => { requestedMandateId = firstTeam.id; open(); }}
          className="atelier-card flex w-full items-center justify-between gap-3 p-4 text-left transition hover:border-[var(--accent)]/60"
        >
          <div className="min-w-0">
            <p className="dossier-eyebrow">Urgent Lead</p>
            <h2 className="mt-1 flex items-center gap-2 text-sm font-bold text-white sm:text-base">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)] shadow-[0_0_8px_rgba(224,190,124,0.85)]" aria-hidden="true" />
              <span className="truncate">{state.clubs[firstTeam.clubId]?.name} {firstTeam.kind === "openVacancy" ? "· First-Team Trial" : "· First-Team Report"}</span>
            </h2>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {firstTeam.kind === "openVacancy" ? "Your recommendation" : [player?.firstName, player?.lastName].join(" ")} · {firstTeam.position} · Due S{firstTeam.expires.season} W{firstTeam.expires.week}
            </p>
          </div>
          <span className="shrink-0 text-sm font-bold text-[var(--accent)]" aria-hidden="true">&rsaquo;</span>
        </button>
      </section>
    );
  }
  if (!mandate || mandate.season !== state.currentSeason || state.currentWeek > mandate.closingWeek || state.scout.careerPath !== "independent") return null;
  const due = mandate.visits.find(v => v.week >= state.currentWeek && v.week <= state.currentWeek + 1 && v.status === "open");
  if (mandate.status !== "offered" && !due && !(mandate.status === "accepted" && state.currentWeek === mandate.deadlineWeek)) return null;
  const club = state.clubs[mandate.clubId]?.name ?? "The club";
  return (
    <section aria-label="Scouting calendar decision" className="mt-4">
      <button
        type="button"
        onClick={() => { requestedMandateId = mandate.id; open(); }}
        className="atelier-card flex w-full items-center justify-between gap-3 p-4 text-left transition hover:border-[var(--accent)]/60"
      >
        <div className="min-w-0">
          <p className="dossier-eyebrow">Urgent Lead</p>
          <h2 className="mt-1 flex items-center gap-2 text-sm font-bold text-white sm:text-base">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)] shadow-[0_0_8px_rgba(224,190,124,0.85)]" aria-hidden="true" />
            <span className="truncate">
              {mandate.status === "offered"
                ? `${club} · ${mandateRoleName(mandate).replace(/^./, c => c.toUpperCase())} Needed`
                : "This Week’s Scouting Decision"}
            </span>
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {mandate.status === "offered"
              ? `${mandate.keeper.name} & ${mandate.winger.name} play the same Saturday.`
              : due
                ? `${date(due)} · ${mandate[due.role].name} at ${due.ground.groundName}`
                : `Your recommendation to ${club} is due.`}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-[var(--accent)]/35 bg-[var(--accent)]/12 px-2.5 py-1 text-xs font-bold text-[#f0d39a]">
          Open &rsaquo;
        </span>
      </button>
    </section>
  );
}

type Decide = (choice: GoalkeeperMandateChoice) => void;

function FixtureEntry({ state, mandate, visit, decide }: { state: GameState; mandate: GoalkeeperMandate; visit: MandateVisit; decide: Decide }) {
  const [selection, select] = useState("owner");
  const options = visit.status === "open" ? mandateCoverageOptions(state, visit) : [];
  const selected = options.find(option => option.id === selection);
  const associate = options.find(option => option.kind === "associate");
  const cover = selected?.id ?? "owner";
  const person = mandateVisitSubject(mandate, visit);
  const booking: GoalkeeperMandateChoice = { kind: "book", visitId: visit.id, cover };
  const restriction = visit.status === "open" ? getMandateChoiceRestriction(state, booking) : undefined;
  const cancellation: GoalkeeperMandateChoice = { kind: "cancel", visitId: visit.id };
  const canCancel = visit.status === "booked" && !getMandateChoiceRestriction(state, cancellation);
  const paid = (visit.travelPaid ?? 0) + (visit.coverFee ?? 0);
  return <article aria-label={person.name + " " + fixtureLabel(visit, mandate)} className="min-w-0 py-4">
    <p className="text-xs font-semibold text-zinc-400">{fixtureLabel(visit, mandate)} · {date(visit)}</p>
    <h3 className="mt-1 text-lg font-semibold text-white">{person.name}</h3>
    <p className={detail}>{visit.ground.groundName} · {visit.ground.pitchName}</p>
    {visit.status === "open" ? <>
      <label className="mt-3 block text-xs font-semibold text-zinc-300">Who covers {person.name}?
        <select value={cover} onChange={event => select(event.target.value)} className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-white">
          <option value="owner">Attend personally</option>
          {options.filter(option => option.id !== "owner").map(option => <option key={option.id} value={option.id}>
            {option.name} · {option.kind === "employee" ? "on payroll" : pounds.format(option.fee) + " fee"}
          </option>)}
        </select>
      </label>
      {cover === "owner" && associate && <p className="mt-1 text-xs leading-5 text-zinc-300">{associate.name} is available for one fixture at {pounds.format(associate.fee)}.</p>}
      {selected && selected.id !== "owner" && <div className="mt-2">
        <p className={detail}>{selected.relationship} {selected.availability}</p>
        <details><summary className="cursor-pointer py-2 text-sm text-[var(--accent)]">Read {selected.name}’s sample report</summary><p className={detail}>{selected.sampleReport}</p></details>
      </div>}
      <p className="mt-2 text-xs leading-5 text-zinc-300">{pounds.format(MANDATE_TRAVEL)} travel{selected?.fee ? " + " + pounds.format(selected.fee) + " cover" : ""} on attendance in W{visit.week}.
        {visit.funded ? " Club travel repayment due W" + (visit.week + 1) + "." : " Agency pays the trip."}</p>
      {!restriction && <PayrollDecisionPreview state={state} events={[{ date: { season: visit.season, week: visit.week },
        label: person.name + " visit", requiresAvailableCash: cover !== "owner", amount: -(MANDATE_TRAVEL + (selected?.fee ?? 0)) }]} />}
      <button type="button" disabled={!!restriction} onClick={() => decide(booking)} className={secondary + " mt-2"}>
        {cover === "owner" ? "Book my watch" : "Book " + selected?.name} · {person.name}
      </button>
      {restriction && <p className="mt-1 text-xs leading-5 text-zinc-400">{restriction}</p>}
    </> : <div className="mt-2">
      <p className={detail}>{visit.status === "missed" ? "Missed fixture" : visit.status === "booked" ? "Booked" : "Attended"}
        {visit.cover && " · " + (visit.cover === "owner" ? "You" : visit.coverName ?? "Agency scout")}</p>
      {visit.finding && <p className={detail}>{visit.finding}</p>}
      {visit.footballVerdict && <p className={detail}>Coaching decision · {visit.footballVerdict.detail}</p>}
      {visit.status === "attended" && paid > 0 && <p className="text-xs leading-5 text-zinc-400">{pounds.format(paid)} spent{visit.reimbursed ? " · " + pounds.format(visit.reimbursed) + " reimbursed" : ""}</p>}
      {canCancel && <button className="min-h-11 text-sm text-zinc-300 underline underline-offset-4" type="button" onClick={() => decide(cancellation)}>Release booking</button>}
    </div>}
  </article>;
}

export function GoalkeeperMandatePanel({ state }: { state: GameState }) {
  const senior = state.finances?.seniorScoutingCall;
  return <>{senior && <SeniorScoutingCallPanel key={senior.id} state={state}
    focusOnOpen={requestedMandateId === senior.id} onFocusHandled={() => { requestedMandateId = undefined; }} />}<AcademyMandatePanel state={state} /></>;
}

function AcademyMandatePanel({ state }: { state: GameState }) {
  const mandate = useMemo(() => getGoalkeeperMandate(state), [state]);
  const act = useGameStore(store => store.applyGoalkeeperMandateChoice);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!mandate || requestedMandateId !== mandate.id || !title.current) return;
    requestedMandateId = undefined;
    title.current.focus({ preventScroll: true });
    title.current.scrollIntoView({ block: "start", behavior: "instant" });
  }, [mandate]);
  const archive = state.finances?.goalkeeperMandateHistory ?? [];
  const alternatives = useMemo(() => mandate ? academyTrialAlternatives(state, mandate) : [], [state, mandate]);
  const [condition, setCondition] = useState("");
  const [reportId, selectReport] = useState("");
  const nomineeDetails = useRef<HTMLDetailsElement>(null);
  const nomineePicker = useRef<HTMLSelectElement>(null);
  const originalCase = useRef<HTMLDivElement>(null);
  if (!mandate) return null;
  if (state.currentSeason !== mandate.season || state.currentWeek > mandate.closingWeek) {
    return <MandateArchive state={state} cases={[...archive, mandate]} />;
  }
  const club = state.clubs[mandate.clubId]?.name ?? "The club";
  const current = mandate.visits.filter(v => v.week >= state.currentWeek && v.week <= state.currentWeek + 1);
  const past = mandate.visits.filter(v => v.week < state.currentWeek && v.status !== "open");
  const later = mandate.visits.filter(v => v.week > state.currentWeek + 1 && v.status === "open");
  const fundedWeeks = mandate.visits.filter(v => v.funded).map(v => "W" + v.week).join(" and ");
  const clash = current.find(v => v.role === "keeper" && current.some(other => other.role === "winger" && other.week === v.week && other.day === v.day));
  const choice = (action: GoalkeeperMandateChoice, label: string, important = false) =>
    <button type="button" disabled={!!getMandateChoiceRestriction(state, action)} className={important ? primary : secondary} onClick={() => act(action)}>{label}</button>;
  const adviceRestriction = mandate.status === "accepted" && getMandateChoiceRestriction(state, { kind: "advise", verdict: "recommend" });
  const alternative = mandate.advice?.alternative;
  const offerRestriction = mandate.status === "offered" && getMandateChoiceRestriction(state, { kind: "accept" });
  return <section aria-labelledby="keeper-mandate-heading" className="mb-6 border-y border-[var(--border)] py-5">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 ref={title} tabIndex={-1} id="keeper-mandate-heading" className="scroll-mt-28 text-lg font-semibold text-white">{club}’s {mandateRoleName(mandate)} mandate</h2>
      <span className="text-xs text-zinc-400">Recommendation due W{mandate.deadlineWeek}</span></div>
    <RoleDemandLine demand={mandate.roleDemand} />
    {mandate.advice?.roleCondition && <p>{roleReplyText(mandate.advice.roleCondition)}</p>}
    {mandate.status === "offered" && <p className="mt-2 font-medium">Can {mandate.keeper.name} {vacancyBrief[mandate.keeper.position ?? "GK"].request}?</p>}
    {clash && <p className="my-2 font-semibold text-amber-100">Saturday, week {clash.week} · {mandate.keeper.name} and {mandate.winger.name} kick off at the same time.</p>}
    {mandate.status === "offered" && <>
      <p className={detail}>{club} {mandate.incumbent && mandate.vacancy === "departed" ? "has lost " + mandate.incumbent.name : mandate.source || !mandate.incumbent ? "is looking for cover at " + mandateRoleName(mandate) : "expects to lose " + mandate.incumbent.name}. The director wants first call on every unsigned {mandateRoleName(mandate)} you recommend in {getCountryDisplayName(mandate.country)} through W{mandate.deadlineWeek}, unless the vacancy closes sooner. There is a trial place for a supported recommendation.</p>
      <p className={detail}>The agency pays {pounds.format(MANDATE_TRAVEL)} per trip. The club repays travel the week after the visits to {mandate.keeper.name} in {fundedWeeks}. A recommendation or pass backed by two visits earns {pounds.format(mandate.assessmentFee)}, payable W{mandate.deadlineWeek + 1}.</p>
      <div className="my-3"><PayrollDecisionPreview state={state} /></div>
      <div className="flex flex-wrap gap-2">{choice({ kind: "accept" }, "Take the mandate", true)}{choice({ kind: "decline" }, "Decline club work")}</div>
      {offerRestriction && <p className="mt-1 text-xs leading-5 text-zinc-400">{offerRestriction}</p>}
    </>}
    {["accepted", "answered"].includes(mandate.status) && mandate.vacancy !== "filled" && state.currentWeek <= mandate.deadlineWeek &&
      <p className={detail}>{club} has first call on unsigned {mandateRoleName(mandate)} recommendations in {getCountryDisplayName(mandate.country)} through W{mandate.deadlineWeek}, unless the vacancy closes sooner.
        {mandate.status === "accepted" && " A supported recommendation or pass earns " + pounds.format(mandate.assessmentFee) + " in W" + (mandate.deadlineWeek + 1) + "."}</p>}
    {mandate.outcome && <p role="status" className="mt-2 text-sm font-semibold text-amber-100">{mandate.outcome}</p>}
    {mandate.advice && <><RecordedTrialPreference vacancyId={mandate.id} />
      <TrialReturnReceiptNote receipt={state.placementFollowThrough?.recommendations?.[mandate.id]?.returnEvidence} /></>}
    {alternative && <button type="button" className={secondary + " mt-2"} onClick={() => {
      const store = useGameStore.getState();
      store.selectPlayer(alternative.prospect.playerId);
      store.setScreen("playerProfile");
    }}>Open {alternative.prospect.name}’s dossier</button>}
    {current.length > 0 && <div className="mt-3 grid gap-x-6 divide-y divide-[var(--border)] border-t border-[var(--border)] sm:grid-cols-2 sm:divide-y-0">
      {current.map(v => <FixtureEntry key={v.id} state={state} mandate={mandate} visit={v} decide={act} />)}
    </div>}
    {later.length > 0 && <details className="border-t border-[var(--border)]">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-zinc-200">Later fixtures ({later.length})</summary>
      <p className="text-xs leading-5 text-zinc-400">Bookings open one week before kickoff.</p>
      <ul className="my-2 space-y-1">{later.map(v => <li key={v.id} className={detail}>{date(v)} · {mandateVisitSubject(mandate, v).name} · {v.ground.groundName}{v.funded && " · Club covers travel"}</li>)}</ul>
    </details>}
    {mandate.status === "accepted" && <div className="mt-3">
      {mandate.vacancy !== "filled" && <>
        <div ref={originalCase} tabIndex={-1}>
          <TrialRoleCase state={state} playerId={mandate.keeper.playerId} position={mandate.keeper.position ?? "GK"} name={mandate.keeper.name} />
        </div>
        <TrialComparison vacancyId={mandate.id} nomineeId={alternatives.find(row => row.reportId === reportId)?.prospect.playerId} deadline={{ season: mandate.season, week: mandate.deadlineWeek }} onReview={id => {
          if (id === mandate.keeper.playerId) { selectReport(""); originalCase.current?.focus(); return; }
          const alternative = alternatives.find(row => row.prospect.playerId === id);
          if (alternative && nomineeDetails.current) {
            selectReport(alternative.reportId);
            nomineeDetails.current.open = true;
            nomineePicker.current?.focus();
          } else {
            const store = useGameStore.getState();
            store.selectPlayer(id); store.setScreen("playerProfile");
          }
        }} />
        <TrialEnquiries vacancyId={mandate.id} playerId={mandate.keeper.playerId} />
      </>}
      <RoleRecommendationCondition state={state} demand={mandate.roleDemand} playerId={mandate.keeper.playerId} value={condition} onChange={setCondition}
        allowedIds={Object.values(state.observations).filter(w => w.watchSourceId && mandate.visits.some(v=>v.role === "keeper" && v.evidenceId && v.sourceId === w.watchSourceId)).map(w=>w.id)} />
      {mandate.roleReplies?.at(-1) && <p role="status">{roleReplyText(mandate.roleReplies.at(-1)!)}</p>}
      <div className="flex flex-wrap gap-2">{choice({ kind: "advise", verdict: "recommend", conditionId:condition || undefined }, "Recommend a trial")}{choice({ kind: "advise", verdict: "pass" }, "Advise the club to pass")}</div>
      {adviceRestriction && <p className="mt-1 text-xs leading-5 text-zinc-400">{adviceRestriction}</p>}
      {mandate.vacancy !== "filled" && <AcademyTrialChoice key={mandate.id} state={state} mandate={mandate} decide={act} candidates={alternatives}
        reportId={reportId} selectReport={selectReport} detailsRef={nomineeDetails} selectRef={nomineePicker} />}
    </div>}
    {(past.length > 0 || mandate.history.length > 0) && <details className="mt-3 border-t border-[var(--border)]">
      <summary className="cursor-pointer py-3 text-sm font-semibold text-zinc-200">Visits and club decisions</summary>
      {past.map(v => <FixtureEntry key={v.id} state={state} mandate={mandate} visit={v} decide={act} />)}
      <ol className="space-y-1">{mandate.history.map((event, index) => <li key={index} className={detail}>W{event.week} · {event.text}</li>)}</ol>
    </details>}
    <MandateArchive state={state} cases={archive} />
  </section>;
}

function AcademyTrialChoice({ state, mandate, decide, candidates, reportId, selectReport, detailsRef, selectRef }: {
  state: GameState; mandate: GoalkeeperMandate; decide: Decide; candidates: ReturnType<typeof academyTrialAlternatives>;
  reportId: string; selectReport: (id: string) => void; detailsRef: React.RefObject<HTMLDetailsElement | null>;
  selectRef: React.RefObject<HTMLSelectElement | null>;
}) {
  const [condition,setCondition] = useState("");
  const candidate = candidates.find(row => row.reportId === reportId) ?? candidates[0];
  const report = candidate && state.reports[candidate.reportId];
  return <details ref={detailsRef} className="mt-3 text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-[var(--accent)]">Put forward another {mandateRoleName(mandate)}</summary>
    {candidate && report ? <>
      <label className="block">Alternative for the academy trial
        <select ref={selectRef} value={candidate.reportId} onChange={event => {selectReport(event.target.value);setCondition("");}}
          className="mt-1 block min-h-11 max-w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-white">
          {candidates.map(row => <option key={row.reportId} value={row.reportId}>{row.prospect.name} · S{state.reports[row.reportId].submittedSeason} W{state.reports[row.reportId].submittedWeek}</option>)}
        </select>
      </label>
      <TrialRoleCase state={state} playerId={candidate.prospect.playerId} position={mandate.keeper.position ?? "GK"}
        name={candidate.prospect.name} report={report} />
      <details><summary className="cursor-pointer py-2">Read the filed recommendation</summary><p className={detail}>{report.summary}</p></details>
      <TrialEnquiries vacancyId={mandate.id} playerId={candidate.prospect.playerId} />
      <RoleRecommendationCondition state={state} demand={mandate.roleDemand} playerId={candidate.prospect.playerId} report={report} value={condition} onChange={setCondition} />
      <p className={detail}>Your recommendation uses the club’s one trial place. The assessment fee requires two completed visits to {mandate.keeper.name} before you advise.</p>
      <button type="button" className={secondary + " mt-2"} disabled={Boolean(getMandateChoiceRestriction(state, { kind: "nominate", reportId: report.id }))}
        onClick={() => decide({ kind: "nominate", reportId: report.id, conditionId:condition || undefined })}>Recommend {candidate.prospect.name} for the trial</button>
    </> : <p className={detail}>Bring a shareable trial recommendation citing a personal watch of another unsigned local {mandateRoleName(mandate)} by week {mandate.deadlineWeek}.</p>}
  </details>;
}

function MandateArchive({ state, cases }: { state: GameState; cases: GoalkeeperMandate[] }) {
  if (!cases.length) return null;
  return <details className="mb-3 border-b border-[var(--border)]">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-zinc-300">Past scouting mandates ({cases.length})</summary>
    {cases.slice().reverse().map(record => <article key={record.id} className="mb-4">
      <h3 className="font-semibold">S{record.season} · {state.clubs[record.clubId]?.name}</h3>
      <p className={detail}>{record.keeper.name} · {record.winger.name}</p>
      <p className={detail}>{record.outcome}</p>
      <RecordedTrialPreference vacancyId={record.id} />
      <TrialReturnReceiptNote receipt={state.placementFollowThrough?.recommendations?.[record.id]?.returnEvidence} />
      <ul className="mt-2">{record.history.map((entry, i) => <li key={i} className="text-xs leading-5 text-zinc-400">W{entry.week} · {entry.text}</li>)}</ul>
    </article>)}
  </details>;
}
