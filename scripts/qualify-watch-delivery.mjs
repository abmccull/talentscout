import { chromium, expect, _electron as electron } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { once } from "node:events";
import path from "node:path";
import os from "node:os";
import { parseArgs } from "node:util";
import { openWatch, nextPassage, readDisplayedClip, bookFloodlitAcademy } from "./lib/observation-watch-career.mjs";

const { values } = parseArgs({ options: {
  dir: { type: "string", default: "out" }, output: { type: "string", default: "artifacts/release/generated/watch-delivery" },
  device: { type: "string", default: "desktop" }, port: { type: "string", default: "3498" },
  runs: { type: "string", default: "3" }, passages: { type: "string", default: "75" },
  headless: { type: "boolean", default: false },
  "native-shell": { type: "boolean", default: false },
} });
const runs = Number(values.runs), passages = Number(values.passages);
if (![runs, passages].every(n => Number.isInteger(n) && n > 0) || !["desktop", "deck"].includes(values.device)) {
  throw Error("Choose desktop or deck, and positive integer run and passage counts");
}
const deck = values.device === "deck";
const model = await readFile("/sys/class/dmi/id/product_name", "utf8").catch(() => "");
const vendor = await readFile("/sys/class/dmi/id/sys_vendor", "utf8").catch(() => "");
if (deck && (!/Valve/i.test(vendor) || !/Jupiter|Galileo|Steam Deck/i.test(model))) {
  throw Error("Handheld qualification requires running this command on the physical Steam Deck");
}
const viewport = deck ? { width: 1280, height: 800 } : { width: 1920, height: 1080 };
const actual = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const dir = path.resolve(values.dir);
execFileSync(process.execPath, ["scripts/assert-shipping-provenance.mjs", "--expected=" + actual, "--dir=" + path.join(dir, "_next")]);
const origin = "http://127.0.0.1:" + values.port;
const nativeShell = values["native-shell"];
if (nativeShell && values.headless) throw Error("Native qualification requires its visible game window");
const server = nativeShell ? null : spawn(process.execPath, ["scripts/serve-static.mjs", "--dir", dir, "--port", values.port],
  { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
const output = path.resolve(values.output);
const records = [];
const errors = [];
const limits = { fps: deck ? 40 : 60, p95: deck ? 27.5 : 18.5, max: 50 };

function distribution(intervals) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const at = percentile => sorted[Math.ceil(sorted.length * percentile) - 1];
  const time = sorted.reduce((sum, dt) => sum + dt, 0);
  return { frames: intervals.length, fps: 1000 * intervals.length / time, p50: at(0.5), p95: at(0.95),
    p99: at(0.99), max: at(1), stallsOver50: intervals.filter(dt => dt > 50).length };
}

async function measure(pitch, switchView, newPhase) {
  const slider = pitch.getByRole("slider", { name: "Passage frame" });
  const pause = pitch.getByRole("button", { name: "Pause passage", exact: true });
  const canvas = pitch.getByTestId("touchline-film-canvas");
  await expect(canvas).toHaveAttribute("data-render-state", "ready", { timeout: 30000 });
  // The first rendered picture starts autoplay asynchronously. Rewind only after
  // that transition completes, so it cannot overtake the measurement's Play action.
  if (newPhase) {
    // An already completed natural watch is also settled (e.g. a slower native
    // fullscreen transition). No future Pause button will appear in that case.
    await expect.poll(async () => await pause.isVisible() ||
      await pitch.getByRole("button", { name: "Replay passage", exact: true }).isVisible(),
    { timeout: 15000 }).toBe(true);
  }
  if (await pause.isVisible()) await pause.click();
  await slider.press("Home");
  await expect(pitch.getByRole("button", { name: "Play passage", exact: true })).toBeVisible();
  await expect(pitch.locator("[data-film-seconds]").first()).toHaveAttribute("data-film-seconds", "0");
  return canvas.evaluate(async (node, switchView) => {
    const pitch = node.closest("[data-testid=observation-pitch]");
    const film = node.closest("[data-film-seconds]");
    const gl = node.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    const adapter = gl.getParameter(extension ? extension.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    const undo = [];
    let submitted = false;
    let drawTarget = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    const bindFramebuffer = gl.bindFramebuffer;
    gl.bindFramebuffer = function(target, buffer) {
      if (target === gl.FRAMEBUFFER || target === gl.DRAW_FRAMEBUFFER) drawTarget = buffer;
      return bindFramebuffer.call(this, target, buffer);
    };
    undo.push(() => { gl.bindFramebuffer = bindFramebuffer; });
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const original = gl[name];
      gl[name] = function(...args) { if (drawTarget === null) submitted = true; return original.apply(this, args); };
      undo.push(() => { gl[name] = original; });
    }
    const times = [], switches = [];
    const size = [node.width, node.height];
    const display = { inner: [innerWidth, innerHeight], screen: [screen.width, screen.height],
      outer: [outerWidth, outerHeight], focused: document.hasFocus() };
    const start = performance.now();
    const longFrames = [];
    function recordLongFrames(entries) {
      for (const entry of entries) {
        if (entry.startTime < start) continue;
        longFrames.push({ type: entry.entryType, at: entry.startTime - start, ms: entry.duration,
          blockedMs: entry.blockingDuration, scriptMs: entry.scripts?.reduce((sum, script) => sum + script.duration, 0) });
      }
    }
    const performanceObserver = new PerformanceObserver(list => recordLongFrames(list.getEntries()));
    const entryTypes = PerformanceObserver.supportedEntryTypes.filter(type => ["longtask", "long-animation-frame"].includes(type));
    if (entryTypes.length) performanceObserver.observe({ entryTypes });
    try {
      pitch.querySelector('button[aria-label="Play passage"]').click();
      return await new Promise((resolve, reject) => {
        function frame(time) {
          const seconds = Number(film.dataset.filmSeconds);
          if (document.visibilityState !== "visible" || !document.hasFocus()) return reject(Error("Page lost foreground"));
          if (time - start > 15000) return reject(Error("Passage clock stalled at " + seconds));
          if (submitted && time >= start) times.push(time);
          submitted = false;
          if (switchView && seconds >= 2 && !switches.length) {
            pitch.querySelector("[data-observation-pitch-marker]:not([data-unidentified-shirt])").click();
            switches.push(["track", seconds]);
          }
          if (switchView && seconds >= 5 && switches.length === 1) {
            const follow = [...pitch.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") || b.textContent).startsWith("Follow play"));
            if (!follow) return reject(Error("Follow play unavailable"));
            follow.click(); switches.push(["follow", seconds]);
          }
          if (seconds >= 8 && times.length >= 2) {
            recordLongFrames(performanceObserver.takeRecords());
            resolve({ adapter, size, display, longFrames, wallMs: performance.now() - start, switches,
              firstDrawMs: times[0] - start, lastDrawMs: performance.now() - times.at(-1),
              intervals: times.slice(1).map((t, i) => Number((t - times[i]).toFixed(3))) });
          } else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      });
    } finally { performanceObserver.disconnect(); undo.forEach(restore => restore()); }
  }, switchView);
}

async function openCareerWindow(browser, shell) {
  if (!shell) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, reducedMotion: "no-preference" });
    return { page: await context.newPage(), origin, close: () => context.close() };
  }
  const profile = await mkdtemp(path.join(shell, "career-"));
  const nativeEnv = { ...process.env, ELECTRON_DEV: "0", TALENTSCOUT_DISABLE_STEAM: "1", NODE_OPTIONS: "" };
  delete nativeEnv.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: [shell, "--user-data-dir=" + profile, "--force-device-scale-factor=1", "--start-fullscreen", "--enable-gpu",
      "--disable-background-networking", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])],
    env: nativeEnv,
  });
  try {
    const page = await app.firstWindow();
    const hardware = await app.evaluate(({ app, BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows()[0];
      w.focus();
      return { versions: process.versions, userData: app.getPath("userData"), display: screen.getDisplayMatching(w.getBounds()),
        gpu: app.getGPUFeatureStatus() };
    });
    if (path.resolve(hardware.userData) !== path.resolve(profile)) throw Error("The native window did not use its disposable profile");
    await page.waitForURL("app://host/play");
    const actual = await page.evaluate(async () => {
      const html = await (await fetch("app://host/play")).arrayBuffer();
      return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",html)), b => b.toString(16).padStart(2,"0")).join("");
    });
    if (actual !== receipt.htmlSha256) throw Error("The native shell loaded a different export");
    const focusDisplay = async () => {
      // The persisted player settings take effect after hydration. Enter native fullscreen
      // after opening the career so its initial window preference cannot undo the change.
      await app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0]; w.setFullScreen(true); w.focus();
      });
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight, document.hasFocus()])).toEqual([viewport.width, viewport.height, true]);
      hardware.gpu = await app.evaluate(({app}) => app.getGPUFeatureStatus());
    };
    return { page, origin: "app://host", hardware, focusDisplay, close: () => app.close() };
  } catch (error) { await app.close(); throw error; }
}

