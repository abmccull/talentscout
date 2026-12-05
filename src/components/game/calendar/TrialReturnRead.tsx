"use client";

import { useId, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { GameDate, GameState, Position } from "@/engine/core/types";
import { assessTrialCandidateCases } from "@/engine/finance/trialCasePreference";
import { returnWatchBrief } from "@/engine/observation/returnWatchDecision";
import { trialRoleQuestion } from "@/engine/observation/trialRoleQuestions";
import { FOLLOW_UP_QUESTIONS } from "@/engine/observation/watchQuestionDefinitions";

const WatchPanel = dynamic(() => import("../player-profile/QuestionWatchPanel").then(module => module.QuestionWatchPanel));
const standingLabel = { open: "Unanswered", mixed: "Conflicting evidence", supported: "Supported", strong: "Independently supported", concern: "Concern" };
const link = "min-h-11 text-left font-medium text-[var(--accent)] underline underline-offset-4";
type Candidate = { id: string; name: string };

export function TrialReturnRead({ state, position, candidates, deadline, onReview, onDefer, savedPair }: {
  state: GameState; position: Position; candidates: Candidate[]; deadline: GameDate; onReview: (id: string) => void; onDefer?: () => void; savedPair?: boolean;
}) {
  const questionId = useId();
  const [planning, plan] = useState("");
  const assessment = useMemo(() => assessTrialCandidateCases(state, position, candidates), [state, position, candidates]);
  const rows = assessment.candidates;
  const leader = rows.find(row => row.id === assessment.preferredId);
  const previous = rows.find(row => row.id === assessment.priorPreferredId);
  const returned = rows.filter(row => row.returns.length > 0);
  const contenders = [...new Set([leader, previous, returned[0], ...rows].filter(row => row !== undefined))].slice(0, 2);
  // When a third player's return leaves the leaders tied, show the reading that prompted the review.
  if (returned.length && !contenders.some(row => row.returns.length)) contenders.push(returned[0]);
  const bookable = new Set(contenders.filter(row => returnWatchBrief(state, row.id)).map(row => row.id));
  if (!rows.length || (!returned.length && (contenders.length < 2 || !bookable.size))) return null;
  const heading = !returned.length ? "Before you use the trial place"
    : leader && previous && leader.id !== previous.id ? leader.name + " now edges " + previous.name
    : leader ? leader.name + (previous ? " still has the strongest case" : " now has the strongest case")
    : previous ? previous.name + " no longer has a clear lead" : "The choice is still open after the return";
  return <section aria-label="Trial shortlist evidence" className="my-3 min-w-0 border-l-2 border-[var(--border)] pl-3 text-sm">
    {savedPair && <p className="mb-1 text-[var(--muted-foreground)]">Your saved comparison · {candidates.map(row => row.name).join(" and ")}</p>}
    <h3 className="font-semibold">{heading}</h3>
    <p className="mt-1 text-[var(--muted-foreground)]">Club decision due S{deadline.season} W{deadline.week}.</p>
    <ul className="mt-1 divide-y divide-[var(--border)]">{contenders.map((row, index) => {
      const visit = row.returns.at(-1);
      const questionLabel = row.visitQuestion && bookable.has(row.id) ? questionId + "-" + index : undefined;
      return <li key={row.id} className="min-w-0 py-2">
        <button type="button" className={link} onClick={() => onReview(row.id)}>Review {row.name}</button>
        {visit && row.priorStanding !== row.standing && <p>First evidence · {standingLabel[row.priorStanding]}. After the return · {standingLabel[row.standing]}.</p>}
        {row.reason !== visit?.reading.detail && <p>{row.reason}</p>}
        {visit && <p className="mt-1 text-[var(--muted-foreground)]">{visit.reading.observer} · S{visit.reading.season} W{visit.reading.week}
          {visit.reading.place && " · " + visit.reading.place}. {visit.reading.detail}</p>}
        {questionLabel && <p id={questionLabel} className="mt-1">{row.visitQuestion}</p>}
        {bookable.has(row.id) && <button type="button" className={link} aria-describedby={questionLabel} aria-expanded={planning === row.id}
          onClick={() => plan(planning === row.id ? "" : row.id)}>{planning === row.id ? "Close watch options" : "Plan a return for " + row.name}</button>}
        {planning === row.id && bookable.has(row.id) && <div>
          <p>{FOLLOW_UP_QUESTIONS[trialRoleQuestion(position)]}</p>
          <WatchPanel key={row.id} state={state} playerId={row.id} defaultOpen suggestedQuestion={trialRoleQuestion(position)} deadline={deadline} />
        </div>}
      </li>;
    })}</ul>
    {onDefer && <button className={link} type="button" onClick={onDefer}>Keep the trial open and return to the desk</button>}
  </section>;
}
