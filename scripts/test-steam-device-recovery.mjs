import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import driver from "../electron/steam-cloud.js";

// Two independent Chromium processes use real on-disk IndexedDB. Each gets an
// isolated local view of Steam files; delivery is controlled explicitly below.
const session = mkdtempSync(join(tmpdir(), "talentscout-steam-devices-"));
const contexts = new Set();
const server = await createServer({
  configFile: false, cacheDir: join(session, "vite"), resolve: { alias: { "@": resolve("src") } },
  define: { "process.env": "{}" }, logLevel: "error",
  server: { host: "127.0.0.1", hmr: false, port: 0, watch: null },
  plugins: [{ name: "local-test-page",
    transform(source, id) {
      // Serve the same Electron modules as ES modules in the two browser test profiles.
      if (/\/electron\/save-(?:rating-codec|career-tables)\.js$/.test(id.replaceAll("\\", "/"))) {
        return source
          .replace(/const (\{[^}]+\}) = require\("\.\/save-career-tables"\);/, 'import $1 from "./save-career-tables.js";')
          .replace("module.exports = {", "export {");
      }
    },
    configureServer(instance) {
    instance.middlewares.use("/device", (_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end("<!doctype html><title>Steam device recovery</title>");
    });
  } }],
});
function device(name) {
  const files = new Map();
  const cloud = {
    listFiles: () => [...files].map(([name, value]) => ({ name, size: BigInt(Buffer.byteLength(value)) })),
    writeFile: (name, value) => { files.set(name, value); return true; },
    readFile: name => files.get(name), deleteFile: name => files.delete(name),
  };
  return { name, files, cloud, online: true };
}
async function openDevice(device) {
  const context = await chromium.launchPersistentContext(join(session, device.name), { headless: true });
  contexts.add(context);
  const page = await context.newPage();
  await page.exposeFunction("cloudCall", (method, ...args) => {
    if (!device.online) throw new Error("Device is offline");
    switch (method) {
      case "list": return driver.listRevisions(device.cloud);
      case "load": {
        const bytes = driver.readRevision(device.cloud, Number(args[0]), undefined, args[1] ?? undefined);
        return bytes ? Array.from(bytes) : null;
      }
      case "save": return driver.commitRevision(device.cloud, Number(args[0]), Buffer.from(args[1]), "gzip", args[2]);
      case "delete": return driver.commitRevision(device.cloud, Number(args[0]), null, "utf8", args[1], args[2]);
      default: throw new Error("Unknown test operation");
    }
  });
  await page.addInitScript(() => {
    window.process = { env: {} };
    window.electronAPI = { steam: {
      isAvailable: async () => true, getPlayerName: async () => "Test scout", getCloudAccount: async () => "test-account",
      listCloudSaveMetadata: () => window.cloudCall("list"),
      getCloudSave: async (slot, _encoding, id) => {
        const bytes = await window.cloudCall("load", slot, id);
        return bytes && Uint8Array.from(bytes);
      },
      setCloudSave: (slot, bytes, _encoding, guard) => window.cloudCall("save", slot, Array.from(bytes), guard),
      deleteCloudSave: (slot, guard, time) => window.cloudCall("delete", slot, guard, time),
    } };
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/device`);
  await page.evaluate(async () => {
    const [{ createSaveProvider }, { migrateSaveState, loadGame }, {default: fixture}] = await Promise.all([
      import("/src/lib/saveProvider.ts"), import("/src/lib/db.ts"), import("/tests/fixtures/saves/v5-save-record.json"),
    ]);
    const provider = createSaveProvider();
    window.career = {
      provider, loadGame,
      save: (slot, week) => provider.saveState("slot_" + slot, migrateSaveState({ ...fixture.state, currentWeek: week }), "Scouting career", { waitForCloud: true }),
    };
  });
  return page;
}
async function shutdown(page) {
  const context = page.context();
  await context.close();
  contexts.delete(context);
}
function deliver(source, target) {
  for (const [name, value] of source.files) target.files.set(name, value);
}
try {
  await server.listen();
  const A = device("A"), B = device("B");
  let [a,b] = await Promise.all([openDevice(A), openDevice(B)]);
  await a.evaluate(async () => { for (const slot of [1,2,3]) await window.career.save(slot,2); });
  deliver(A,B);
  await b.evaluate(async () => {
    for (const slot of [1,2,3]) await window.career.provider.loadFromSource("slot_" + slot, "steam");
  });
  await Promise.all([
    a.evaluate(async () => {
      await window.career.save(1,3);
      await window.career.provider.delete("slot_2");
    }),
    b.evaluate(async () => { for (const slot of [1,2,3]) await window.career.save(slot,9); }),
  ]);
  A.online = false;
  await a.evaluate(() => window.career.provider.delete("slot_3"));
  await Promise.all([shutdown(a),shutdown(b)]);
  A.online = true;
  deliver(A,B); deliver(B,A);
  assert.equal(driver.listRevisions(A.cloud).filter(row => row.requiresReview).length, 4);
  [a,b] = await Promise.all([openDevice(A),openDevice(B)]);
  await a.evaluate(async () => {
    const p = window.career.provider;
    await p.retryPendingSync();
    const first = await p.checkConflict("slot_1");
    if (first?.reviewedSteamHeads.length !== 2) throw new Error("Simultaneous career edits were hidden on restart");
    await p.resolveConflict("slot_1", "local", first);
    const second = await p.checkConflict("slot_2");
    const deleted = second.local.deleted ? "local" : "steam";
    await p.resolveBranchChoice("slot_2", deleted, second);
    const third = await p.checkConflict("slot_3");
    if (!third?.local.deleted || !third.cloud.preview.includes("9")) throw new Error("Offline deletion lost its competing save");
    await p.resolveBranchChoice("slot_3", "steam", third);
  });
  await Promise.all([shutdown(a),shutdown(b)]);
  deliver(A,B);
  a = await openDevice(A);
  const result = await a.evaluate(async () => {
    const p = window.career.provider;
    return { weeks: await Promise.all([1,2,3].map(async slot => (await window.career.loadGame(slot))?.currentWeek ?? null)),
      archivedWeeks: await Promise.all([1,2].map(async slot => (await p.listRecoveryCopies("slot_" + slot)).filter(row => row.kind === "conflict-loser").map(row => row.week))),
      status: await p.getSyncStatus(), conflicts: await Promise.all([1,2,3].map(slot => p.checkConflict("slot_" + slot))) };
  });
  assert.deepEqual(result.weeks, [3,null,9]);
  assert.deepEqual(result.archivedWeeks, [[9],[9]]);
  assert.deepEqual(result.conflicts, [null,null,null]);
  assert.equal(result.status.failedCount + result.status.pendingCount, 0);
  console.log(JSON.stringify({ independentChromiumDevices: 2, coldReopens: 3, ...result }));
} finally {
  await Promise.all([...contexts].map(context => context.close()));
  await server.close();
  assert.equal(dirname(resolve(session)), resolve(tmpdir()));
  assert(basename(session).startsWith("talentscout-steam-devices-"));
  rmSync(session, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
}
