import type { GameState, ReflectionJournalEntry } from "@/engine/core/types";
import { isOfficialFieldworkAccount, isOfficialFieldworkProgress } from "@/engine/match/officialFieldworkTypes";
import { isFieldVisitAccount } from "@/engine/fieldwork/visitValidation";
import type { FieldworkExposureHistory } from "@/engine/fieldwork/history";
import { SaveMigrationError } from "./saveEnvelope";

function id(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function checkVersion(value: unknown): void {
  if (value && typeof value === "object" && "version" in value
    && typeof value.version === "number" && value.version > 1) {
    throw new SaveMigrationError("FUTURE_VERSION", "These fieldwork records require a newer version of Talent Scout.");
  }
}

function validHistory(history: FieldworkExposureHistory): boolean {
  if (!history || history.version !== 1 || !Array.isArray(history.visits) || history.visits.length > 64) return false;
  const sources = new Set<string>();
  for (const visit of history.visits) {
    if (!visit || !id(visit.sourceId) || sources.has(visit.sourceId) || !Array.isArray(visit.problems) || visit.problems.length > 256) return false;
    sources.add(visit.sourceId);
    const problems = new Set<string>();
    for (const problem of visit.problems) {
      if (!problem || !id(problem.problemId) || problems.has(problem.problemId)
        || !Array.isArray(problem.subjectIds) || problem.subjectIds.length > 48 || !problem.subjectIds.every(id)
        || new Set(problem.subjectIds).size !== problem.subjectIds.length) return false;
      problems.add(problem.problemId);
    }
  }
  return true;
}

/** Only a previously witnessed anonymous subject can be named by a later identification receipt. */
function validJournal(entry: ReflectionJournalEntry): boolean {
  if (entry.fieldAccounts === undefined) {
    return entry.fieldIdentifications === undefined && entry.fieldIdentityIndex === undefined && entry.fieldSources === undefined;
  }
  if (!Array.isArray(entry.fieldAccounts)) return false;
  const seen = new Map<string, Set<string>>();
  const named = new Set<string>();
  for (const fact of entry.fieldAccounts) {
    if (!fact || !id(fact.sourceId) || !id(fact.factId) || !id(fact.text)
      || !Number.isInteger(fact.phaseIndex) || fact.phaseIndex < 0 || !Number.isFinite(fact.minute)) return false;
    if (!fact.subject) continue;
    if (!id(fact.subject.label) || !Number.isInteger(fact.subject.alias) || fact.subject.alias < 1) return false;
    if (fact.subject.playerId !== undefined) {
      if (!id(fact.subject.playerId)) return false;
      named.add(fact.subject.playerId);
      continue;
    }
    const key = fact.sourceId + "#" + fact.subject.alias;
    const windows = seen.get(key) ?? new Set<string>();
    windows.add(fact.phaseIndex + "/" + fact.factId);
    seen.set(key, windows);
  }
  if (entry.fieldIdentityIndex && Object.entries(entry.fieldIdentityIndex).some(([k,v]) => !seen.has(k) || !id(v))) return false;
  if (entry.fieldIdentifications !== undefined && !Array.isArray(entry.fieldIdentifications)) return false;
  for (const receipt of entry.fieldIdentifications ?? []) {
    if (!receipt || !id(receipt.sourceId) || !Number.isInteger(receipt.alias) || !id(receipt.markId) || !id(receipt.source) || !id(receipt.sourceName)
      || !Number.isInteger(receipt.date?.week) || !Number.isInteger(receipt.date?.season)) return false;
    const key = receipt.sourceId + "#" + receipt.alias;
    const mark = entry.eyeTestMarks?.find(m => m.id === receipt.markId && m.contextual && m.playerId === "shirt:" + receipt.alias);
    if (!mark || !seen.get(key)?.has(mark.phaseIndex + "/" + mark.factId)) return false;
    if (receipt.confirmed) {
      if (!id(receipt.confirmed.name) || !id(receipt.confirmed.playerId) || entry.fieldIdentityIndex?.[key] !== receipt.confirmed.playerId) return false;
      named.add(receipt.confirmed.playerId);
    }
  }
  return entry.fieldworkRoster === undefined || (Array.isArray(entry.fieldworkRoster) && entry.fieldworkRoster.every(player => named.has(player)));
}

export function validateFieldworkSave(state: GameState): void {
  function invalid(part: string): never {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid fieldwork record: " + part + ".");
  }
  const history = state.fieldworkExposureHistory;
  if (history !== undefined) {
    checkVersion(history);
    if (!validHistory(history)) invalid("recent visits");
  }
  const session = state.activeObservationSession;
  if (session?.fieldAccount !== undefined || session?.fieldPitches !== undefined || session?.nextFieldPitchId !== undefined) {
    checkVersion(session.fieldAccount);
    if (!isFieldVisitAccount(session.fieldAccount) || !Number.isInteger(session.currentPhaseIndex)) invalid("active field visit");
    if (session.fieldPitches !== undefined && !Array.isArray(session.fieldPitches)) invalid("tournament pitches");
    for (const pitch of session.fieldPitches ?? []) {
      if (!pitch || !id(pitch.id) || !pitch.ground?.pitchId) invalid("booked tournament pitch");
      checkVersion(pitch.account);
      if (!isFieldVisitAccount(pitch.account)) invalid("tournament witness");
    }
    const parallel = session.fieldPitches ?? [];
    const accounts = [session.fieldAccount, ...parallel.map(pitch => pitch.account)];
    const visitedPhases = new Set<number>();
    for (const account of accounts) for (const window of account.witnessed) {
      if (window.phaseIndex > session.currentPhaseIndex) invalid("unrevealed phase");
      if (visitedPhases.has(window.phaseIndex)) invalid("overlapping tournament attendance");
      visitedPhases.add(window.phaseIndex);
    }
    if (parallel.length || session.nextFieldPitchId !== undefined) {
      const home = session.observationGround;
      if (!home || home.setting !== "tournament" || !id(home.pitchId) || !id(home.groundId)) invalid("tournament venue");
      const pitches = [{id:home.pitchId, ground:home, account:session.fieldAccount}, ...parallel];
      const pitchIds = new Set<string>();
      const sources = new Set<string>();
      const people = new Set<string>();
      let edition: string | undefined;
      for (const pitch of pitches) {
        const ground = pitch.ground;
        if (ground.pitchId !== pitch.id || pitchIds.has(pitch.id) || ground.setting !== "tournament" ||
          ground.groundId !== home.groundId || ground.season !== home.season || ground.week !== home.week ||
          ground.day !== home.day) invalid("booked tournament pitch");
        pitchIds.add(pitch.id);
        const source = pitch.account.sourceId;
        const prefix = ["ground", state.seed, pitch.id, session.startedAtSeason, session.startedAtWeek, session.watchedDayIndex ?? 0, ""].join(":");
        const suffix = source.slice(prefix.length);
        if (sources.has(source) || !source.startsWith(prefix) || !suffix || (edition !== undefined && suffix !== edition)) invalid("tournament match source");
        sources.add(source);
        edition = suffix;
        for (const shirt of pitch.account.participants) {
          const person = shirt.playerId ?? pitch.account.fieldIdentityIndex?.[shirt.alias];
          if (person && people.has(person)) invalid("simultaneous tournament lineups");
          if (person) people.add(person);
        }
      }
      if (!sources.has(session.watchSourceId ?? "")) invalid("tournament booking source");
      if (session.nextFieldPitchId !== undefined && !pitchIds.has(session.nextFieldPitchId)) invalid("next tournament pitch");
    }
  }
  const watch = state.activeFixtureWatch;
  if (watch?.fieldwork !== undefined) {
    checkVersion(watch.fieldwork);
    if (!isOfficialFieldworkProgress(watch.fieldwork, watch.fixtureId, watch.currentPhase)) invalid("active fixture");
  }
  for (const key in state.fixtures) {
    const fixture = state.fixtures[key];
    if (fixture?.fieldworkAccount === undefined) continue;
    checkVersion(fixture.fieldworkAccount);
    if (!isOfficialFieldworkAccount(fixture.fieldworkAccount, key)) invalid("fixture account");
  }
  for (const key in state.reflectionJournal) {
    const entry = state.reflectionJournal[key];
    if (entry && !validJournal(entry)) invalid("field notebook");
  }
}
