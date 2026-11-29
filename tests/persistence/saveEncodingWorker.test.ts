import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "@/engine/core/types";
import { db, deleteSave, loadGameWithRecovery, migrateSaveRecord, saveGameWithResult } from "@/lib/db";
import { encodeSaveState } from "@/lib/saveEncodingWorkerClient";
import { encodeSaveStateDirect, type SaveEncodingReply } from "@/lib/saveStateEncoding";

function matureCareer(): GameState {
  const record = JSON.parse(readFileSync(new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8"));
  return { ...migrateSaveRecord(record).state, currentSeason: 30 };
}

class WorkerDouble {
  static instances: WorkerDouble[] = [];
  static handle: (worker: WorkerDouble, state: GameState) => void;
  onmessage?: (event: { data: SaveEncodingReply }) => void;
  onmessageerror?: () => void;
  terminate = vi.fn();

  constructor() { WorkerDouble.instances.push(this); }

  postMessage(state: GameState) { WorkerDouble.handle(this, structuredClone(state)); }

  complete = async (state: GameState) => {
    this.onmessage?.({ data: { ok: true, payload: await encodeSaveStateDirect(state) } });
  };
}

function installWorker(handle: typeof WorkerDouble.handle) {
  WorkerDouble.instances = [];
  WorkerDouble.handle = handle;
  vi.stubGlobal("window", {});
  vi.stubGlobal("Worker", WorkerDouble);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("local save encoder", () => {
  it("serializes concurrent worker saves, releases both workers and preserves the direct v5 bytes", async () => {
    const state = matureCareer();
    const expected = await encodeSaveStateDirect(state);
    const paused: (() => Promise<void>)[] = [];
    installWorker((worker, snapshot) => { paused.push(() => worker.complete(snapshot)); });
    const first = encodeSaveState(state);
    const second = encodeSaveState(state);
    await vi.waitFor(() => expect(paused).toHaveLength(1));
    await paused[0]();
    expect(await first).toEqual(expected);
    await vi.waitFor(() => expect(paused).toHaveLength(2));
    expect(WorkerDouble.instances[0].terminate).toHaveBeenCalledOnce();
    await paused[1]();
    expect(await second).toEqual(expected);
    expect(WorkerDouble.instances[1].terminate).toHaveBeenCalledOnce();
  });

  it.each(["constructor", "message", "transport", "timeout"] as const)(
    "completes the same save directly after a %s failure", async failure => {
      const state = matureCareer();
      const expected = await encodeSaveStateDirect(state);
      installWorker(worker => {
        if (failure === "message") worker.onmessageerror?.();
        if (failure === "transport") throw new Error("Worker unavailable");
      });
      if (failure === "constructor") vi.stubGlobal("Worker", class { constructor() { throw new Error("Unavailable"); } });
      if (failure === "timeout") vi.useFakeTimers();
      const saved = encodeSaveState(state);
      if (failure === "timeout") await vi.advanceTimersByTimeAsync(20_001);
      expect(await saved).toEqual(expected);
      if (failure !== "constructor") expect(WorkerDouble.instances[0].terminate).toHaveBeenCalledOnce();
    },
  );

  it("surfaces codec failures, preserves the committed head and accepts a later retry", async () => {
    const state = matureCareer();
    await deleteSave(5);
    await saveGameWithResult(5, "Working career", { ...state, currentWeek: 1 });
    const original = await db.saves.get(5);
    installWorker(worker => worker.onmessage?.({ data: { ok: false, message: "Compression failed" } }));
    await expect(saveGameWithResult(5, "Failed", { ...state, currentWeek: 2 })).rejects.toThrow("Compression failed");
    expect(await db.saves.get(5)).toEqual(original);
    expect(WorkerDouble.instances[0].terminate).toHaveBeenCalledOnce();
    WorkerDouble.handle = (worker, snapshot) => { void worker.complete(snapshot); };
    const next = { ...state, currentWeek: 3 };
    const writing = saveGameWithResult(5, "Recovered", next);
    next.currentWeek = 4;
    await writing;
    expect((await loadGameWithRecovery(5))?.state.currentWeek).toBe(3);
    expect(WorkerDouble.instances[1].terminate).toHaveBeenCalledOnce();
  });
});