let browser, shell;

const receipt = { commit: actual, device: values.device, model: model.trim(), viewport, limits,
  frameMeasurement: "Focused animation frames containing a draw to the visible WebGL framebuffer", runtime: nativeShell ? "Electron production shell / unpacked export" : "Chromium", headed: !values.headless, focusCheckedEveryFrame: true,
  htmlSha256: createHash("sha256").update(await readFile(path.join(dir, "play.html"))).digest("hex"), records, errors };
await mkdir(output, { recursive: true });
try {
  if (nativeShell) {
    shell = await mkdtemp(path.join(os.tmpdir(), "talentscout-watch-delivery-"));
    await cp("electron", path.join(shell, "electron"), { recursive:true });
    await writeFile(path.join(shell, "package.json"), JSON.stringify({ name:"talentscout-watch-qualification", version:"1.0.0", main:"electron/main.js" }));
    await symlink(dir, path.join(shell, "out"), process.platform === "win32" ? "junction" : "dir");
  } else {
    await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("Local server exited"); })]);
    browser = await chromium.launch({ channel:"chromium", headless:values.headless, args:["--start-fullscreen","--enable-gpu", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });
  }
  for (let run = 0; run < runs; run++) {
    for (let group = 0; group * 15 < passages; group++) {
      const window = await openCareerWindow(browser, shell);
      try {
        const { page } = window;
        await page.bringToFront();
        page.on("pageerror", error => errors.push(error.message));
        if (window.hardware) receipt.nativeHardware ??= window.hardware;
        const scenario = ["red-willow", "east-field", "irwell-academy"][(group + run) % 3];
        const pitch = await openWatch(page, window.origin, scenario === "irwell-academy" ? "irwell-fixture-605" : scenario);
        if (scenario === "irwell-academy") await bookFloodlitAcademy(page, pitch);
        await window.focusDisplay?.();
        let clip;
        // Five viewings per phase. Both the career and its IndexedDB are fresh on the next ground.
        for (let j = 0; j < 15 && group * 15 + j < passages; j++) {
          if (j && j % 5 === 0) await nextPassage(page, pitch);
          if (j % 5 === 0) {
            clip = await readDisplayedClip(pitch);
            if (clip.v !== 3) throw Error("Expected an internally recorded V3 passage");
          }
          const i = group * 15 + j;
          const measurement = await measure(pitch, i % 2 === 1, j % 5 === 0);
          const frameTimes = [measurement.firstDrawMs, ...measurement.intervals, measurement.lastDrawMs];
          if (nativeShell && (measurement.display.inner[0] !== viewport.width || measurement.display.inner[1] !== viewport.height)) throw Error("Native display dimensions differ from the qualification target: "+JSON.stringify(measurement.display));
          if (scenario === "irwell-academy" && (clip.actors.length !== 22 || clip.ground.light !== "floodlights")) throw Error("Expected the populated floodlit academy pitch");
          if (/swiftshader|llvmpipe|software rasterizer/i.test(measurement.adapter)) throw Error("Hardware rendering unavailable: "+measurement.adapter);
          const stats = distribution(frameTimes);
          stats.frames = measurement.intervals.length + 1;
          stats.fps = 1000 * stats.frames / measurement.wallMs;
          const passed = stats.fps >= limits.fps && stats.p95 <= limits.p95 && stats.max <= limits.max && Math.abs(measurement.wallMs - 8000) <= 80;
          records.push({ run: run + 1, passage: i + 1, scenario, id: clip.id, family: clip.family, light: clip.ground.light, actors: clip.actors.length, ...measurement, ...stats, passed });
          if (!passed) console.log(`Run ${run + 1}, passage ${i + 1} (${scenario}) missed limits: ` +
            JSON.stringify({ fps: stats.fps, p95Ms: stats.p95, maxMs: stats.max, clockMs: measurement.wallMs }));
          if (i % 5 === 4) {
            await writeFile(path.join(output, values.device + ".progress.json"), JSON.stringify({run: run + 1, passages: i + 1, stats}));
            console.log("Run " + (run + 1) + ", completed " + (i + 1) + " of " + passages);
          }
        }
      } finally { await window.close(); }
    }
  }
} catch (error) { errors.push(String(error)); throw error; }
finally {
  receipt.runs = Array.from(new Set(records.map(r => r.run)), run => {
    const rows = records.filter(r => r.run === run);
    const frames = rows.reduce((total, r) => total + r.frames, 0);
    const wallMs = rows.reduce((total, r) => total + r.wallMs, 0);
    return { run, passages: rows.length, liveSeconds: rows.length * 8,
      ...distribution(rows.flatMap(r => [r.firstDrawMs, ...r.intervals, r.lastDrawMs])), frames, fps: 1000 * frames / wallMs,
      failedPassages: rows.filter(r => !r.passed).length, maxClockErrorMs: Math.max(...rows.map(r => Math.abs(r.wallMs - 8000))) };
  });
  receipt.qualified = !values.headless && runs === 3 && passages >= 75 && records.length === runs * passages && !errors.length &&
    records.every(r => r.passed) && receipt.runs.every(run => records.some(r => r.run === run.run && r.light === "floodlights" && r.actors === 22 && r.switches.length === 2));
  await writeFile(path.join(output, values.device + ".json"), JSON.stringify(receipt));
  await browser?.close(); server?.kill();
  if (shell) {
    const checked = await realpath(shell), parent = await realpath(os.tmpdir());
    if (path.dirname(checked) === parent && path.basename(checked).startsWith("talentscout-watch-delivery-")) {
      // Unlink the export junction first. The release candidate deliberately lives outside this disposable tree.
      await unlink(path.join(checked, "out")).catch(error => { if (error.code !== "ENOENT") throw error; });
      await rm(checked, { recursive:true, force:true, maxRetries:3 });
    }
  }
}
if (!receipt.qualified) process.exitCode = 1;
