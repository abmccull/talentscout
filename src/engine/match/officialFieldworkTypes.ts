import { isFieldArea, openingFieldArea, type FieldArea } from "../fieldwork/areas";

/** Dated, public witness accounts. Private fixture resolution never enters these records. */
export type FixtureVantage = "wide" | "actor" | "partner" | "opponent";
export interface FixtureWitness {
  id: string;
  minute: number;
  playerId: string;
  playerName: string;
  detail: string;
  vantage: FixtureVantage;
  eventIndex: number;
  /** Official score-sheet entry, available independently of the watched view. */
  publicSheet?: true;
  /** Other people actually seen in the incident, using their matchday names. */
  people: { id: string; name: string; job: "Actor" | "Teammate" | "Opponent" }[];
  problemId?: string;
}
export interface FixtureSpell {
  index: number;
  start: number;
  end: number;
  subjectId: string | null;
  area?: FieldArea;
  accounts: FixtureWitness[];
}
export interface OfficialScoutReading {
  reaction:"promising" | "concerning" | "interesting" | "needs_more_data";
  note:string;
  nextTest:string;
}
export interface OfficialFieldworkAccount {
  filedAsRoutine?: true;
  recordedForStaff?: true;
  readings?: Record<string, OfficialScoutReading>;
  version: 1;
  fixtureId: string;
  spells: FixtureSpell[];
  marks: string[];
}
export interface OfficialFieldworkProgress extends OfficialFieldworkAccount {
  nextSubjectId: string | null;
  nextArea?: FieldArea;
  /** A booked subject may be absent or enter later; this records the booking, never the future lineup. */
  waitingFor?: string;
  /** Upgrade of an older active match for which the original account was never stored. */
  recovered?: true;
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const integer = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const label = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 1800;

function validWitness(value: unknown, fixtureId: string, index: number, start: number, end: number): value is FixtureWitness {
  return record(value) && integer(value.eventIndex, 0, 200) && value.id === fixtureId + "/" + index + "/" + value.eventIndex
    && integer(value.minute, start, end) && label(value.playerId) && label(value.playerName) && label(value.detail)
    && (value.publicSheet === undefined || (value.publicSheet === true && value.problemId === undefined && value.vantage === "wide"))
    && (value.problemId === undefined || label(value.problemId))
    && ["wide","actor","partner","opponent"].includes(String(value.vantage)) && Array.isArray(value.people)
    && value.people.length > 0 && value.people.length <= 3 && value.people.every(p => record(p) && label(p.id)
      && label(p.name) && ["Actor","Teammate","Opponent"].includes(String(p.job)))
    && value.people.some(p => p.id === value.playerId);
}

export function isOfficialFieldworkAccount(value: unknown, fixtureId: string): value is OfficialFieldworkAccount {
  if (!record(value) || value.version !== 1 || value.fixtureId !== fixtureId || !Array.isArray(value.spells)
    || !value.spells.length || value.spells.length > 32 || !Array.isArray(value.marks)) return false;
  let previous = -1;
  const sourceIds = new Set<string>();
  for (const spell of value.spells) {
    if (!record(spell) || !integer(spell.index, previous + 1, 31) || !integer(spell.start, 1, 90)
      || !integer(spell.end, spell.start, 90) || !(spell.subjectId === null || label(spell.subjectId))
      || (spell.area !== undefined && (!isFieldArea(spell.area) || spell.subjectId !== null))
      || !Array.isArray(spell.accounts) || spell.accounts.length > 200) return false;
    for (const account of spell.accounts) {
      if (!validWitness(account, fixtureId, spell.index, spell.start, spell.end) || sourceIds.has(account.id)) return false;
      if (spell.area && account.problemId && openingFieldArea(account.problemId) !== spell.area) return false;
      sourceIds.add(account.id);
    }
    previous = spell.index;
  }
  if (value.recordedForStaff !== undefined && value.recordedForStaff !== true) return false;
  if (value.filedAsRoutine !== undefined && value.filedAsRoutine !== true) return false;
  if (value.readings !== undefined && (!record(value.readings) || Object.entries(value.readings).some(([id,read]) =>
    !(value.marks as unknown[]).includes(id) || !validOfficialReading(read)))) return false;
  return value.marks.length <= sourceIds.size && new Set(value.marks).size === value.marks.length
    && value.marks.every(id => typeof id === "string" && sourceIds.has(id));
}

export function isOfficialFieldworkProgress(value: unknown, fixtureId: string, currentPhase: number): value is OfficialFieldworkProgress {
  return isOfficialFieldworkAccount(value, fixtureId) && value.spells.at(-1)?.index === currentPhase
    && (!("waitingFor" in value) || value.waitingFor === undefined || label(value.waitingFor))
    && (!("nextArea" in value) || value.nextArea === undefined || (isFieldArea(value.nextArea) && "nextSubjectId" in value && value.nextSubjectId === null))
    && "nextSubjectId" in value && (value.nextSubjectId === null || label(value.nextSubjectId));
}

export function validOfficialReading(value:unknown):value is OfficialScoutReading {
  return record(value) && ["interesting","promising","concerning","needs_more_data"].includes(String(value.reaction))
    && typeof value.note === "string" && value.note.length <= 600
    && typeof value.nextTest === "string" && value.nextTest.length <= 240;
}


/** Public sheet facts accompany an otherwise valid report and do not count as new scouting evidence. */
export function filedPublicSheetContext(state: import("../core/types").GameState, playerId: string) {
  const sheets = [...state.playedFixtures.map(id => state.fixtures[id]?.fieldworkAccount), state.activeFixtureWatch?.fieldwork];
  return sheets.flatMap(account => account ? account.spells.flatMap(spell => spell.accounts
    .filter(fact => fact.publicSheet && fact.playerId === playerId && account.marks.includes(fact.id))
    .map(fact => ({factId:fact.id, fixtureId:account.fixtureId, minute:fact.minute, detail:fact.detail}))) : []);
}
