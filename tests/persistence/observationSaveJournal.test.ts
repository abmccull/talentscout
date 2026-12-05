import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "@/engine/core/types";
import {
  db, deleteSave, listSaveArchives, loadGameWithRecovery, migrateSaveRecord, saveCapturedGameplay,
  saveGameWithResult, setPersistenceFaultInjectorForTests,
} from "@/lib/db";
import { prepareGameplaySave, type GameplaySavePreparation } from "@/lib/localSaveCodec";
import { captureObservationWorld, type ObservationSaveSnapshot } from "@/lib/observationSaveSnapshot";

const slot = 4;
const fresh = () => migrateSaveRecord(JSON.parse(readFileSync(new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8"))).state;
const capture = (state: GameState): ObservationSaveSnapshot => ({
  world: captureObservationWorld(state), lastSaved: state.lastSaved, session: JSON.stringify(state.activeObservationSession ?? null),
});
afterEach(async () => {
  vi.unstubAllGlobals();
  setPersistenceFaultInjectorForTests(null);
  await deleteSave(slot);
});

describe("immutable observation journal", () => {
  it("round-trips all world tables and nested notes at click time, retaining same-week history and deduplication", async () => {
    const state = fresh();
    const first = await saveGameWithResult(slot, "Autosave", state);
    state.activeObservationSession = { id: "test", reflectionNotes: ["Marked at 3.05"] } as NonNullable<GameState["activeObservationSession"]>;
    const expected = structuredClone(state), snapshot = capture(state);
    const writing = saveCapturedGameplay(slot, "Autosave", snapshot);
    state.activeObservationSession.reflectionNotes.push("later");
    state.scout.firstName = "Later edit";
    const second = await writing, duplicate = await saveCapturedGameplay(slot, "Autosave", snapshot);
    expect(second.record.storageRevision).toBe(first.record.storageRevision! + 1);
    expect(duplicate).toMatchObject({ wrote: false, record: { storageRevision: second.record.storageRevision } });
    const saved = (await loadGameWithRecovery(slot))!.state;
    expect(saved).toEqual({ ...expected, lastSaved: saved.lastSaved, activeObservationSession: expected.activeObservationSession });
    expect(await listSaveArchives(slot)).toHaveLength(1);
  });

  it("retries preparation against another window's head and archives that exact generation", async () => {
    const state = fresh();
    await saveGameWithResult(slot, "Seed", state);
    const original = (await db.saves.get(slot))!;
    const replacement = { ...original, name: "Other window", headToken: crypto.randomUUID(), storageRevision: 2 };
    let preparations = 0;
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", class {
      onmessage!: (e: { data: unknown }) => void;
      terminate() {}
      postMessage(input: GameplaySavePreparation) {
        void (async () => {
          const result = await prepareGameplaySave(input);
          if (++preparations === 1) await db.saves.put(replacement);
          this.onmessage({ data: { ok: true, result } });
        })();
      }
    });
    const committed = await saveCapturedGameplay(slot, "Next", capture(state));
    expect(preparations).toBe(2);
    expect(committed.record.storageRevision).toBe(3);
    expect((await db.saveArchives.where("slot").equals(slot).first())?.record).toMatchObject({ headToken: replacement.headToken, name: "Other window" });
  });

  it("does not resurrect a head another window deleted during preparation", async () => {
    const state = fresh();
    await saveGameWithResult(slot, "Delete me", state);
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", class {
      onmessage!: (e: { data: unknown }) => void;
      terminate() {}
      postMessage(input: GameplaySavePreparation) {
        void (async () => {
          const result = await prepareGameplaySave(input);
          await db.saves.delete(slot);
          this.onmessage({ data: { ok: true, result } });
        })();
      }
    });
    await expect(saveCapturedGameplay(slot, "Overwrite", capture(state))).rejects.toThrow("deleted while saving");
    expect(await db.saves.get(slot)).toBeUndefined();
  });

  it("keeps a valid head after a journal interruption and preserves successful retry/recovery after worker transport failure", async () => {
    const first = fresh();
    await saveCapturedGameplay(slot, "Autosave", capture(first));
    vi.stubGlobal("window", {});
    vi.stubGlobal("Worker", class { constructor() { throw new Error("unavailable"); } });
    const changed = { ...first, watchlist: [...first.watchlist, "new"], currentWeek: first.currentWeek + 1 };
    const snapshot = capture(changed);
    setPersistenceFaultInjectorForTests(stage => { if (stage === "after-head-before-commit") throw new Error("power loss"); });
    await expect(saveCapturedGameplay(slot, "Autosave", snapshot)).rejects.toThrow("power loss");
    expect((await loadGameWithRecovery(slot))?.state.currentWeek).toBe(first.currentWeek);
    setPersistenceFaultInjectorForTests(null);
    await saveCapturedGameplay(slot, "Autosave", snapshot);
    const row = (await db.saves.get(slot))!;
    await db.saves.update(slot, { compressedState: row.compressedState.slice(0, -4) });
    const recovered = await loadGameWithRecovery(slot);
    expect(recovered?.recovery?.reason).toBe("newest-corrupt");
    expect(recovered?.state.currentWeek).toBe(first.currentWeek);
    await saveCapturedGameplay(slot, "Autosave", snapshot);
    expect((await loadGameWithRecovery(slot))?.state.watchlist).toContain("new");
    expect(await listSaveArchives(slot)).toHaveLength(1);
  });
});
