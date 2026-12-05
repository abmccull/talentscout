import type { GameState } from "@/engine/core/types";

/** Blobs are immutable and cross the worker boundary without cloning the game world again. */
export interface ObservationSaveSnapshot {
  world: Blob;
  session: string;
  lastSaved: number;
  edits?: ReadonlyArray<FrozenEdit>;
}

type WorldKey = keyof GameState;
type FrozenEdit = readonly [field: WorldKey, row: string | null, json: string | null];
type WorldCapture = Pick<ObservationSaveSnapshot, "world" | "edits">;

const visitFields = new Set<WorldKey>(["activeFixtureWatch", "fieldworkExposureHistory", "playerPortraits", "observations"]);
const exitFields = new Set<WorldKey>(["players", "unsignedYouth", "contactIntel", "scout", "gutFeelings", "reflectionJournal",
  "fieldVisitRosters", "completedInteractiveSessions", "veteranPrologue", "openingCase", "discoveryRecords", "inbox",
  "playedFixtures", "fixtures", "matchRatings", "anomalyFlags", "followUpQuestions"]);
const rowTables = new Set<WorldKey>(["players", "unsignedYouth", "contactIntel", "observations", "reflectionJournal",
  "fieldVisitRosters", "fixtures", "matchRatings", "followUpQuestions"]);

export function captureObservationWorld(state: GameState): Blob {
  return new Blob([JSON.stringify({ ...state, activeObservationSession: null })], { type: "application/json" });
}

function rowTable(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/** Applying row edits retains surviving rows in order and appends new ones. */
function preservesRowOrder(prior: Record<string, unknown>, next: Record<string, unknown>): boolean {
  const keys = Object.keys(next);
  let index = 0;
  for (const key of Object.keys(prior)) if (Object.hasOwn(next, key) && key !== keys[index++]) return false;
  for (const key of keys) if (!Object.hasOwn(prior, key) && key !== keys[index++]) return false;
  return true;
}

function setRowEdit(edits: FrozenEdit[], field: WorldKey, row: string, json: string | null): void {
  const index = edits.findLastIndex(edit => edit[0] === field && edit[1] === row);
  if (json === null) {
    for (let i = index; i >= 0; i--) if (edits[i][0] === field && edits[i][1] === row) edits.splice(i, 1);
  } else if (index !== -1 && edits[index][2] !== null) {
    edits[index] = [field, row, json];
    return;
  }
  // Keep a deletion followed by a reinsert in order. Object iteration is used by career history.
  edits.push([field, row, json]);
}

/** Only trusted visit reducers may reuse an exact parent's immutable capture. Other world changes require a fresh base. */
export function captureWatchTransition(before: GameState, after: GameState, base: WorldCapture, exiting: boolean): WorldCapture {
  const fields = new Set([...Object.keys(before), ...Object.keys(after)] as WorldKey[]);
  const changed = [...fields].filter(key => key !== "activeObservationSession" && key !== "lastSaved" && before[key] !== after[key]);
  if (changed.some(key => !visitFields.has(key) && !(exiting && exitFields.has(key)))) {
    return { world: captureObservationWorld(after) };
  }
  if (!changed.length) return base;
  const edits = [...base.edits ?? []];
  for (const key of changed) {
    const prior: unknown = before[key], next: unknown = after[key];
    if (rowTables.has(key) && rowTable(prior) && rowTable(next) && preservesRowOrder(prior, next)) {
      for (const id of new Set([...Object.keys(prior), ...Object.keys(next)])) {
        if (prior[id] !== next[id] || Object.hasOwn(prior, id) !== Object.hasOwn(next, id)) {
          setRowEdit(edits, key, id, Object.hasOwn(next, id) ? JSON.stringify(next[id]) ?? null : null);
        }
      }
    } else {
      // A replacement supersedes earlier versions of this field; queued snapshots still own their original arrays.
      for (let i = edits.length - 1; i >= 0; i--) if (edits[i][0] === key) edits.splice(i, 1);
      edits.push([key, null, JSON.stringify(next) ?? null]);
    }
  }
  return { world: base.world, edits };
}

export async function readObservationSnapshot(snapshot: ObservationSaveSnapshot): Promise<GameState> {
  const state: GameState = JSON.parse(await snapshot.world.text());
  for (const [key, row, json] of snapshot.edits ?? []) {
    const target: unknown = row === null ? state : state[key];
    if (!rowTable(target)) throw new Error("Invalid captured fieldwork table");
    const name = row ?? key;
    if (json === null) delete target[name];
    else Object.defineProperty(target, name, { value: JSON.parse(json), enumerable: true, writable: true, configurable: true });
  }
  state.activeObservationSession = JSON.parse(snapshot.session);
  state.lastSaved = snapshot.lastSaved;
  return state;
}
