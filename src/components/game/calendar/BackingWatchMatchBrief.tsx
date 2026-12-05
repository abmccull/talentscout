import type { GameState } from "@/engine/core/types";
import { FOLLOW_UP_QUESTIONS } from "@/engine/observation/watchQuestionDefinitions";

/** The team sheet at kickoff and events already shown are the only authority on whether a shirt can be followed. */
export function BackingMatchBrief({state,fixtureId,onPitch,focused,declaredLineups,focus}:{state:GameState;fixtureId:string;
  onPitch:ReadonlySet<string>;focused:ReadonlySet<string>;declaredLineups:boolean;focus:(id:string)=>void}) {
  const visit = state.schedule.activities.find(a => a?.type === "attendMatch" && a.targetId === fixtureId && a.backingWatch);
  const subject = visit?.watchQuestionPlayerId && state.players[visit.watchQuestionPlayerId];
  const commission = visit?.backingWatch, problem = commission && state.prospectBacking?.[commission.caseId];
  const club = commission && state.clubs[commission.clubId];
  if (!subject || !commission || !club || !problem || problem.playerId !== subject.id || !declaredLineups) return null;
  const live = onPitch.has(subject.id);
  return <section aria-label="Booked scouting question" className="mb-3 border-l-2 border-[var(--border)] pl-3 text-sm">
    <p className="font-medium">{subject.firstName} {subject.lastName} · {club.name}</p>
    <p>{FOLLOW_UP_QUESTIONS[commission.question]}</p>
    {!live && <p className="text-[var(--muted-foreground)]">Off the pitch at the start of this passage.</p>}
    {live && !focused.has(subject.id) && focused.size < 3 && <button type="button" className="min-h-11 underline"
      onClick={() => focus(subject.id)}>Focus on {subject.firstName} {subject.lastName}</button>}
  </section>;
}
