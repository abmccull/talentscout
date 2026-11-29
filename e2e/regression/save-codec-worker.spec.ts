import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import type { useGameStore } from "../../src/stores/gameStore";
import type { SaveEncodingReply } from "../../src/lib/saveStateEncoding";

type GameWindow = Window & { __GAME_STORE__: typeof useGameStore };

async function matchDigest(page: Page) {
  return page.evaluate(async () => {
    const state = (window as unknown as GameWindow).__GAME_STORE__.getState().gameState!;
    const bytes = new TextEncoder().encode(JSON.stringify([state.seed, state.currentSeason,
      state.currentWeek, state.scout.firstName, state.scout.lastName, state.fixtures, state.matchRatings]));
    return {
      players: Object.keys(state.players).length,
      ratedFixtures: Object.keys(state.matchRatings).length,
      digest: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(","),
    };
  });
}

test("a compiled save worker and the direct fallback persist identical v5 careers", async ({ gamePage, page }, testInfo) => {
  test.setTimeout(120_000);
  await gamePage.goto();
  await gamePage.injectState({ scout: { firstName: "João", lastName: "Núñez" } });
  await gamePage.navigateTo("calendar");
  await gamePage.advanceCanonicalWeek();
  await page.evaluate(() => (window as unknown as GameWindow).__GAME_STORE__.getState().flushGameplaySave());
  const before = await matchDigest(page);
  expect(before.players).toBeGreaterThanOrEqual(512);
  expect(before.ratedFixtures).toBeGreaterThan(0);

  // The provider timestamps both manual saves. Pin wall time while native
  // promises, IDB transactions, animation frames and real workers keep running.
  await page.clock.setFixedTime(new Date("2030-01-03T12:00:00Z"));
  const closed: string[] = [];
  page.on("worker", worker => worker.once("close", () => closed.push(worker.url())));

  const observed = await page.evaluate(async () => {
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    const native = window.Worker;
    const namedWorker = "talentscout-save-encoding";
    const snapshot = store.getState().gameState!;
    const sha = async (bytes: Uint8Array<ArrayBuffer>) =>
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(",");
    let url = "";
    let unavailable = false;
    let blocked = 0;
    let encoded: Promise<string> | undefined;
    let workerMs = 0;
    let fallbackMs = 0;
    window.Worker = new Proxy(native, {
      construct(target, args: ConstructorParameters<typeof Worker>) {
        if (args[1]?.name !== namedWorker) return Reflect.construct(target, args);
        if (unavailable) {
          blocked++;
          throw new DOMException("The test browser has disabled save workers", "SecurityError");
        }
        url = new URL(args[0], location.href).href;
        const worker = new target(...args);
        worker.addEventListener("message", ({ data }: MessageEvent<SaveEncodingReply>) => {
          if (data.ok && data.payload.compressedState instanceof Uint8Array) {
            encoded = sha(data.payload.compressedState);
          }
        });
        return worker;
      },
    });
    try {
      const started = performance.now();
      await store.getState().saveToSlot(1, "Codec worker");
      workerMs = performance.now() - started;
      unavailable = true;
      // Both paths receive the identical game input even if the app's
      // post-save reconciliation has updated lastSaved on the live store.
      store.setState({ gameState: snapshot });
      const fallbackStarted = performance.now();
      await store.getState().saveToSlot(2, "Codec fallback");
      fallbackMs = performance.now() - fallbackStarted;
    } finally {
      window.Worker = native;
    }
    return { url, blocked, workerBytes: await encoded, workerMs, fallbackMs };
  });

  expect(observed.url).toMatch(/\/_next\/static\/.*\.js(?:\?|$)/);
  expect(observed.blocked).toBe(1);
  expect(observed.workerBytes).toBeTruthy();
  await expect.poll(() => closed).toContain(observed.url);

  const rows = await page.evaluate(async () => {
    const open = indexedDB.open("TalentScoutDB");
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await Promise.all([1, 2].map(async slot => {
        const get = database.transaction("saves").objectStore("saves").get(slot);
        const row = await new Promise<{ schemaVersion: number; logicalBytes: number; compressedState: Uint8Array<ArrayBuffer> }>((resolve, reject) => {
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        });
        const gzip = row.compressedState;
        const stream = new Blob([gzip]).stream().pipeThrough(new DecompressionStream("gzip"));
        const logical = await new Response(stream).arrayBuffer();
        const digest = async (bytes: BufferSource) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(",");
        return { schemaVersion: row.schemaVersion, logicalBytes: row.logicalBytes,
          wireBytes: gzip.byteLength, actualLogicalBytes: logical.byteLength,
          ratingFormat: JSON.parse(new TextDecoder().decode(logical)).matchRatings[0],
          gzipDigest: await digest(gzip), logicalDigest: await digest(logical) };
      }));
    } finally { database.close(); }
  });
  expect(rows[0]).toMatchObject({ schemaVersion: 5, ratingFormat: "TSMR1",
    gzipDigest: observed.workerBytes, logicalBytes: rows[0].actualLogicalBytes });
  expect(rows[0].wireBytes).toBeLessThan(rows[0].logicalBytes);
  expect(rows[1]).toEqual(rows[0]);
  await testInfo.attach("native-save-worker", {
    contentType: "application/json",
    body: JSON.stringify({ ...observed, ...before, ...rows[0] }),
  });

  await gamePage.goto();
  await page.evaluate(() => (window as unknown as GameWindow).__GAME_STORE__.getState().loadFromSlot(1));
  expect(await matchDigest(page)).toEqual(before);
  gamePage.expectNoConsoleErrors();
});
