import type { GameState, InboxMessage } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";
import { isOpeningDiscoverySession } from "@/engine/youth/openingCase";
import type { GameStoreState, GetState, SetState } from "./types";

export function canFileRoutineVisit(session: ObservationSession) {
  const field = session.fieldAccount;
  if (!field || isOpeningDiscoverySession(session) || session.currentPhaseIndex !== 0
    || session.fieldReadingDraft || session.nextFieldPitchId || field.nextArea) return false;
  if (session.state === "setup") return true;
  return session.state === "active" && field.witnessed.length === 1
    && field.witnessed[0].focus === field.nextFocus && !session.eyeTestMarks?.length;
}

export function canFileRoutineMatch(match: NonNullable<GameStoreState["activeMatch"]>) {
  const field = match.fieldwork;
  return !!field && match.currentPhase === 0 && field.spells.length === 1 && !field.recovered
    && !field.nextArea && !field.marks.length && field.spells[0].subjectId === field.nextSubjectId;
}

function weeklyDigest(state: GameState, line: string): GameState {
  const id = "fieldwork-routine/" + state.currentSeason + "/" + state.currentWeek;
  const previous = state.inbox.find(m => m.id === id);
  const message: InboxMessage = {id, week: state.currentWeek, season: state.currentSeason,
    type: "feedback", title: "Your routine scouting visits", body: previous ? previous.body + "\n\n" + line : line,
    actionRequired: false, read: false};
  return {...state, inbox: previous ? state.inbox.map(m => m.id === id ? message : m) : [...state.inbox,message]};
}

function summary(ground: string, remit: string | undefined, count: number, marks: number) {
  return ground + " · " + (remit ?? "Whole play") + ". Filed " + count + (count === 1 ? " spell" : " spells")
    + (marks ? " and bookmarked " + marks + (marks === 1 ? " action." : " actions.") : ".");
}

/** Stay with kickoff's remit, preserving every quiet spell. Only the booked person's facts may become personal marks. */
export function fileRoutineVisit(get: GetState, set: SetState): boolean {
  const session = get().activeSession;
  if (session && canFileRoutineVisit(session)) {
    const initial = session.fieldAccount!;
    const subject = initial.participants.find(p => p.alias === initial.nextFocus);
    if (session.state === "setup") get().beginSession();
    for (let index = 0; index < session.phases.length; index++) {
      const live = get().activeSession;
      if (live?.id !== session.id || live.state !== "active" || live.currentPhaseIndex !== index) return false;
      const spell = live.fieldAccount?.witnessed.find(w => w.phaseIndex === index);
      if (!spell) return false;
      for (const fact of spell.facts) {
        if (subject && fact.subject?.alias === subject.alias) get().fileFieldFact(fact.factId);
      }
      if (index < session.phases.length - 1) get().advanceSessionPhase();
    }
    if (!get().finishFieldwork(null)) return false;
    const state = get().gameState;
    const entry = Object.values(state?.reflectionJournal ?? {}).find(row => row.sessionId === session.id);
    if (!state || !entry || entry.filedAsRoutine) return false;
    const line = summary(session.observationGround?.groundName ?? "Scouting visit", subject?.label,
      entry.fieldAccounts?.length ?? 0, entry.eyeTestMarks?.length ?? 0);
    set({gameState: weeklyDigest({...state,reflectionJournal: {...state.reflectionJournal,
      [entry.id]: {...entry,filedAsRoutine:true}}}, line)});
    return true;
  }

  const match = get().activeMatch;
  if (session || !match || !canFileRoutineMatch(match)) return false;
  const remit = match.fieldwork!.waitingFor ?? match.fieldwork!.nextSubjectId;
  for (let index = 0; index < match.phases.length; index++) {
    const live = get().activeMatch;
    if (live?.fixtureId !== match.fixtureId || live.currentPhase !== index) return false;
    const spell = live.fieldwork!.spells.at(-1)!;
    for (const fact of spell.accounts) {
      if (remit && !fact.publicSheet && fact.playerId === remit && spell.subjectId === remit) get().markMatchAccount(fact.id);
    }
    if (index < match.phases.length - 1) get().advancePhase();
  }
  get().endMatch();
  const state = get().gameState;
  const fixture = state?.fixtures[match.fixtureId];
  const account = fixture?.fieldworkAccount;
  if (!state || !fixture || !account || account.filedAsRoutine || get().activeMatch) return false;
  const p = remit && state.players[remit];
  const ground = state.clubs[fixture.homeClubId].shortName + " v " + state.clubs[fixture.awayClubId].shortName;
  const line = summary(ground, p ? p.firstName + " " + p.lastName : undefined, account.spells.length, account.marks.length);
  set({gameState: weeklyDigest({...state, fixtures: {...state.fixtures,[fixture.id]: {
    ...fixture, fieldworkAccount: {...account,filedAsRoutine:true}}}}, line)});
  return true;
}
