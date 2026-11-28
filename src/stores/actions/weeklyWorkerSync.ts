import type { GameState } from "@/engine/core/types";
import { canPatchWorkerRecordOrder } from "@/lib/saveStateComparison";
import type {
  WeeklyWorkerInput,
  WeeklyWorkerGameStatePatch,
  WeeklyWorkerWireState,
} from "./weeklyWorkerTypes";

function sourceMatches(base: GameState, input: GameState): boolean {
  return base.seed === input.seed
    && base.currentSeason === input.currentSeason
    && base.currentWeek === input.currentWeek
    && base.scout.id === input.scout.id
    && base.scout.primarySpecialization === input.scout.primarySpecialization;
}

// Large imports and wholesale replacements use the branch directly. Sparse edits
// carry only touched records, even if the rest of the collection has thousands of rows.
const MAX_ENTRY_CHANGES = 128;

function diffEntries<T>(before: Record<string, T>, after: Record<string, T>) {
  if (!canPatchWorkerRecordOrder(before, after)) return null;
  const changed: Record<string, T> = Object.create(null);
  const removed: string[] = [];
  let count = 0;
  for (const key of Object.keys(after)) {
    if (Object.hasOwn(before, key) && before[key] === after[key]) continue;
    if (++count > MAX_ENTRY_CHANGES) return null;
    changed[key] = after[key];
  }
  for (const key of Object.keys(before)) {
    if (Object.hasOwn(after, key)) continue;
    if (++count > MAX_ENTRY_CHANGES) return null;
    removed.push(key);
  }
  return { changed, removed };
}

function diffInbox(before: GameState["inbox"], after: GameState["inbox"]): WeeklyWorkerGameStatePatch["inbox"] {
  const source = new Map(before.map(message => [message.id, message]));
  const next = new Set(after.map(message => message.id));
  if (source.size !== before.length || next.size !== after.length) return;

  const removed = before.filter(message => !next.has(message.id)).map(message => message.id);
  if (removed.length > MAX_ENTRY_CHANGES) return;
  const changed: Record<string, GameState["inbox"][number]> = Object.create(null);
  const inserted: Array<{ index: number; id: string }> = [];
  let count = removed.length;
  let priorIndex = 0;
  for (const [index, message] of after.entries()) {
    if (source.has(message.id)) {
      while (priorIndex < before.length && !next.has(before[priorIndex].id)) priorIndex++;
      // A genuine reorder is unusual. Transfer the branch intact in that case.
      if (before[priorIndex++]?.id !== message.id) return;
    } else {
      inserted.push({ index, id: message.id });
    }
    if (source.get(message.id) !== message) {
      if (++count > MAX_ENTRY_CHANGES) return;
      changed[message.id] = message;
    }
  }
  return { changed, removed, inserted };
}

/** Build the smallest safe synchronization message for a persistent worker. */
export function createWeeklyWorkerWireState(
  base: GameState | null,
  input: WeeklyWorkerInput,
): WeeklyWorkerWireState {
  if (!base || !sourceMatches(base, input.gameState)) {
    return { kind: "replace", input };
  }

  const changedFields: Partial<GameState> = {};
  const patch: WeeklyWorkerGameStatePatch = { changedFields, removedFields: [] };
  for (const key of Object.keys(input.gameState) as Array<keyof GameState>) {
    if (Object.hasOwn(base, key) && Object.is(base[key], input.gameState[key])) continue;
    if (key === "players" || key === "observations" || key === "reports") {
      const before = base[key];
      const after = input.gameState[key];
      if (before && after) {
        const delta = diffEntries<unknown>(before, after);
        if (delta) {
          if (Object.keys(delta.changed).length || delta.removed.length) (patch.entities ??= {})[key] = delta;
          continue;
        }
      }
    }
    if (key === "inbox" && Array.isArray(base.inbox) && Array.isArray(input.gameState.inbox)) {
      const delta = diffInbox(base.inbox, input.gameState.inbox);
      if (delta) {
        if (Object.keys(delta.changed).length || delta.removed.length) patch.inbox = delta;
        continue;
      }
    }
    Object.assign(changedFields, { [key]: input.gameState[key] });
  }
  patch.removedFields = (Object.keys(base) as Array<keyof GameState>)
    .filter((key) => !Object.prototype.hasOwnProperty.call(input.gameState, key));

  return {
    kind: "patch",
    base: {
      seed: base.seed,
      scoutId: base.scout.id,
      season: base.currentSeason,
      week: base.currentWeek,
      mode: base.scout.primarySpecialization,
    },
    gameState: patch,
    weekSimulation: input.weekSimulation,
    currentScreen: input.currentScreen,
    isLoaded: input.isLoaded,
    tutorial: input.tutorial,
  };
}

/** Validate and apply a synchronization message inside the dedicated worker. */
export function materializeWeeklyWorkerWireState(
  cachedState: GameState | null,
  wire: WeeklyWorkerWireState,
): WeeklyWorkerInput {
  if (wire.kind === "replace") return wire.input;
  if (!cachedState) throw new Error("Weekly worker state cache is unavailable.");
  if (
    cachedState.seed !== wire.base.seed
    || cachedState.scout.id !== wire.base.scoutId
    || cachedState.currentSeason !== wire.base.season
    || cachedState.currentWeek !== wire.base.week
    || cachedState.scout.primarySpecialization !== wire.base.mode
  ) {
    throw new Error("Weekly worker state cache does not match the requested source.");
  }

  const gameState = {
    ...cachedState,
    ...wire.gameState.changedFields,
  };
  for (const key of ["players", "observations", "reports"] as const) {
    const delta = wire.gameState.entities?.[key];
    if (!delta) continue;
    const entries = { ...cachedState[key], ...delta.changed };
    for (const id of delta.removed) delete entries[id];
    Object.assign(gameState, { [key]: entries });
  }
  if (wire.gameState.inbox) {
    const { changed, removed, inserted } = wire.gameState.inbox;
    const removedIds = new Set(removed);
    const retained = cachedState.inbox.filter(message => !removedIds.has(message.id))
      .map(message => Object.hasOwn(changed, message.id) ? changed[message.id] : message);
    // Indices refer to the final array, so replay additions in ascending order.
    for (const { index, id } of inserted) retained.splice(index, 0, changed[id]);
    gameState.inbox = retained;
  }
  for (const key of wire.gameState.removedFields) {
    delete (gameState as Partial<GameState>)[key];
  }
  return {
    gameState,
    weekSimulation: wire.weekSimulation,
    currentScreen: wire.currentScreen,
    isLoaded: wire.isLoaded,
    tutorial: wire.tutorial,
  };
}
