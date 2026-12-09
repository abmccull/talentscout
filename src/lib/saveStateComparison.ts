/**
 * Semantic equality for persisted game snapshots.
 *
 * `lastSaved` is a presentation timestamp written after a successful save. It
 * must never manufacture a new journal generation when the actual game world
 * has not changed. Everything else is compared structurally so a checkpoint
 * and an immediately-following autosave can safely collapse to one revision.
 */

type ComparableRecord = Record<string, unknown>;

function isRecord(value: unknown): value is ComparableRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function enumerableKeys(value: ComparableRecord, ignoreLastSaved: boolean, keepUndefined: boolean): string[] {
  if (keepUndefined && !ignoreLastSaved) return Object.keys(value);
  return Object.keys(value)
    .filter((key) => (ignoreLastSaved ? key !== "lastSaved" : true))
    // JSON persistence drops undefined object properties. Treating them as
    // absent preserves the historical wire contract while avoiding a needless
    // rewrite after moving callers to the structured boundary.
    .filter((key) => keepUndefined || value[key] !== undefined);
}

function valuesEquivalent(
  left: unknown,
  right: unknown,
  ignoreRootLastSaved: boolean,
  seen: WeakMap<object, object | WeakSet<object>>,
  keepUndefined = false,
): boolean {
  // JSON writes signed zero as zero. Structured worker messages preserve the sign.
  if (Object.is(left, right) || (!keepUndefined && left === 0 && right === 0)) return true;
  if (left === null || right === null) return false;
  if (typeof left !== "object" || typeof right !== "object") return false;

  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date
      && right instanceof Date
      && left.getTime() === right.getTime();
  }

  const previousRight = seen.get(left);
  if (previousRight === right) return true;
  if (previousRight instanceof WeakSet) {
    if (previousRight.has(right)) return true;
    previousRight.add(right);
  } else {
    // JSON represents shared tables and equal independent copies identically.
    // Remember additional pairs only when their reference topology differs.
    seen.set(left, previousRight ? new WeakSet([previousRight, right]) : right);
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    for (let index = 0; index < left.length; index++) {
      if (keepUndefined && (index in left) !== (index in right)) return false;
      if (!valuesEquivalent(left[index], right[index], false, seen, keepUndefined)) return false;
    }
    return true;
  }

  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = enumerableKeys(left, ignoreRootLastSaved, keepUndefined);
  const rightKeys = enumerableKeys(right, ignoreRootLastSaved, keepUndefined);
  if (leftKeys.length !== rightKeys.length) return false;

  return leftKeys.every((key, index) => (keepUndefined ? key === rightKeys[index] : Object.hasOwn(right, key))
    && valuesEquivalent(left[key], right[key], false, seen, keepUndefined));
}

/** Worker messages use structured clone and retain explicitly undefined fields. */
export function areEquivalentWorkerValues(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  return valuesEquivalent(left, right, false, new WeakMap(), true);
}

/** Existing keys keep their insertion order when an object spread is patched.
 * Some simulation loops iterate that order while consuming a seeded RNG. */
export function canPatchWorkerRecordOrder(before: object, after: object): boolean {
  const retained = Object.keys(before).filter(key => Object.hasOwn(after, key));
  let cursor = 0;
  for (const key of Object.keys(after)) {
    if (cursor === retained.length) break;
    if (key !== retained[cursor++]) return false;
  }
  return true;
}

/** Compare GameState payloads while intentionally excluding only root lastSaved. */
export function areEquivalentSaveStates(left: unknown, right: unknown): boolean {
  return valuesEquivalent(left, right, true, new WeakMap<object, object>());
}

/** Compare small envelope metadata such as player-experience records. */
export function areEquivalentSaveMetadata(left: unknown, right: unknown): boolean {
  return valuesEquivalent(left, right, false, new WeakMap<object, object>());
}
