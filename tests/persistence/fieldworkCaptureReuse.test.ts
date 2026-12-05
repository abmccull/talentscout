import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GameState } from "@/engine/core/types";
import type { ObservationSaveSnapshot } from "@/lib/observationSaveSnapshot";
import { captureObservationWorld, captureWatchTransition, readObservationSnapshot } from "@/lib/observationSaveSnapshot";
import { flushGameplayAutosave, queueGameplayAutosave, resetGameplayAutosaveWatermark } from "@/stores/actions/persistGameplayAutosave";

const { save, fallback } = vi.hoisted(() => ({
  save: vi.fn(async (_snapshot: ObservationSaveSnapshot) => undefined),
  fallback: vi.fn(async () => undefined),
}));
vi.mock("@/lib/activeSaveProvider", () => ({ getActiveSaveProvider: async () => ({ saveCapturedGameplay: save }) }));
vi.mock("@/lib/saveProvider", () => ({ persistGameState: fallback }));

beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); resetGameplayAutosaveWatermark(); });
afterEach(() => { resetGameplayAutosaveWatermark(); vi.useRealTimers(); });
const set = vi.fn();

function world() {
  // A tracked serialization of a large, unchanged table makes an accidental full capture observable.
  const largeRow = { id: "untouched" };
  const serialize = vi.fn(() => ({ id: largeRow.id }));
  Object.defineProperty(largeRow, "toJSON", { value: serialize });
  const state = { lastSaved: 1, seed: "frozen-fieldwork", players: { untouched: largeRow },
    observations: {}, activeObservationSession: { id: "visit", fieldAccount: {}, eyeTestMarks: [] } } as unknown as GameState;
  return { state, serialize };
}

const drain = async () => { await vi.advanceTimersByTimeAsync(401); await vi.dynamicImportSettled(); };
const latest = () => save.mock.calls.at(-1)![0];

it("freezes multiple witnessed spells and marks with one full world capture, including a known visit exit", async () => {
  const { state, serialize } = world();
  queueGameplayAutosave(state, set);
  await drain();
  const entry = latest();
  const progress = { version: 1 as const, visits: [{ sourceId: "east pitch", problems: [{ problemId: "scan", subjectIds: ["shirt-8"] }] }] };
  const next = { ...state, fieldworkExposureHistory: progress, playerPortraits: { version: 1, reservations: {} } } as unknown as GameState;
  queueGameplayAutosave(next, set, state);
  await drain();
  const spell = latest();
  const marked = { ...next, activeObservationSession: { ...next.activeObservationSession!,
    eyeTestMarks: [{ id: "first", contextual: true, note: "blocked sightline" }] } } as unknown as GameState;
  queueGameplayAutosave(marked, set, next);
  await drain();
  const mark = latest();
  const exit = { ...marked, activeObservationSession: null, players: { ...marked.players },
    observations: { note: { observer: "local scout", notes: ["number eight checked"] } } } as unknown as GameState;
  queueGameplayAutosave(exit, set, marked);
  const expectedExit = JSON.parse(JSON.stringify({ ...exit, players: { untouched: { id: "untouched" } } }));
  progress.visits[0].problems[0].subjectIds.push("later mutation");
  marked.activeObservationSession!.eyeTestMarks![0].note = "later mutation";
  await drain();
  expect(save).toHaveBeenCalledTimes(4);
  expect(serialize).toHaveBeenCalledTimes(1);
  expect(latest().world).toBe(entry.world);
  expect((await readObservationSnapshot(entry)).fieldworkExposureHistory).toBeUndefined();
  const atSpell = await readObservationSnapshot(spell);
  expect(atSpell.fieldworkExposureHistory!.visits[0].problems[0].subjectIds).toEqual(["shirt-8"]);
  expect(atSpell.playerPortraits).toEqual(next.playerPortraits);
  expect((await readObservationSnapshot(mark)).activeObservationSession!.eyeTestMarks![0].note).toBe("blocked sightline");
  expect(await readObservationSnapshot(latest())).toStrictEqual({ ...expectedExit, lastSaved: latest().lastSaved });
  expect(fallback).not.toHaveBeenCalled();
});

