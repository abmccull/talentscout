"use client";

import dynamic from "next/dynamic";
import { useId, useMemo, useState } from "react";
import type { GameDate, GameState } from "@/engine/core/types";
import { trialRoleQuestion } from "@/engine/observation/trialRoleQuestions";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { activeTrialVacancies, type TrialVacancy } from "@/engine/finance/trialComparisons";
import { trialComparisonEvidence, type TrialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import { vacancyBrief } from "@/engine/finance/seniorVacancy";
import { useGameStore } from "@/stores/gameStore";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { assessTrialCandidateCases } from "@/engine/finance/trialCasePreference";
import { savedTrialPair } from "@/engine/finance/independentTrialReceipt";
import { TrialReturnRead } from "./TrialReturnRead";
import { CaseSummary, trialSourceNames as types } from "./TrialRoleCase";

const WatchPanel = dynamic(() => import("../player-profile/QuestionWatchPanel").then(m => m.QuestionWatchPanel));
const SavedPassage = dynamic(() => import("./TrialEvidenceReplay").then(m => m.TrialEvidenceReplay));
const Enquiries = dynamic(() => import("./TrialEnquiries").then(m => m.TrialEnquiries));

const control = "block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2";
const action = "min-h-11 rounded border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-50";
const date = (source: { season: number; week: number }) => "S" + source.season + " W" + source.week;

function Candidate({ index, state, vacancy, id, other, selectCandidate, source, sources, selectSource, deadline, visitQuestion }: {
  index: number; state: GameState; vacancy: TrialVacancy; id: string; other: string;
  selectCandidate: (id: string) => void; source?: TrialComparisonEvidence; sources: TrialComparisonEvidence[];
  selectSource: (id: string) => void; deadline: GameDate; visitQuestion?: string;
}) {
  const questionId = useId();
  const [planning, setPlanning] = useState(false);
  const who = vacancy.candidates.find(p => p.id === id)!;
  return <article className="min-w-0 space-y-2 py-3">
    <label className="block font-medium">{index === 0 ? "First candidate" : "Second candidate"}
      <select className={control} value={id} onChange={e => selectCandidate(e.target.value)}>
        {vacancy.candidates.filter(p => p.id !== other).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
    <CaseSummary sources={sources} position={vacancy.position} name={who.name} />
    {source && <>
      {sources.length > 1 && <label className="block">Evidence for {who.name}
        <select className={control} value={source.sourceId} onChange={e => selectSource(e.target.value)}>
          {sources.map(s => <option key={s.sourceId} value={s.sourceId}>{date(s)} · {types[s.kind]} · {s.detail.length > 65 ? s.detail.slice(0,64) + "…" : s.detail}</option>)}
        </select>
      </label>}
      {sources.length > 1 && <p className="text-xs text-zinc-300">Selected citation · {types[source.kind]} · {source.observer} · {date(source)} · {source.detail}</p>}
      {source.clip && <SavedPassage key={source.sourceId} source={source}/>}
    </>}
    {visitQuestion && <p id={questionId}>{visitQuestion}</p>}
    <button className={action} type="button" aria-describedby={visitQuestion ? questionId : undefined} aria-expanded={planning} onClick={() => setPlanning(!planning)}>
      {planning ? "Close return-watch options" : "Plan another watch of " + who.name}
    </button>
    {planning && <div>
      <p>On this visit, look for {who.name} to {vacancyBrief[vacancy.position].request}.</p>
      <WatchPanel state={state} playerId={id} defaultOpen suggestedQuestion={trialRoleQuestion(vacancy.position)} deadline={deadline} />
      {vacancy.kind === "academy" && state.finances?.goalkeeperMandate?.keeper.playerId === id &&
        <p className="text-zinc-300">The club’s scheduled visits and cover options are on this calendar.</p>}
      {vacancy.kind === "senior" && state.finances?.seniorScoutingCall?.playerId === id &&
        <p className="text-zinc-300">The director’s suggested fixture appears with the scouting call when available.</p>}
    </div>}
    <div role="group" aria-label={"Trial enquiries for " + who.name}><Enquiries vacancyId={vacancy.id} playerId={id} /></div>
  </article>;
}

function Choice({ state, vacancy, deadline }: { state: GameState; vacancy: TrialVacancy; deadline: GameDate }) {
  const saved = state.trialComparisons?.[vacancy.id];
  const available = vacancy.candidates.map(p => p.id);
  const [firstId, setFirst] = useState(saved?.candidateIds[0] ?? "");
  const [secondId, setSecond] = useState(saved?.candidateIds[1] ?? "");
  const [preference, setPreference] = useState(saved?.preferredId ?? "");
  const [reason, setReason] = useState(saved?.reason ?? "");
  const [chosenSources, setSources] = useState<Record<string,string>>(() =>
    Object.fromEntries(saved?.sourceRefs.map(s => [s.playerId, s.sourceId]) ?? []));
  const [notice, setNotice] = useState("");
  const locked = useGameStore(s => !!s.weekSimulation) || isWeekPlanningLocked(state);
  const first = available.includes(firstId) ? firstId : available[0];
  const second = available.includes(secondId) && secondId !== first ? secondId : available.find(id => id !== first)!;
  const pair: [string,string] = [first,second];
  const { candidates } = useMemo(() => assessTrialCandidateCases(state, vacancy.position,
    vacancy.candidates.filter(person => person.id === first || person.id === second)), [state, vacancy, first, second]);
  const left = useMemo(() => trialComparisonEvidence(state, first, vacancy.position), [state,first,vacancy.position]);
  const right = useMemo(() => trialComparisonEvidence(state, second, vacancy.position), [state,second,vacancy.position]);
  const options = [left,right];
  const picks = options.map((sources,i) => sources.find(s => s.sourceId === chosenSources[pair[i]]) ?? sources[0]);
  const preferred = pair.includes(preference) ? preference : "";
  const savedName = saved && vacancy.candidates.find(p => p.id === saved.preferredId)?.name;
  return <div className="space-y-2 pb-3">
    <p>One trial place. The club wants to see the player {vacancyBrief[vacancy.position].request}.</p>
    <div className="grid gap-x-5 divide-y divide-[var(--border)] md:grid-cols-2 md:divide-y-0">
      {pair.map((id,i) => <Candidate key={id} index={i} state={state} vacancy={vacancy} id={id} other={pair[1-i]}
        selectCandidate={value => { (i === 0 ? setFirst : setSecond)(value); setNotice(""); }} source={picks[i]} deadline={deadline}
        visitQuestion={candidates.find(c => c.id === id)?.visitQuestion} sources={options[i]} selectSource={value => setSources({ ...chosenSources,[id]:value })} />)}
    </div>
    <label className="grid max-w-md gap-1">Who would you put forward?
      <select className={control} value={preferred} onChange={e => setPreference(e.target.value)}>
        <option value="">Choose a player</option>{pair.map(id => <option key={id} value={id}>{vacancy.candidates.find(p => p.id === id)?.name}</option>)}
      </select>
    </label>
    <label className="grid max-w-2xl gap-1">What decided your preference?
      <textarea className={control + " py-2"} value={reason} maxLength={320} rows={2} onChange={e => setReason(e.target.value)} />
    </label>
    <button className={action} type="button" disabled={locked || !preferred || !reason.trim()} onClick={async () => {
      const store = useGameStore.getState();
      await store.saveTrialComparison({ vacancyId: vacancy.id, candidateIds: pair, preferredId: preferred, reason,
        sourceIds: [picks[0]?.sourceId,picks[1]?.sourceId] });
      const committed = useGameStore.getState().gameState?.trialComparisons?.[vacancy.id];
      setNotice(committed?.preferredId === preferred && committed.reason === reason.trim()
        ? "Preference saved in your book." : "This vacancy or its candidates have changed.");
    }}>Save trial preference</button>
    <div role="status">{notice}</div>
    {saved && <p>Your preference · {date(saved)}{savedName ? " · " + savedName : ""}<br />{saved.reason}</p>}
  </div>;
}

function VacancyComparison({ state, vacancy, deadline }: { state: GameState; vacancy: TrialVacancy; deadline: GameDate }) {
  const [open, toggle] = useState(false);
  if (vacancy.candidates.length < 2) return null;
  return <details className="mt-2 border-y border-[var(--border)] text-sm" onToggle={e => toggle(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-[var(--accent)]">Compare candidates for the trial</summary>
    {open && <Choice state={state} vacancy={vacancy} deadline={deadline} />}
  </details>;
}

export function TrialComparison({ vacancyId, deadline, onReview, nomineeId }: { vacancyId: string; deadline: GameDate; nomineeId?: string; onReview: (id: string) => void }) {
  const state = useGameStore(s => s.gameState);
  const vacancies = useMemo(() => state ? activeTrialVacancies(state) : [], [state]);
  if (!state) return null;
  const vacancy = vacancies.find(v => v.id === vacancyId);
  if (!vacancy) return null;
  const pair = savedTrialPair(state, vacancy, nomineeId);
  return <>
    <TrialReturnRead state={state} position={vacancy.position} candidates={pair ?? vacancy.candidates} savedPair={!!pair} deadline={deadline} onReview={onReview}
      onDefer={() => useGameStore.getState().setScreen("dashboard")} />
    <VacancyComparison key={vacancy.id} state={state} vacancy={vacancy} deadline={deadline} />
  </>;
}

export function RecordedTrialPreference({ vacancyId }: { vacancyId: string }) {
  const state = useGameStore(s => s.gameState);
  const saved = state?.trialComparisons?.[vacancyId];
  if (!state || !saved) return null;
  const player = resolvePlayerEntity(state, saved.preferredId)?.player;
  return <blockquote className="my-2 border-l-2 border-[var(--border)] pl-3 text-sm">
    <p className="font-medium">Your preference · {date(saved)}{player && " · " + player.firstName + " " + player.lastName}</p>
    <p>{saved.reason}</p>
  </blockquote>;
}
