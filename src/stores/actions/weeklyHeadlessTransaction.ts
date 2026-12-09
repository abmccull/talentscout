import { areEquivalentWorkerValues, canPatchWorkerRecordOrder } from "@/lib/saveStateComparison";
import type { TutorialState } from "@/stores/tutorialStore";
import { observeWeeklySimulationTelemetry } from "@/engine/core/weeklySimulationPipeline";
import type { GameStoreState } from "../gameStoreTypes";
import { createProgressionActions } from "./progressionActions";
import { createMatchActions } from "./matchActions";
import type { GetState, SetState } from "./types";
import {
  createWeeklyActions,
  type WeeklyActionRuntime,
} from "./weeklyActions";
import type {
  WeeklyHeadlessCommit,
  WeeklyTransactionStorePatch,
  WeeklyTutorialCommand,
  WeeklyWorkerCommit,
  WeeklyWorkerInput,
  WeeklyArrayDelta,
  WeeklyRecordDelta,
  WeeklyValueDelta,
} from "./weeklyWorkerTypes";

const WEEKLY_PATCH_KEYS = [
  "gameState",
  "isLoaded",
  "currentScreen",
  "lastWeekSummary",
  "careerDismissal",
  "scenarioProgress",
  "scenarioOutcome",
  "scenarioOutcomeScenarioId",
  "pendingCelebration",
] as const satisfies readonly (keyof WeeklyTransactionStorePatch)[];

function createHeadlessTutorialState(
  input: WeeklyWorkerInput["tutorial"],
  commands: WeeklyTutorialCommand[],
): TutorialState {
  const state = {
    completedSequences: new Set(input.completedSequences),
    visitedScreens: new Set(input.visitedScreens),
    dismissedHints: new Set(input.dismissedHints),
    discoveredFeatures: new Set(input.discoveredFeatures),
    completeMilestone: (id: Parameters<TutorialState["completeMilestone"]>[0]) => {
      commands.push({ type: "completeMilestone", id });
    },
    startSequence: (id: Parameters<TutorialState["startSequence"]>[0]) => {
      commands.push({ type: "startSequence", id });
    },
    queueSequence: (id: Parameters<TutorialState["queueSequence"]>[0]) => {
      commands.push({ type: "queueSequence", id });
    },
    showHint: (hint: Parameters<TutorialState["showHint"]>[0]) => {
      commands.push({ type: "showHint", hint });
    },
    recordFeatureDiscovery: (feature: string) => {
      commands.push({ type: "recordFeatureDiscovery", feature });
    },
  };
  return state as unknown as TutorialState;
}

/** Execute the canonical transaction against an isolated, persistence-free store. */
export function runHeadlessWeeklyTransaction(
  input: WeeklyWorkerInput,
): WeeklyHeadlessCommit {
  const tutorialCommands: WeeklyTutorialCommand[] = [];
  const patch: WeeklyTransactionStorePatch = {};
  let simulationPhases: WeeklyHeadlessCommit["simulationPhases"];
  const stopObserving = observeWeeklySimulationTelemetry((telemetry) => {
    simulationPhases = telemetry.phases.map(({ phase, elapsedMs }) => ({
      phase,
      elapsedMs,
    }));
  });

  let store = {
    gameState: input.gameState,
    weekSimulation: input.weekSimulation,
    currentScreen: input.currentScreen,
    isLoaded: input.isLoaded,
  } as unknown as GameStoreState;

  const get: GetState = () => store;
  const set: SetState = (partial) => {
    const resolved = typeof partial === "function" ? partial(store) : partial;
    store = { ...store, ...resolved };
    for (const key of WEEKLY_PATCH_KEYS) {
      if (Object.prototype.hasOwnProperty.call(resolved, key)) {
        Object.assign(patch, { [key]: resolved[key] });
      }
    }
  };

  const runtime: WeeklyActionRuntime = {
    persistenceEnabled: false,
    getTutorialState: () => createHeadlessTutorialState(input.tutorial, tutorialCommands),
  };
  const progressionActions = createProgressionActions(get, set);
  const weeklyActions = createWeeklyActions(get, set, runtime);
  store = {
    ...store,
    ...progressionActions,
    ...weeklyActions,
    ...createMatchActions(get, set, false),
    getPendingMatches: () => [],
  };

  try {
    weeklyActions.advanceWeek();
  } finally {
    stopObserving();
  }
  if (!Object.prototype.hasOwnProperty.call(patch, "gameState")) {
    throw new Error("Headless weekly transaction completed without a state commit.");
  }

  return {
    patch,
    tutorialCommands,
    ...(simulationPhases ? { simulationPhases } : {}),
  };
}

function estimateResponseBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function createRecordDelta(
  source: Record<string, unknown>,
  next: Record<string, unknown>,
  depth: number,
): WeeklyRecordDelta {
  const changedEntries: Record<string, WeeklyValueDelta> = Object.create(null);
  for (const key of Object.keys(next)) {
    const delta = Object.hasOwn(source, key)
      ? createValueDelta(source[key], next[key], depth + 1)
      : { kind: "replace" as const, value: next[key] };
    if (delta) changedEntries[key] = delta;
  }
  const removedEntries = Object.keys(source)
    .filter((key) => !Object.prototype.hasOwnProperty.call(next, key));
  return { changedEntries, removedEntries };
}

function createArrayDelta(
  source: unknown[],
  next: unknown[],
): WeeklyArrayDelta {
  const changedEntries: Record<string, WeeklyValueDelta> = Object.create(null);
  for (let index = 0; index < next.length; index += 1) {
    if (!areEquivalentWorkerValues(source[index], next[index])) {
      changedEntries[index] = { kind: "replace", value: next[index] };
    }
  }
  return { nextLength: next.length, changedEntries };
}

/**
 * Entity records benefit from one nested field-level delta (for example a
 * player changing only form and recent ratings). Deeper recursion made the
 * old compactor repeatedly stringify the same growing histories, so nested
 * objects below this boundary are compared once and replaced atomically.
 */
const MAX_WEEKLY_DELTA_DEPTH = 2;

