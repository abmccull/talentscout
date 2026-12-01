import { chromium, expect } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { parseArgs } from "node:util";
import { captureTouchlinePassage } from "./lib/capture-touchline-passage.mjs";

const { values } = parseArgs({ options: {
  dir: { type: "string", default: "out" },
  output: { type: "string", default: "artifacts/release/generated/touchline" },
  port: { type: "string", default: "3487" },
  seed: { type: "string", default: "touchline-motion-check" },
} });
const origin = "http://127.0.0.1:" + values.port;
const output = path.resolve(values.output);
await mkdir(output, { recursive: true });
const receipt = {
  commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  treeClean: execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim() === "",
  htmlSha256: createHash("sha256").update(await readFile(path.join(values.dir, "play.html"))).digest("hex"),
  measuredAt: new Date().toISOString(), seed: values.seed, profiles: [],
};

async function openWatch(page) {
  await page.goto(origin + "/play");
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Morgan");
  await page.locator("#scout-last-name").fill("Reed");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  // All devices must draw the same ground, shirts and sideline actors for comparable timings.
  await page.getByRole("button", { name: "Customize scout first", exact: true }).click();
  const seedField = page.getByLabel("World Seed", { exact: true });
  const next = page.getByRole("button", { name: "Continue", exact: true });
  for (let step = 0; step < 5 && !await seedField.isVisible(); step++) await next.click();
  await seedField.fill(values.seed);
  await next.click();
  await page.getByRole("button", { name: "Begin Career", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();
  const pitch = page.getByTestId("observation-pitch");
  await expect(pitch.getByTestId("touchline-film-canvas")).toHaveAttribute("data-render-state", "ready", { timeout: 30000 });
  return pitch;
}

// Count animation frames where this canvas actually submitted geometry. Browser
// RAF cadence alone would also count a blank canvas or a paused match.
async function probeGeometry(canvas) {
  return canvas.evaluate(node => {
    const gl = node.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    const adapter = extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const frames = [];
    let maxSidelineActors = 0;
    let framesWithSidelineActors = 0;
    let drew = false;
    const restore = [];
    for (const method of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const original = gl[method];
      gl[method] = function(...args) { drew = true; return original.apply(this, args); };
      restore.push(() => { gl[method] = original; });
    }
    return new Promise(resolve => {
      let start;
      function tick(time) {
        start ??= time;
        if (drew && time >= start + 500) {
          frames.push(time);
          const visible = Number(node.dataset.sidelineCount) || 0;
          maxSidelineActors = Math.max(maxSidelineActors, visible);
          if (visible > 0) framesWithSidelineActors++;
        }
        drew = false;
        if (time < start + 4000) { requestAnimationFrame(tick); return; }
        restore.forEach(callback => callback());
        const intervals = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
        const elapsed = frames.at(-1) - frames[0];
        resolve({ adapter, frames: frames.length, elapsed, fps: elapsed > 0 ? 1000 * (frames.length - 1) / elapsed : 0,
          p95Ms: intervals[Math.floor(intervals.length * 0.95)] ?? null, canvasWidth: node.width, canvasHeight: node.height,
          maxSidelineActors, framesWithSidelineActors });
      }
      requestAnimationFrame(tick);
    });
  });
}

const server = spawn(process.execPath, ["scripts/serve-static.mjs", "--dir", values.dir, "--port", values.port],
  { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
let browser;
try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(([code]) => { throw Error("Static server exited " + code); })]);
  browser = await chromium.launch({ channel: "chromium", args: ["--enable-gpu", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])] });
  for (const profile of [
    { name: "desktop", width: 1920, height: 1080, cpuRate: 1, target: 60 },
    { name: "laptop-throttled", width: 1280, height: 800, cpuRate: 4, target: 30 },
    { name: "phone-layout", width: 390, height: 844, cpuRate: 1, target: 30 },
  ]) {
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height } });
    try {
      const page = await context.newPage();
      const exceptions = [];
      const external = [];
      page.on("pageerror", error => exceptions.push(error.message));
      await page.route(/^https?:/, route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        external.push(url.hostname);
        return route.abort();
      });
      const pitch = await openWatch(page);
      const clipId = await pitch.locator("[data-clip-id]").first().getAttribute("data-clip-id");
      const canvas = pitch.getByTestId("touchline-film-canvas");
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuRate });
      await pitch.getByRole("slider", { name: "Passage frame" }).press("End");
      await pitch.getByRole("button", { name: "Replay passage", exact: true }).click();
      const measurement = await probeGeometry(canvas);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await pitch.getByRole("slider", { name: "Passage frame" }).focus();
      await page.keyboard.press("Home");
      await page.keyboard.press("ArrowRight");
      await canvas.screenshot({ path: path.join(output, profile.name + "-pitch.png") });
      await pitch.getByRole("group", { name: "Players in view" }).locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])").first().click();
      await pitch.getByRole("button", { name: "Mark this frame", exact: true }).click();
      await expect(pitch.getByRole("status")).toContainText("Mark saved");
      await page.screenshot({ path: path.join(output, profile.name + "-watch.png") });
      if (profile.name === "desktop") await captureTouchlinePassage(pitch, canvas, path.join(output, "opening-passage.webm"));
      const bridge = await page.evaluate(() => typeof window.__GAME_STORE__);
      const passed = measurement.fps >= profile.target * 0.98 && exceptions.length === 0 && bridge === "undefined";
      receipt.profiles.push({ ...profile, clipId, ...measurement, bridge, exceptions, blockedExternalHosts: [...new Set(external)], passed });
      console.log(profile.name, measurement.fps.toFixed(1) + " fps", measurement.adapter);
    } finally { await context.close(); }
  }
  if (!receipt.profiles.every(row => row.passed)) process.exitCode = 1;
} finally {
  await writeFile(path.join(output, "renderer-performance.json"), JSON.stringify(receipt, null, 2) + "\n");
  if (browser) await browser.close();
  server.kill();
}