it("keeps the official watch, marked notebook rows and the recorded fixture together through rapid changes", async () => {
  const { state, serialize } = world();
  const entry = { ...state, activeObservationSession: null, activeFixtureWatch: {
    fixtureId: "derby", currentPhase: 0, fieldwork: { marks: [], spells: [] }, focusSelections: [] },
    fixtures: { derby: { id: "derby" } } } as unknown as GameState;
  queueGameplayAutosave(entry, set);
  await drain();
  const started = latest();
  const phase = { ...entry, activeFixtureWatch: { ...entry.activeFixtureWatch!, currentPhase: 1 } };
  queueGameplayAutosave(phase, set, entry);
  const note = { id: "source/8", notes: ["Scout saw eight hold the line"] };
  const marked = { ...phase, observations: { [note.id]: note }, activeFixtureWatch: { ...phase.activeFixtureWatch,
    fieldwork: { ...phase.activeFixtureWatch.fieldwork!, marks: ["source/8"] } } } as unknown as GameState;
  queueGameplayAutosave(marked, set, phase);
  await drain();
  expect(save).toHaveBeenCalledTimes(2);
  const checkpoint = latest();
  expect(checkpoint.world).toBe(started.world);
  expect(await readObservationSnapshot(checkpoint)).toMatchObject({ activeFixtureWatch: { currentPhase: 1,
    fieldwork: { marks: ["source/8"] } }, observations: { "source/8": { notes: ["Scout saw eight hold the line"] } } });
  const exit = { ...marked, activeFixtureWatch: undefined, playedFixtures: ["derby"],
    fixtures: { derby: { id: "derby", homeGoals: 2 } } } as unknown as GameState;
  queueGameplayAutosave(exit, set, marked);
  note.notes[0] = "later";
  await drain();
  expect(serialize).toHaveBeenCalledTimes(1);
  expect((await readObservationSnapshot(latest())).activeFixtureWatch).toBeUndefined();
  expect((await readObservationSnapshot(latest())).fixtures.derby.homeGoals).toBe(2);
  expect((await readObservationSnapshot(latest())).observations[note.id].notes).toEqual(["Scout saw eight hold the line"]);
});

it("recaptures a different parent, general world edits, and explicit quit from a pending watch", async () => {
  const { state, serialize } = world();
  queueGameplayAutosave(state, set);
  const mismatch = { ...state, seed: "other career" };
  queueGameplayAutosave(mismatch, set, { ...state });
  const changed = { ...mismatch, seed: "reseeded" };
  queueGameplayAutosave(changed, set, mismatch);
  changed.players.untouched.id = "edited before explicit quit";
  await flushGameplayAutosave(changed, set);
  expect(serialize).toHaveBeenCalledTimes(4);
  expect(save).toHaveBeenCalledTimes(1);
  expect((await readObservationSnapshot(latest())).seed).toBe("reseeded");
  expect((await readObservationSnapshot(latest())).players.untouched.id).toBe("edited before explicit quit");
  expect(fallback).not.toHaveBeenCalled();
});

it("captures a restored visit once at load and reuses it on the first decision", async () => {
  const { state, serialize } = world();
  expect(resetGameplayAutosaveWatermark(state)).toBe(false);
  expect(serialize).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  const next = { ...state, activeObservationSession: { ...state.activeObservationSession!, currentPhaseIndex: 1 } };
  queueGameplayAutosave(next, set, state);
  await drain();
  expect(serialize).toHaveBeenCalledTimes(1);
  expect((await readObservationSnapshot(latest())).activeObservationSession?.currentPhaseIndex).toBe(1);
});

it("bounds repeated changes of one marked row and preserves deletion and reinsertion order", async () => {
  const initial = world().state;
  let state = { ...initial, observations: { eight: { id: "8" }, nine: { id: "9" } } } as unknown as GameState;
  let capture: Pick<ObservationSaveSnapshot, "world" | "edits"> = { world: captureObservationWorld(state) };
  const edit = (observations: unknown) => {
    const next = { ...state, observations } as GameState;
    capture = captureWatchTransition(state, next, capture, false);
    state = next;
  };
  const snapshot = () => ({ ...capture, lastSaved: 1, session: "null" });
  for (let i = 0; i < 32; i++) edit({ ...state.observations, eight: { id: "8", note: i } });
  expect(capture.edits).toHaveLength(1);
  const earlier = snapshot();
  edit({ nine: state.observations.nine });
  edit({ ...state.observations, ten: { id: "10" } });
  edit({ ...state.observations, eight: { id: "8", note: "new" } });
  expect(capture.edits).toHaveLength(3);
  const restored = (await readObservationSnapshot(snapshot())).observations;
  expect(Object.keys(restored)).toEqual(["nine", "ten", "eight"]);
  expect(restored.eight).toEqual({ id: "8", note: "new" });
  expect((await readObservationSnapshot(earlier)).observations.eight).toEqual({ id: "8", note: 31 });
  edit(undefined);
  edit({ seven: { id: "7" } });
  edit({ ...state.observations, six: { id: "6" } });
  expect(capture.edits).toHaveLength(2);
  expect((await readObservationSnapshot(snapshot())).observations).toEqual({ seven: { id: "7" }, six: { id: "6" } });
  edit({ six: state.observations.six, seven: state.observations.seven });
  expect(Object.keys((await readObservationSnapshot(snapshot())).observations)).toEqual(["six", "seven"]);
});