function createArrayWindowDelta(
  source: unknown[],
  next: unknown[],
): WeeklyValueDelta | null {
  // Rolling histories are deliberately small. Bounding this optimization
  // avoids quadratic overlap searches on large presentation arrays.
  if (source.length > 32 || next.length > 32) return null;
  const maximumOverlap = Math.min(source.length, next.length);
  for (let overlap = maximumOverlap; overlap > 0; overlap -= 1) {
    const sourceStart = source.length - overlap;
    let matches = true;
    for (let index = 0; index < overlap; index += 1) {
      if (!areEquivalentWorkerValues(source[sourceStart + index], next[index])) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    const dropFirst = sourceStart;
    const append = next.slice(overlap);
    if (dropFirst === 0 && append.length === 0) return null;
    const delta: WeeklyValueDelta = {
      kind: "array-window",
      dropFirst,
      append,
    };
    return overlap >= 2 || (overlap === 1 && isPlainRecord(source[sourceStart])) ? delta : null;
  }
  return null;
}

// Many transfer obligations advance the same few counters each week. Sending
// the complete terms and participant identities for every row dominated the
// transfer size on a real season-30 save. Keep row order and own-key semantics.
function diffLedgerRows(source: unknown[], next: unknown[]): WeeklyValueDelta | null {
  if (source.length !== next.length) return null;
  const rows: Array<[number, Record<string, unknown>]> = [];
  for (let i = 0; i < next.length; i++) {
    const before = source[i];
    const after = next[i];
    if (before === after) continue;
    if (!isPlainRecord(before) || !isPlainRecord(after) || before.id !== after.id) return null;
    const keys = Object.keys(after);
    const previousKeys = Object.keys(before);
    if (keys.length !== previousKeys.length) return null;
    const fields: Record<string, unknown> = Object.create(null);
    let count = 0;
    for (let j = 0; j < keys.length; j++) {
      const key = keys[j];
      if (key !== previousKeys[j]) return null;
      if (areEquivalentWorkerValues(before[key], after[key])) continue;
      fields[key] = after[key];
      count++;
    }
    if (count * 2 > keys.length) return null;
    if (count) rows.push([i, fields]);
  }
  return { kind: "row-fields", rows };
}

function createValueDelta(
  source: unknown,
  next: unknown,
  depth = 0,
): WeeklyValueDelta | null {
  if (Object.is(source, next)) return null;
  if (Array.isArray(source) && Array.isArray(next)) {
    const windowDelta = createArrayWindowDelta(source, next);
    if (windowDelta) return windowDelta;
    // Mature clubs and players keep long ledgers. At the entity boundary only
    // changed rows need crossing; the rows themselves remain atomic.
    if (depth >= MAX_WEEKLY_DELTA_DEPTH && next.length >= 8) {
      const rows = diffLedgerRows(source, next);
      if (rows?.kind === "row-fields") return rows.rows.length ? rows : null;
      const delta = createArrayDelta(source, next);
      const count = Object.keys(delta.changedEntries).length;
      if (!count && source.length === next.length) return null;
      return count < next.length / 2 ? { kind: "array", delta } : { kind: "replace", value: next };
    }
  }
  if (depth >= MAX_WEEKLY_DELTA_DEPTH) {
    return areEquivalentWorkerValues(source, next)
      ? null
      : { kind: "replace", value: next };
  }
  if (Array.isArray(source) && Array.isArray(next)) {
    const delta = createArrayDelta(source, next);
    if (
      source.length === next.length
      && Object.keys(delta.changedEntries).length === 0
    ) return null;
    const nested: WeeklyValueDelta = { kind: "array", delta };
    if (Object.keys(delta.changedEntries).length < next.length) {
      return nested;
    }
  } else if (isPlainRecord(source) && isPlainRecord(next)) {
    if (!canPatchWorkerRecordOrder(source, next)) return { kind: "replace", value: next };
    const delta = createRecordDelta(source, next, depth);
    if (
      Object.keys(delta.changedEntries).length === 0
      && delta.removedEntries.length === 0
    ) return null;
    const nested: WeeklyValueDelta = { kind: "record", delta };
    const changes = Object.values(delta.changedEntries);
    if (changes.length + delta.removedEntries.length < Object.keys(next).length
      || changes.some(change => change.kind !== "replace")) {
      return nested;
    }
  }
  return { kind: "replace", value: next };
}

function materializeValueDelta(source: unknown, delta: WeeklyValueDelta): unknown {
  if (delta.kind === "replace") return delta.value;
  if (delta.kind === "row-fields") {
    if (!Array.isArray(source)) throw new Error("Cannot materialize a row delta on a non-array.");
    const next = source.slice();
    for (const [i, changes] of delta.rows) {
      if (!isPlainRecord(source[i])) throw new Error("Ledger row is missing from the source state.");
      next[i] = { ...source[i], ...changes };
    }
    return next;
  }
  if (delta.kind === "array-window") {
    if (!Array.isArray(source)) throw new Error("Cannot materialize array-window delta.");
    return [...source.slice(delta.dropFirst), ...delta.append];
  }
  if (delta.kind === "record") {
    if (!isPlainRecord(source)) throw new Error("Cannot materialize nested record delta.");
    const next = { ...source };
    for (const [key, entryDelta] of Object.entries(delta.delta.changedEntries)) {
      Object.defineProperty(next, key, { value: materializeValueDelta(source[key], entryDelta), enumerable: true, configurable: true, writable: true });
    }
    for (const key of delta.delta.removedEntries) delete next[key];
    return next;
  }
  if (!Array.isArray(source)) throw new Error("Cannot materialize nested array delta.");
  const next: unknown[] = source.slice(0, delta.delta.nextLength);
  next.length = delta.delta.nextLength;
  for (const [index, entryDelta] of Object.entries(delta.delta.changedEntries)) {
    next[Number(index)] = materializeValueDelta(source[Number(index)], entryDelta);
  }
  return next;
}

/** Convert a full isolated-store result into a shallow immutable state delta. */
export function compactWeeklyWorkerCommit(
  sourceState: WeeklyWorkerInput["gameState"],
  commit: WeeklyHeadlessCommit,
  computeMs: number,
  collectPayloadMetrics = false,
): WeeklyWorkerCommit {
  const { gameState: nextState, ...patch } = commit.patch;
  if (nextState === undefined) {
    throw new Error("Weekly transaction cannot be compacted without a game-state commit.");
  }

  let gameState: WeeklyWorkerCommit["gameState"];
  let changedFieldCount: number;
  let changedEntryCount = 0;
  const payloadHotspots: NonNullable<
    WeeklyWorkerCommit["metrics"]["payloadHotspots"]
  > = [];
  if (nextState === null) {
    gameState = { kind: "replace", state: null };
    changedFieldCount = 1;
    changedEntryCount = 1;
  } else {
    const changedFields: Partial<typeof nextState> = {};
    const recordDeltas: Partial<Record<keyof typeof nextState, WeeklyRecordDelta>> = {};
    const arrayDeltas: Partial<Record<keyof typeof nextState, WeeklyArrayDelta>> = {};
    const nextKeys = Object.keys(nextState) as Array<keyof typeof nextState>;
    for (const key of nextKeys) {
      const sourceValue = sourceState[key];
      const nextValue = nextState[key];
      if (Object.hasOwn(sourceState, key) && Object.is(sourceValue, nextValue)) continue;

      if (Array.isArray(sourceValue) && Array.isArray(nextValue)) {
        const valueDelta = createValueDelta(sourceValue, nextValue);
        if (!valueDelta) continue;
        if (valueDelta?.kind === "array") {
          const delta = valueDelta.delta;
          Object.assign(arrayDeltas, { [key]: delta });
          changedEntryCount += Object.keys(delta.changedEntries).length;
          if (collectPayloadMetrics) payloadHotspots.push({
            field: String(key),
            strategy: "array-delta",
            bytes: estimateResponseBytes(delta),
          });
          continue;
        }
      }

      if (isPlainRecord(sourceValue) && isPlainRecord(nextValue)) {
        const valueDelta = createValueDelta(sourceValue, nextValue);
        if (!valueDelta) continue;
        const delta = valueDelta?.kind === "record" ? valueDelta.delta : null;
        if (!delta) {
          Object.assign(changedFields, { [key]: nextValue });
          changedEntryCount += 1;
          if (collectPayloadMetrics) payloadHotspots.push({
            field: String(key),
            strategy: "replace",
            bytes: estimateResponseBytes(nextValue),
          });
          continue;
        }
        const deltaEntryCount = Object.keys(delta.changedEntries).length
          + delta.removedEntries.length;
        Object.assign(recordDeltas, { [key]: delta });
        changedEntryCount += deltaEntryCount;
        if (collectPayloadMetrics) payloadHotspots.push({
          field: String(key),
          strategy: "record-delta",
          bytes: estimateResponseBytes(delta),
        });
        continue;
      }

      Object.assign(changedFields, { [key]: nextValue });
      changedEntryCount += 1;
      if (collectPayloadMetrics) payloadHotspots.push({
        field: String(key),
        strategy: "replace",
        bytes: estimateResponseBytes(nextValue),
      });
    }
    const removedFields = (Object.keys(sourceState) as Array<keyof typeof sourceState>)
      .filter((key) => !Object.prototype.hasOwnProperty.call(nextState, key));
    if (collectPayloadMetrics) payloadHotspots.push(...removedFields.map((key) => ({
      field: String(key),
      strategy: "remove" as const,
      bytes: 0,
    })));
    payloadHotspots.sort((left, right) => right.bytes - left.bytes);
    payloadHotspots.splice(8);

    gameState = {
      kind: "delta",
      changedFields,
      recordDeltas,
      arrayDeltas,
      removedFields,
    };
    changedFieldCount = Object.keys(changedFields).length
      + Object.keys(recordDeltas).length
      + Object.keys(arrayDeltas).length
      + removedFields.length;
    changedEntryCount += removedFields.length;

  }

  const compact = {
    patch,
    gameState,
    tutorialCommands: commit.tutorialCommands,
    metrics: {
      computeMs: Math.max(0, computeMs),
      changedFieldCount,
      changedEntryCount,
      totalFieldCount: Object.keys(sourceState).length,
      responseBytes: 0,
      ...(commit.simulationPhases ? { phaseTimings: commit.simulationPhases } : {}),
      ...(payloadHotspots.length > 0 ? { payloadHotspots } : {}),
    },
  } satisfies WeeklyWorkerCommit;
  if (collectPayloadMetrics) compact.metrics.responseBytes = estimateResponseBytes(compact);
  return compact;
}

/** Reconstruct the authoritative next state only after source identity validation. */
export function materializeWeeklyWorkerCommit(
  sourceState: WeeklyWorkerInput["gameState"],
  commit: WeeklyWorkerCommit,
): WeeklyHeadlessCommit {
  let gameState: WeeklyTransactionStorePatch["gameState"];
  if (commit.gameState.kind === "replace") {
    gameState = commit.gameState.state;
  } else {
    const materialized = {
      ...sourceState,
      ...commit.gameState.changedFields,
    };
    for (const [rawKey, delta] of Object.entries(commit.gameState.recordDeltas)) {
      const key = rawKey as keyof typeof materialized;
      const sourceRecord: unknown = sourceState[key];
      if (!isPlainRecord(sourceRecord) || !delta) {
        throw new Error(`Cannot materialize record delta for ${rawKey}.`);
      }
      const nextRecord: Record<string, unknown> = { ...sourceRecord };
      for (const [entryKey, entryDelta] of Object.entries(delta.changedEntries)) {
        Object.defineProperty(nextRecord, entryKey, { value: materializeValueDelta(sourceRecord[entryKey], entryDelta), enumerable: true, configurable: true, writable: true });
      }
      for (const removedKey of delta.removedEntries) delete nextRecord[removedKey];
      Object.assign(materialized, { [key]: nextRecord });
    }
    for (const [rawKey, delta] of Object.entries(commit.gameState.arrayDeltas)) {
      const key = rawKey as keyof typeof materialized;
      const sourceArray = sourceState[key];
      if (!Array.isArray(sourceArray) || !delta) {
        throw new Error(`Cannot materialize array delta for ${rawKey}.`);
      }
      const nextArray: unknown[] = sourceArray.slice(0, delta.nextLength);
      nextArray.length = delta.nextLength;
      for (const [index, entryDelta] of Object.entries(delta.changedEntries)) {
        nextArray[Number(index)] = materializeValueDelta(
          sourceArray[Number(index)],
          entryDelta,
        );
      }
      Object.assign(materialized, { [key]: nextArray });
    }
    for (const key of commit.gameState.removedFields) {
      delete (materialized as Partial<typeof materialized>)[key];
    }
    gameState = materialized;
  }
  return {
    patch: { ...commit.patch, gameState },
    tutorialCommands: commit.tutorialCommands,
  };
}
