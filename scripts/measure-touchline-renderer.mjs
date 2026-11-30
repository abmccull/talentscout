import { chromium, expect } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  dir: { type: "string", default: "out" },
  output: { type: "string", default: "artifacts/release/generated/touchline" },
  port: { type: "string", default: "3487" },
} });
const origin = "http://127.0.0.1:" + values.port;
const output = path.resolve(values.output);
await mkdir(output, { recursive: true });
const receipt = {
  commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  treeClean: execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim() === "",
  htmlSha256: createHash("sha256").update(await readFile(path.join(values.dir, "play.html"))).digest("hex"),
  measuredAt: new Date().toISOString(), profiles: [],
};

async function openWatch(page) {
  await page.goto(origin + "/play");
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Morgan");
  await page.locator("#scout-last-name").fill("Reed");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Take the call", exact: true }).click();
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
        if (drew && time >= start + 500) frames.push(time);
        drew = false;
        if (time < start + 4000) { requestAnimationFrame(tick); return; }
        restore.forEach(callback => callback());
        const intervals = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
        const elapsed = frames.at(-1) - frames[0];
        resolve({ adapter, frames: frames.length, elapsed, fps: elapsed > 0 ? 1000 * (frames.length - 1) / elapsed : 0,
          p95Ms: intervals[Math.floor(intervals.length * 0.95)] ?? null, width: node.width, height: node.height });
      }
      requestAnimationFrame(tick);
    });
  });
}

/** Capture the same frames presented by the application, after the benchmark has finished. */
async function recordPassage(pitch, canvas, destination) {
  const timeline = pitch.getByRole("slider", { name: "Passage frame" });
  await timeline.focus();
  await timeline.press("End");
  const footage = canvas.evaluate(node => {
    const stream = node.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp9", videoBitsPerSecond: 3200000 });
    return new Promise((resolve, reject) => {
      const chunks = [];
      recorder.addEventListener("dataavailable", event => chunks.push(event.data));
      recorder.addEventListener("error", event => reject(event.error));
      recorder.addEventListener("stop", async () => {
        stream.getTracks().forEach(track => track.stop());
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(new Blob(chunks, { type: "video/webm" }));
      });
      recorder.start(500);
      setTimeout(() => recorder.stop(), 8350);
    });
  });
  await pitch.getByRole("button", { name: "Replay passage", exact: true }).click();
  await writeFile(destination, Buffer.from(await footage, "base64"));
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
      const canvas = pitch.getByTestId("touchline-film-canvas");
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuRate });
      await pitch.getByRole("button", { name: "Play passage", exact: true }).click();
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
      if (profile.name === "desktop") await recordPassage(pitch, canvas, path.join(output, "opening-passage.webm"));
      const bridge = await page.evaluate(() => typeof window.__GAME_STORE__);
      const passed = measurement.fps >= profile.target * 0.98 && exceptions.length === 0 && bridge === "undefined";
      receipt.profiles.push({ ...profile, ...measurement, bridge, exceptions, blockedExternalHosts: [...new Set(external)], passed });
      console.log(profile.name, measurement.fps.toFixed(1) + " fps", measurement.adapter);
    } finally { await context.close(); }
  }
  if (!receipt.profiles.every(row => row.passed)) process.exitCode = 1;
} finally {
  await writeFile(path.join(output, "renderer-performance.json"), JSON.stringify(receipt, null, 2) + "\n");
  if (browser) await browser.close();
  server.kill();
}
