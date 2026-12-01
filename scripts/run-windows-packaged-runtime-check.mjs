#!/usr/bin/env node

/**
 * Safe, non-interactive supporting verification for the unpacked Windows
 * Electron runtime. This is intentionally not the complete release matrix:
 * installer elevation, clean-account behavior, physical power interruption,
 * live Steam Cloud conflicts, and other operating systems still need their
 * declared manual/package journeys.
 *
 * The script launches only package copies built by this repository, places all
 * Chromium state below artifacts/release, and removes transient profiles after
 * producing compact JSON evidence.
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import {
  access,
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { constants as fsConstants, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { captureTouchlinePassage } from "./lib/capture-touchline-passage.mjs";
import { touchlineTextures } from "./packaged-runtime-boundary.mjs";

const ROOT = process.cwd();
const DIST_DIR = path.resolve(ROOT, "dist");
const APP_DIR = path.resolve(DIST_DIR, "win-unpacked");
const APP_EXE = path.resolve(APP_DIR, "TalentScout.exe");
const APP_ASAR = path.resolve(APP_DIR, "resources", "app.asar");
const INSTALLER = path.resolve(DIST_DIR, "TalentScout-Setup-1.0.0.exe");
const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const keepProfile = args.has("--keep-profile");
const strict = args.has("--strict") || process.env.npm_config_strict === "true";
const installJourney = args.has("--install-journey")
  || process.env.WINDOWS_INSTALL_JOURNEY === "true"
  || process.env.npm_config_install_journey === "true";
const manifestArgument = rawArgs.find((argument) => argument.startsWith("--manifest="));
const manifestPath = path.resolve(
  ROOT,
  manifestArgument?.slice("--manifest=".length)
    ?? "artifacts/release/candidate-package-manifest.json",
);

function runGit(argsList) {
  const result = spawnSync("git", argsList, {
    cwd: ROOT,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || `git ${argsList.join(" ")} failed`);
  }
  return result.stdout.trim();
}

function normalizeRelative(filePath) {
  return path.relative(ROOT, filePath).replaceAll(path.sep, "/");
}

function isPathInside(parentPath, childPath) {
  const relative = path.relative(path.resolve(parentPath), path.resolve(childPath));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

async function safeRemoveTransient(parentPath, childPath) {
  if (!isPathInside(parentPath, childPath)) {
    throw new Error(`Refusing to remove path outside evidence directory: ${childPath}`);
  }
  const basename = path.basename(childPath);
  if (
    basename !== "runtime-profile"
    && basename !== "runtime-package-no-steam"
    && basename !== "runtime-installed-app"
    && basename !== "runtime-profile-installed"
  ) {
    throw new Error(`Refusing to remove unexpected transient path: ${childPath}`);
  }
  await rm(childPath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

async function inspectManifestBinding(head, installerArtifact) {
  try {
    const document = JSON.parse(await readFile(manifestPath, "utf8"));
    const windowsEntry = Array.isArray(document.packages)
      ? document.packages.find((entry) => entry?.kind === "windows-installer")
      : null;
    const failures = [];
    if (document.schemaVersion !== 2) failures.push("manifest schemaVersion is not 2");
    if (String(document.candidateCommitSha ?? "").toLowerCase() !== head.toLowerCase()) {
      failures.push("manifest candidate SHA does not match HEAD");
    }
    if (!windowsEntry) {
      failures.push("manifest has no windows-installer entry");
    } else {
      if (String(windowsEntry.sha256 ?? "").toUpperCase() !== installerArtifact.sha256) {
        failures.push("installer SHA-256 does not match manifest");
      }
      if (windowsEntry.bytes !== installerArtifact.bytes) {
        failures.push("installer byte length does not match manifest");
      }
      if (String(windowsEntry.path ?? "") !== installerArtifact.path) {
        failures.push("installer path does not match manifest");
      }
    }
    return {
      available: true,
      passed: failures.length === 0,
      path: normalizeRelative(manifestPath),
      failures,
      candidateCommitSha: document.candidateCommitSha ?? null,
    };
  } catch (error) {
    return {
      available: false,
      passed: false,
      path: normalizeRelative(manifestPath),
      failures: [error instanceof Error ? error.message : String(error)],
      candidateCommitSha: null,
    };
  }
}

function inspectAuthenticode(filePath) {
  const escapedPath = filePath.replaceAll("'", "''");
  const command = [
    `$signature = Get-AuthenticodeSignature -LiteralPath '${escapedPath}'`,
    "$subject = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { $null }",
    "$timestamp = if ($signature.TimeStamperCertificate) { $signature.TimeStamperCertificate.Subject } else { $null }",
    "[PSCustomObject]@{ Status = $signature.Status.ToString(); StatusMessage = $signature.StatusMessage; SignerSubject = $subject; TimestampSubject = $timestamp } | ConvertTo-Json -Compress",
  ].join("; ");
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", command],
    { encoding: "utf8", windowsHide: true, timeout: 30_000 },
  );
  if (result.status !== 0) {
    return {
      status: "Unverified",
      error: result.stderr?.trim() || `PowerShell exited ${result.status}`,
    };
  }
  try {
    return JSON.parse(result.stdout.trim());
  } catch {
    return { status: "Unverified", error: "Authenticode output was not valid JSON" };
  }
}

function isAdministrator() {
  const command = [
    "$identity = [Security.Principal.WindowsIdentity]::GetCurrent()",
    "$principal = [Security.Principal.WindowsPrincipal]::new($identity)",
    "$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
  ].join("; ");
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", command],
    { encoding: "utf8", windowsHide: true, timeout: 30_000 },
  );
  return result.status === 0 && result.stdout.trim().toLowerCase() === "true";
}

async function sha256File(filePath) {
  const data = await readFile(filePath);
  return createHash("sha256").update(data).digest("hex").toUpperCase();
}

async function artifactMetadata(kind, filePath) {
  const details = await stat(filePath);
  return {
    kind,
    path: normalizeRelative(filePath),
    bytes: details.size,
    sha256: await sha256File(filePath),
  };
}

async function assertRequiredFiles() {
  for (const filePath of [APP_EXE, APP_ASAR, INSTALLER]) {
    await access(filePath, fsConstants.R_OK);
  }
}

async function freeTcpPort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolvePromise);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : null;
  await new Promise((resolvePromise) => server.close(resolvePromise));
  if (!port) throw new Error("Could not allocate a local DevTools port");
  return port;
}

function appendCapped(current, chunk, maxLength = 96_000) {
  const combined = current + String(chunk);
  return combined.length <= maxLength ? combined : combined.slice(-maxLength);
}

async function terminateProcessTree(pid) {
  if (!pid) return;
  const result = spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
    encoding: "utf8",
    windowsHide: true,
  });
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  if (result.status !== 0 && !/not found|no running instance|not running/i.test(output)) {
    throw new Error(`Failed to terminate isolated TalentScout process tree: ${output.trim()}`);
  }
}

async function waitForProcessExit(child, timeoutMs = 12_000) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolvePromise) => {
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolvePromise(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolvePromise(true);
    };
    child.once("exit", onExit);
  });
}

async function connectToPackagedApp({ executable, profileDirectory, entryPath = null, sdkFilesRemoved = false }) {
  const port = await freeTcpPort();
  const launchArgs = [
    ...(entryPath ? [entryPath] : []),
    `--user-data-dir=${profileDirectory}`,
    `--remote-debugging-port=${port}`,
    "--proxy-server=http://127.0.0.1:9",
    "--proxy-bypass-list=<-loopback>",
    "--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE 127.0.0.1",
    "--disable-background-networking",
    "--no-first-run",
  ];
  const child = spawn(executable, launchArgs, {
    cwd: path.dirname(executable),
    env: {
      ...process.env,
      ELECTRON_DEV: "0",
      TALENTSCOUT_DISABLE_STEAM: sdkFilesRemoved ? undefined : "1",
      ELECTRON_RUN_AS_NODE: undefined,
      NODE_OPTIONS: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  try {
    return await attachPackagedApp(child, port, launchArgs);
  } catch (error) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      await terminateProcessTree(child.pid);
    }
    throw error;
  }
}

async function attachPackagedApp(child, port, launchArgs) {
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk) => {
    stdout = appendCapped(stdout, chunk);
  });
  child.stderr?.on("data", (chunk) => {
    stderr = appendCapped(stderr, chunk);
  });

  let browser = null;
  const deadline = Date.now() + 35_000;
  while (!browser && Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Packaged app exited before DevTools connected (${child.exitCode})`);
    }
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 200));
    }
  }
  if (!browser) {
    throw new Error("Timed out connecting to the packaged Chromium runtime");
  }

  const context = browser.contexts()[0];
  if (!context) throw new Error("Packaged app did not expose a browser context");
  let page = context.pages()[0];
  if (!page) page = await context.waitForEvent("page", { timeout: 10_000 });

  const rendererConsoleErrors = [];
  const rendererPageErrors = [];
  const failedRequests = [];
  page.on("console", (message) => {
    if (message.type() === "error") rendererConsoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => rendererPageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    const url = request.url();
    if (!url.startsWith("app://")) {
      failedRequests.push({ url, error: request.failure()?.errorText ?? "unknown" });
    }
  });

  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
  await page.waitForURL(/^app:\/\/host\/play/, { timeout: 30_000 });

  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
    connectionType: "none",
  });
  // Browser networking controls do not disable the native Steam SDK. A fresh
  // isolated profile may proceed only when Steam cannot write externally.
  const steam = await steamUnavailableProbe(page);
  if (!steam.bridgePresent || steam.available !== false) {
    throw new Error("Offline runtime verification requires an unavailable Steam bridge before creating or loading a career");
  }

  async function closeGracefully() {
    try {
      if (!page.isClosed()) await page.close({ runBeforeUnload: true });
    } catch {
      // The window may have already closed while Electron was quitting.
    }
    try {
      await browser.close();
    } catch {
      // The remote browser disappears when the Electron main process exits.
    }
    const exited = await waitForProcessExit(child);
    if (!exited) await terminateProcessTree(child.pid);
    return {
      exitedWithoutForce: exited,
      exitCode: child.exitCode,
      signalCode: child.signalCode,
      stdout,
      stderr,
    };
  }

  return {
    browser,
    context,
    page,
    cdp,
    child,
    launchArgs,
    diagnostics: {
      rendererConsoleErrors,
      rendererPageErrors,
      failedRequests,
      get stdout() { return stdout; },
      get stderr() { return stderr; },
    },
    closeGracefully,
  };
}

async function skipSplash(page) {
  const skip = page.getByRole("button", { name: "Skip intro" });
  if (await skip.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await skip.click();
  }
  await page.getByTestId("main-menu-actions").waitFor({ timeout: 30_000 });
}

async function requireCheckedRadio(radio, label) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (await radio.isChecked()) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  throw new Error(`${label} was not selected within five seconds`);
}

async function createOfflineCareer(page, openingScreenshot) {
  await skipSplash(page);
  await page.getByRole("button", { name: "Start Youth Scout Career" }).click();
  await page.locator("#scout-first-name").fill("Offline");
  await page.locator("#scout-last-name").fill("Verifier");
  await page.getByText("Field Investigator", { exact: true }).click();
  if (openingScreenshot) {
    // Pin the public opening so an actual visible reaction can be compared between builds.
    await page.getByRole("button", { name: "Customize scout first", exact: true }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("World Seed", { exact: true }).fill("touchline-motion-check");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Begin Career", exact: true }).click();
  } else {
    await page.getByRole("button", { name: "Take the call", exact: true }).click();
  }
  await page.getByRole("button", { name: "Watch the match", exact: true }).click({ timeout: 60_000 });
  const pitch = page.getByTestId("observation-pitch");
  const scene = pitch.getByTestId("touchline-film-canvas");
  await scene.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => ["ready", "unavailable"].includes(document.querySelector("[data-testid='touchline-film-canvas']")?.getAttribute("data-render-state")), undefined, { timeout: 30000 });
  const [model, sidelineModel] = await Promise.all(["footballer-v1", "sideline-v1"].map(name => page.evaluate(async modelName => {
    const response = await fetch(`app://host/models/touchline/${modelName}.glb`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const header = new DataView(bytes.buffer);
    const document = header.byteLength >= 20 && header.getUint32(16, true) === 0x4e4f534a
      ? JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + header.getUint32(12, true))))
      : {};
    const capturedClips = (document.animations ?? [])
      .filter(animation => animation.extras?.sourceFps > 0 && animation.extras.sourceFrames?.length === 2
        && animation.channels.some(channel => channel.target.path === "rotation"
          && document.accessors[animation.samplers[channel.sampler].input].count > 2))
      .map(animation => animation.name);
    return {
      status: response.status, mime: response.headers.get("content-type"), bytes: bytes.length,
      magic: String.fromCharCode(...bytes.slice(0, 4)),
      sha256: Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join(""),
      capturedClips,
    };
  }, name)));
  const renderState = await scene.getAttribute("data-render-state");
  let playback;
  if (openingScreenshot) {
    await pitch.screenshot({ path: openingScreenshot });
    if (renderState === "ready") {
      playback = await captureTouchlinePassage(pitch, scene, path.join(path.dirname(openingScreenshot), "offline-opening-motion.webm"));
    }
  }
  await pitch.locator("[data-observation-pitch-marker]:not([data-unidentified-shirt])").first().click();
  await pitch.getByRole("button", { name: "Next passage landmark" }).click();
  await pitch.getByRole("button", { name: "Interpret this frame" }).click();
  const form = page.getByRole("form", { name: "Record your observation" });
  const action = await form.locator("p").first().innerText();
  await form.getByLabel("What might it show?").selectOption(/has the ball|receives the ball|carries the ball|moves apart from the ball/i.test(action) ? "technicalExecution" : "offBallMovement");
  await form.getByLabel("What would you test next?").fill("Watch against different opponents.");
  await form.getByRole("button", { name: "Save mark" }).click();
  const controls = page.getByTestId("mobile-observation-controls");
  await controls.getByRole("button", { name: "Next phase", exact: true }).click();
  await page.getByRole("button", { name: /^Confirm the first read/ }).click();
  await controls.getByRole("button", { name: "Next phase", exact: true }).click();
  await controls.getByRole("button", { name: "Reflect on the watch", exact: true }).click();
  await page.getByRole("button", { name: "Complete Reflection", exact: true }).click();
  await page.getByRole("button", { name: /Keep the name private/ }).click();
  await page.getByRole("heading", { name: "Write Scouting Report", exact: true }).waitFor();
  const fileTheName = page.getByRole("button", { name: "File the name", exact: true });
  if (await fileTheName.isVisible().catch(() => false)) {
    await fileTheName.click();
  } else {
    for (const [step, group] of [["Evidence", "Saved evidence"], ["Suggests", "What it suggests"], ["Untested", "What remains untested"], ["Next action", "Next test"]]) {
      await page.getByRole("button", { name: new RegExp(`^${step}\\b`) }).click();
      await page.getByRole("group", { name: group, exact: true }).getByRole("radio").first().locator("..").click();
    }
    const recommendation = page.getByRole("group", { name: "Recommended action", exact: true }).getByRole("radio", { name: /^Keep private\b/i });
    await recommendation.locator("..").click();
    await page.getByRole("button", { name: /^Next action\b/ }).click();
    await requireCheckedRadio(recommendation, "Keep private recommendation");
    await page.getByRole("button", { name: /^Confidence\b/ }).click();
    const confidence = page.getByRole("group", { name: "Confidence", exact: true }).getByRole("radio", { name: /^Tentative\b/i });
    await confidence.locator("..").click();
    await requireCheckedRadio(confidence, "Tentative confidence");
    await page.getByRole("button", { name: "File initial assessment", exact: true }).click();
  }
  await page.getByRole("button", { name: "Settings", exact: true }).waitFor({
    timeout: 60_000,
  });
  await page.getByText("Offline Verifier", { exact: true }).waitFor({ timeout: 30_000 });
  return { model, sidelineModel, renderState, playback };
}

async function packagedWeeklyWorkerProbe(page) {
  await page.waitForTimeout(1_000);
  const workerUrls = page.workers().map((worker) => worker.url());
  return {
    active: workerUrls.some((url) => /weekly(?:Simulation|-simulation)/i.test(url)),
    workerUrls,
  };
}

// Read the release textures through the same offline origin as the displayed pitch.
// Decode as well as hash them so a missing file or an HTML fallback cannot pass.
async function inspectTouchlineTextures(page) {
  const observations = await page.evaluate(async paths => {
    const requestedByScene = new Set(performance.getEntriesByType("resource").map(entry => entry.name));
    return Promise.all(paths.map(async file => {
      const url = `app://host/${file}`;
      const response = await fetch(url);
      const blob = await response.blob();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
      const bitmap = await createImageBitmap(blob).catch(() => null);
      const dimensions = bitmap ? [bitmap.width, bitmap.height] : [];
      bitmap?.close();
      return { file, status: response.status, mime: blob.type, dimensions, bytes: blob.size,
        requestedByScene: requestedByScene.has(url),
        sha256: Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") };
    }));
  }, touchlineTextures);
  return Promise.all(observations.map(async observed => {
    const source = await readFile(path.join(ROOT, "public", observed.file));
    const matchesSource = observed.sha256 === createHash("sha256").update(source).digest("hex");
    return { ...observed, verified: matchesSource && observed.status === 200 && observed.mime === "image/webp"
      && observed.dimensions.length === 2 && observed.dimensions.every(size => size > 0) };
  }));
}

async function openSettings(page) {
  const settingsButton = page.getByRole("button", { name: "Settings", exact: true });
  if (await settingsButton.isDisabled().catch(() => false)) {
    const disableTutorials = page.getByRole("button", {
      name: "Disable tutorials",
      exact: true,
    });
    await disableTutorials.waitFor({ state: "visible", timeout: 10_000 });
    await disableTutorials.click();
    await page.waitForFunction(() => {
      const settings = document.querySelector('[data-tutorial-id="nav-settings"]');
      return settings instanceof HTMLButtonElement && !settings.disabled;
    });
  }
  await settingsButton.click();
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor({
    timeout: 30_000,
  });
}

async function quickSaveToFirstSlot(page) {
  await page.getByRole("button", { name: "Quick Save", exact: true }).click();
  await page.getByText("Saved to slot 1", { exact: true }).waitFor({ timeout: 30_000 });
}

async function overwriteFirstSlot(page) {
  await page.getByRole("button", { name: "Manage Saves", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Save and Load Game" });
  await dialog.waitFor({ timeout: 10_000 });
  const savePanel = dialog.getByRole("tabpanel", { name: "Save game" });
  await savePanel.getByRole("button", { name: "Save", exact: true }).first().click();
  await savePanel.getByRole("button", { name: "Confirm", exact: true }).click();
  await savePanel.getByText("Saved", { exact: true }).waitFor({ timeout: 30_000 });
  await page.keyboard.press("Escape");
}

async function inspectPersistence(page, knownDamagedHead = null) {
  return page.evaluate(async (expectedDamage) => {
    const database = await new Promise((resolvePromise, reject) => {
      const request = indexedDB.open("TalentScoutDB");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolvePromise(request.result);
    });
    const readAll = (storeName) => new Promise((resolvePromise, reject) => {
      const transaction = database.transaction(storeName, "readonly");
      const request = transaction.objectStore(storeName).getAll();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolvePromise(request.result);
    });
    const [saves, archives, queue, metadata] = await Promise.all([
      readAll("saves"),
      readAll("saveArchives"),
      readAll("saveSyncIntents"),
      readAll("saveMetadata"),
    ]);
    database.close();

    const digest = async (value) => {
      const bytes = new TextEncoder().encode(JSON.stringify(value));
      const hash = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase();
    };
    const decodeRecord = async (row) => {
      if (!row || row.schemaVersion !== 5 || !(row.compressedState instanceof Uint8Array)) {
        throw new Error("Expected a v5 save journal row");
      }
      const { compressedState, headToken: _headToken, ...metadata } = row;
      const stream = new Blob([compressedState]).stream().pipeThrough(new DecompressionStream("gzip"));
      const bytes = await new Response(stream).arrayBuffer();
      if (bytes.byteLength !== row.logicalBytes) throw new Error("Invalid compressed save length");
      return { ...metadata, state: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) };
    };
    const manual = saves.find((record) => record.slot === 1);
    const retainedDamagedHead = Boolean(expectedDamage && manual?.schemaVersion === 5
      && manual.savedAt === expectedDamage.savedAt && manual.storageRevision === expectedDamage.storageRevision
      && manual.scoutName === expectedDamage.scoutName && manual.compressedState instanceof Uint8Array
      && manual.compressedState.length === 1 && manual.compressedState[0] === 0);
    const head = manual && !retainedDamagedHead ? await decodeRecord(manual) : null;
    const state = head?.state;
    const snapshotForState = (candidateState) => {
      if (!candidateState) return null;
      const candidateScout = candidateState.scout ?? {};
      const candidateFinances = candidateState.finances ?? {};
      return {
        season: candidateState.currentSeason,
        week: candidateState.currentWeek,
        scoutName: `${candidateScout.firstName ?? ""} ${candidateScout.lastName ?? ""}`.trim(),
        reputation: candidateScout.reputation,
        balance: candidateFinances.balance ?? candidateFinances.cash ?? null,
        reportCount: candidateState.reports ? Object.keys(candidateState.reports).length : 0,
        transferCount: Array.isArray(candidateState.transferRecords)
          ? candidateState.transferRecords.length
          : 0,
        obligationCount: candidateState.consequenceState?.obligations
          ? Object.keys(candidateState.consequenceState.obligations).length
          : 0,
        runId: candidateState.runManifest?.runId ?? null,
      };
    };
    const keySnapshot = snapshotForState(state);

    return {
      databaseVersion: database.version,
      head: head ? {
        slot: head.slot,
        name: head.name,
        schemaVersion: head.schemaVersion,
        rulesVersion: head.rulesVersion,
        buildVersion: head.buildVersion,
        savedAt: head.savedAt,
        storageRevision: head.storageRevision ?? null,
        scoutName: head.scoutName,
        season: head.season,
        week: head.week,
        recordHash: await digest(head),
        stateHash: await digest(head.state),
      } : null,
      keySnapshot,
      retainedDamagedHead,
      selectedRecoveryId: metadata.find((entry) => entry.slot === 1)?.recovery?.archiveId ?? null,
      archiveCount: archives.length,
      archives: await Promise.all(archives.map(async (archive) => {
        const record = await decodeRecord(archive.record);
        return {
        id: archive.id,
        slot: archive.slot,
        kind: archive.kind,
        name: record.name,
        recordRevision: archive.recordRevision ?? null,
        verified: archive.verified ?? null,
        recordHash: await digest(record),
        stateHash: await digest(record.state),
        keySnapshot: snapshotForState(record.state),
        };
      })),
      queue: queue.map((entry) => ({
        id: entry.id,
        slot: entry.slot,
        target: entry.target,
        operation: entry.operation ?? "upload",
        status: entry.status,
        attempts: entry.attempts,
        lastError: entry.lastError ?? null,
      })),
    };
  }, knownDamagedHead);
}

async function corruptNewestHead(page) {
  return page.evaluate(async () => {
    const database = await new Promise((resolvePromise, reject) => {
      const request = indexedDB.open("TalentScoutDB");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolvePromise(request.result);
    });
    const result = await new Promise((resolvePromise, reject) => {
      const transaction = database.transaction("saves", "readwrite");
      const store = transaction.objectStore("saves");
      const read = store.get(1);
      read.onerror = () => reject(read.error);
      read.onsuccess = () => {
        const record = read.result;
        if (!record) {
          reject(new Error("Manual slot 1 is missing"));
          return;
        }
        const previous = {
          savedAt: record.savedAt,
          storageRevision: record.storageRevision ?? null,
          scoutName: record.scoutName,
        };
        record.compressedState = new Uint8Array([0]);
        const write = store.put(record);
        write.onerror = () => reject(write.error);
        transaction.oncomplete = () => resolvePromise(previous);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("Corruption transaction aborted"));
      };
    });
    database.close();
    return result;
  });
}

async function audioRangeProbe(page) {
  return page.evaluate(async () => {
    const response = await fetch("app://host/audio/music/title-anthem_1.mp3", {
      headers: { Range: "bytes=0-1023" },
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      contentRange: response.headers.get("content-range"),
      acceptRanges: response.headers.get("accept-ranges"),
      byteLength: bytes.byteLength,
      headerHex: Array.from(bytes.slice(0, 4), (byte) => byte.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase(),
    };
  });
}

async function steamUnavailableProbe(page) {
  return page.evaluate(async () => ({
    bridgePresent: typeof window.electronAPI?.steam?.isAvailable === "function",
    available: typeof window.electronAPI?.steam?.isAvailable === "function"
      ? await window.electronAPI.steam.isAvailable()
      : null,
  }));
}

async function offlineProbe(page) {
  return page.evaluate(() => ({
    navigatorOnline: navigator.onLine,
    location: location.href,
    protocol: location.protocol,
  }));
}

async function restoreLoadFromMainMenu(page) {
  await skipSplash(page);
  const continueButton = page.getByRole("button", {
    name: /^Continue Career(?: from (?:Verified Backup|Cloud Recovery))?$/,
  });
  await continueButton.waitFor({ timeout: 30_000 });
  await continueButton.click({ timeout: 30_000 });
  await page.getByRole("button", { name: "Settings", exact: true }).waitFor({
    timeout: 30_000,
  });
  await page.getByText("Offline Verifier", { exact: true }).waitFor({ timeout: 30_000 });
}

async function openSavePicker(page) {
  await skipSplash(page);
  await page.getByRole("button", { name: "Load Career", exact: true }).click();
  await page.getByRole("heading", { name: "Load Career", exact: true }).waitFor({ timeout: 10_000 });
}

function control(status, evidence, risk = null) {
  return { status, evidence, ...(risk ? { risk } : {}) };
}

async function runExactCandidateInstallJourney({
  evidenceDir,
  head,
  sourceTreeClean,
  manifestBinding,
  authenticode,
  expectedAsarSha256,
}) {
  const result = {
    requested: installJourney,
    status: "Unverified",
    preconditions: {
      sourceTreeClean,
      manifestBound: manifestBinding.passed,
      authenticodeStatus: authenticode.Status ?? authenticode.status ?? "Unverified",
      administrator: isAdministrator(),
    },
    install: null,
    firstRun: null,
    restart: null,
    uninstall: null,
    failures: [],
  };
  if (!installJourney) {
    result.failures.push("Journey was not requested; rerun with --install-journey.");
    return result;
  }

  if (!sourceTreeClean) result.failures.push("working tree is not clean");
  if (!manifestBinding.passed) result.failures.push("installer is not bound to the candidate manifest");
  if (result.preconditions.authenticodeStatus !== "Valid") {
    result.failures.push("installer does not have a valid Authenticode signature");
  }
  if (!result.preconditions.administrator) {
    result.failures.push("current token is not elevated for the per-machine shipping installer");
  }
  if (result.failures.length > 0) return result;

  const installDirectory = path.resolve(evidenceDir, "runtime-installed-app");
  const installedProfile = path.resolve(evidenceDir, "runtime-profile-installed");
  await safeRemoveTransient(evidenceDir, installDirectory);
  await safeRemoveTransient(evidenceDir, installedProfile);
  await mkdir(installedProfile, { recursive: true });

  let activeRun = null;
  let installed = false;
  try {
    const installResult = spawnSync(
      INSTALLER,
      ["/S", "/allusers", `/D=${installDirectory}`],
      {
        cwd: evidenceDir,
        encoding: "utf8",
        windowsHide: true,
        timeout: 240_000,
      },
    );
    result.install = {
      exitCode: installResult.status,
      signal: installResult.signal,
      error: installResult.error?.message ?? null,
      stdout: installResult.stdout?.trim() ?? "",
      stderr: installResult.stderr?.trim() ?? "",
      directory: normalizeRelative(installDirectory),
    };
    if (installResult.status !== 0) {
      throw new Error(`shipping installer exited ${installResult.status}`);
    }
    installed = true;

    const installedExe = path.resolve(installDirectory, "TalentScout.exe");
    const installedAsar = path.resolve(installDirectory, "resources", "app.asar");
    await access(installedExe, fsConstants.R_OK);
    await access(installedAsar, fsConstants.R_OK);
    const installedAsarSha256 = await sha256File(installedAsar);
    result.install.installedAppAsarSha256 = installedAsarSha256;
    result.install.installedAppAsarMatchesBuild = installedAsarSha256 === expectedAsarSha256;
    if (!result.install.installedAppAsarMatchesBuild) {
      throw new Error("installed app.asar does not match the packaged build under test");
    }

    activeRun = await connectToPackagedApp({
      executable: installedExe,
      profileDirectory: installedProfile,
    });
    const offline = await offlineProbe(activeRun.page);
    const steam = await steamUnavailableProbe(activeRun.page);
    await createOfflineCareer(activeRun.page);
    await openSettings(activeRun.page);
    await quickSaveToFirstSlot(activeRun.page);
    const persistence = await inspectPersistence(activeRun.page);
    const firstLog = await activeRun.closeGracefully();
    activeRun = null;
    result.firstRun = {
      offline,
      steam,
      persistence,
      gracefulExit: firstLog,
    };

    activeRun = await connectToPackagedApp({
      executable: installedExe,
      profileDirectory: installedProfile,
    });
    const restartOffline = await offlineProbe(activeRun.page);
    await restoreLoadFromMainMenu(activeRun.page);
    const restartPersistence = await inspectPersistence(activeRun.page);
    const restartLog = await activeRun.closeGracefully();
    activeRun = null;
    const identityPreserved = JSON.stringify(restartPersistence.keySnapshot)
      === JSON.stringify(persistence.keySnapshot);
    const headPreserved = restartPersistence.head?.recordHash === persistence.head?.recordHash;
    result.restart = {
      offline: restartOffline,
      persistence: restartPersistence,
      identityPreserved,
      headPreserved,
      gracefulExit: restartLog,
    };

    if (offline.navigatorOnline !== false || restartOffline.navigatorOnline !== false) {
      result.failures.push("installed runtime did not remain offline");
    }
    if (persistence.head?.buildVersion !== head) {
      result.failures.push("installed runtime save buildVersion does not match candidate SHA");
    }
    if (!identityPreserved || !headPreserved) {
      result.failures.push("installed runtime did not preserve the exact local save across restart");
    }
    if (!steam.bridgePresent || steam.available !== false) {
      result.failures.push("installed runtime did not expose the expected unavailable-Steam fallback");
    }
  } catch (error) {
    result.failures.push(error instanceof Error ? error.message : String(error));
  } finally {
    if (activeRun?.child?.pid) {
      await terminateProcessTree(activeRun.child.pid).catch(() => undefined);
    }

    let uninstallPath = null;
    if (installed) {
      try {
        const names = await readdir(installDirectory);
        const uninstallerName = names.find((name) => /^uninstall.*\.exe$/i.test(name));
        if (uninstallerName) uninstallPath = path.resolve(installDirectory, uninstallerName);
      } catch {
        // The install may have failed before a complete directory existed.
      }
    }

    if (uninstallPath) {
      const uninstallResult = spawnSync(
        uninstallPath,
        ["/S", "/allusers"],
        {
          cwd: evidenceDir,
          encoding: "utf8",
          windowsHide: true,
          timeout: 240_000,
        },
      );
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 1_000));
      let installDirectoryRemains = false;
      try {
        await access(installDirectory);
        installDirectoryRemains = true;
      } catch {
        installDirectoryRemains = false;
      }
      result.uninstall = {
        path: normalizeRelative(uninstallPath),
        exitCode: uninstallResult.status,
        signal: uninstallResult.signal,
        error: uninstallResult.error?.message ?? null,
        installDirectoryRemains,
      };
      if (uninstallResult.status !== 0) {
        result.failures.push(`shipping uninstaller exited ${uninstallResult.status}`);
      }
      if (installDirectoryRemains) {
        result.failures.push("shipping uninstaller left the isolated install directory behind");
      }
    } else if (installed) {
      result.failures.push("shipping installation did not provide an uninstaller");
    }

    await safeRemoveTransient(evidenceDir, installedProfile).catch(() => undefined);
    await safeRemoveTransient(evidenceDir, installDirectory).catch(() => undefined);
  }

  result.status = result.failures.length === 0 ? "Passed" : "Failed";
  return result;
}

async function main() {
  if (process.platform !== "win32") {
    throw new Error("This supporting check must run on Windows");
  }
  await assertRequiredFiles();

  const head = runGit(["rev-parse", "HEAD"]);
  const dirtyEntries = runGit(["status", "--porcelain=v1"])
    .split(/\r?\n/)
    .filter(Boolean);
  const evidenceDir = path.resolve(
    ROOT,
    "artifacts",
    "release",
    "packages",
    head,
    "windows-x64",
  );
  const profileDirectory = path.resolve(evidenceDir, "runtime-profile");
  const noSteamPackage = path.resolve(evidenceDir, "runtime-package-no-steam");
  await mkdir(evidenceDir, { recursive: true });
  await safeRemoveTransient(evidenceDir, profileDirectory);
  await safeRemoveTransient(evidenceDir, noSteamPackage);
  await mkdir(profileDirectory, { recursive: true });

  const packagedArtifacts = await Promise.all([
    artifactMetadata("windows-installer", INSTALLER),
    artifactMetadata("windows-unpacked-executable", APP_EXE),
    artifactMetadata("windows-app-asar", APP_ASAR),
  ]);
  const installerArtifact = packagedArtifacts.find(
    (artifact) => artifact.kind === "windows-installer",
  );
  const asarArtifact = packagedArtifacts.find(
    (artifact) => artifact.kind === "windows-app-asar",
  );
  if (!installerArtifact || !asarArtifact) throw new Error("Package artifact inventory is incomplete");
  const manifestBinding = await inspectManifestBinding(head, installerArtifact);
  const authenticode = inspectAuthenticode(INSTALLER);

  const evidence = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceHead: head,
    sourceTreeClean: dirtyEntries.length === 0,
    sourceDirtyEntryCount: dirtyEntries.length,
    candidateBound: false,
    host: {
      platform: os.platform(),
      release: os.release(),
      architecture: os.arch(),
      hostname: os.hostname(),
      account: os.userInfo().username,
      standardUserAccountVerified: false,
      filesystem: "Unverified by this script",
    },
    artifacts: packagedArtifacts,
    candidateManifestBinding: manifestBinding,
    authenticode,
    controls: {},
    runs: [],
    limitations: [],
  };

  const bundledSevenZip = path.resolve(
    ROOT,
    "node_modules",
    "7zip-bin",
    "win",
    "x64",
    "7za.exe",
  );
  const sevenZip = existsSync(bundledSevenZip) ? bundledSevenZip : "7z";
  const archiveTest = spawnSync(sevenZip, ["t", INSTALLER], {
    cwd: ROOT,
    encoding: "utf8",
    windowsHide: true,
    timeout: 120_000,
  });
  evidence.installerInspection = {
    archiveIntegrityExitCode: archiveTest.status,
    archiveIntegrityPassed: archiveTest.status === 0 && /Everything is Ok/.test(archiveTest.stdout),
    warning: /data after the end of archive/i.test(archiveTest.stdout)
      ? "Expected NSIS executable tail reported by 7-Zip"
      : null,
    signature: "Not inspected by Node runtime; use platform signing gate on the final candidate",
  };
  evidence.controls.packageArchiveIntegrity = control(
    evidence.installerInspection.archiveIntegrityPassed ? "Passed" : "Failed",
    "7-Zip tested every embedded installer member without an integrity error.",
  );
  evidence.controls.windowsAuthenticodeSignature = control(
    authenticode.Status === "Valid" ? "Passed" : "Unverified",
    authenticode,
    authenticode.Status === "Valid"
      ? null
      : "The local supporting package is not a signed release candidate; tagged CI builds must supply the Windows certificate.",
  );
  evidence.controls.packageManifestCandidateBinding = control(
    manifestBinding.passed ? "Passed" : "Unverified",
    manifestBinding,
  );

  let firstRun;
  const activeRuns = new Set();
  let persistedBeforeRestart;
  try {
    firstRun = await connectToPackagedApp({ executable: APP_EXE, profileDirectory });
    activeRuns.add(firstRun);
    const initialOffline = await offlineProbe(firstRun.page);
    const audio = await audioRangeProbe(firstRun.page);
    const steam = await steamUnavailableProbe(firstRun.page);
    const film = await createOfflineCareer(firstRun.page,path.join(evidenceDir,"offline-opening-film.png"));
    const textures = await inspectTouchlineTextures(firstRun.page);
    evidence.controls.packagedOfflineTouchlineTextures = control(
      textures.every(texture => texture.verified) ? "Passed" : "Failed", textures,
    );
    async function matchesBundledAsset(model, filename) {
      const source = await readFile(path.join(ROOT, "public", "models", "touchline", filename));
      return model.status === 200 && model.mime === "model/gltf-binary" && model.magic === "glTF"
        && model.sha256 === createHash("sha256").update(source).digest("hex");
    }
    evidence.controls.packagedOfflineTouchlineFilm=control(
      await matchesBundledAsset(film.model, "footballer-v1.glb") && film.renderState === "ready" ? "Passed" : "Failed", film);
    const sampledClips = film.playback?.sampledClips ?? [];
    evidence.controls.packagedOfflineTouchlineMotion = control(
      film.playback?.advancingSamples > 1 && film.playback.bytes > 0
        && sampledClips.some(name => ["pass", "shoot", "dribble", "defend", "dive", "catch"].includes(name))
        && sampledClips.every(clip => film.model.capturedClips.includes(clip)) ? "Passed" : "Failed",
      { sampledClips, advancingSamples: film.playback?.advancingSamples ?? 0,
        capturedClips: film.model.capturedClips, video: "offline-opening-motion.webm" },
    );
    const sidelineActions = film.playback?.sidelineActions ?? [];
    evidence.controls.packagedOfflineSidelineMotion = control(
      await matchesBundledAsset(film.sidelineModel, "sideline-v1.glb")
        && film.playback?.visibleSidelineSamples > 1
        && sidelineActions.some(action => ["applaud", "film", "point"].includes(action))
        && sidelineActions.every(action => film.sidelineModel.capturedClips.includes(action)) ? "Passed" : "Failed",
      { sidelineActions, visibleSamples: film.playback?.visibleSidelineSamples ?? 0,
        maxVisibleActors: film.playback?.maxVisibleSidelineActors ?? 0, model: film.sidelineModel,
        video: "offline-opening-motion.webm", worldSeed: "touchline-motion-check" },
    );
    const weeklyWorker = await packagedWeeklyWorkerProbe(firstRun.page);
    await openSettings(firstRun.page);
    await quickSaveToFirstSlot(firstRun.page);
    await overwriteFirstSlot(firstRun.page);
    await firstRun.page.waitForTimeout(1_500);
    persistedBeforeRestart = await inspectPersistence(firstRun.page);
    const runLog = await firstRun.closeGracefully();
    activeRuns.delete(firstRun);
    evidence.runs.push({
      name: "first-launch-offline-create-save",
      offline: initialOffline,
      audio,
      steam,
      weeklyWorker,
      persistence: persistedBeforeRestart,
      launchArgs: firstRun.launchArgs,
      gracefulExit: runLog,
      diagnostics: {
        rendererConsoleErrors: firstRun.diagnostics.rendererConsoleErrors,
        rendererPageErrors: firstRun.diagnostics.rendererPageErrors,
        failedRequests: firstRun.diagnostics.failedRequests,
      },
    });

    evidence.controls.packagedStartupWithoutDevelopmentServer = control(
      initialOffline.protocol === "app:" ? "Passed" : "Failed",
      `${initialOffline.location}; static app protocol loaded from the package.`,
    );
    evidence.controls.offlineFirstLaunchAndNewCareer = control(
      initialOffline.navigatorOnline === false && persistedBeforeRestart.head ? "Passed" : "Failed",
      "The package launched through a dead proxy, CDP reported offline, a Youth career was created, and slot 1 committed locally.",
    );
    evidence.controls.packagedAudioRangeStreaming = control(
      audio.status === 206
        && audio.byteLength === 1024
        && audio.contentType === "audio/mpeg"
        && /^bytes 0-1023\//.test(audio.contentRange ?? "")
        ? "Passed"
        : "Failed",
      audio,
    );
    evidence.controls.steamClientUnavailableFallback = control(
      steam.bridgePresent && steam.available === false && Boolean(persistedBeforeRestart.head)
        ? "Passed"
        : "Failed",
      {
        ...steam,
        localHeadCommitted: Boolean(persistedBeforeRestart.head),
        queuedRemoteIntents: persistedBeforeRestart.queue,
      },
    );
    const workerPolicyErrors = firstRun.diagnostics.rendererConsoleErrors.filter(
      (message) => /content security policy|worker-src|child-src/i.test(message),
    );
    evidence.controls.packagedWeeklySimulationWorker = control(
      weeklyWorker.active
        && workerPolicyErrors.length === 0
        ? "Passed"
        : "Failed",
      {
        ...weeklyWorker,
        policyErrors: workerPolicyErrors,
      },
      weeklyWorker.active
        ? null
        : "The packaged app did not instantiate its weekly simulation Web Worker.",
    );
    evidence.controls.offlineRemoteQueueCoalescing = control(
      persistedBeforeRestart.queue.filter((entry) => entry.target === "steam" && entry.slot === 1).length === 1
        ? "Passed"
        : "Failed",
      {
        savesCommittedToSlot: 2,
        queuedIntents: persistedBeforeRestart.queue,
      },
    );
    evidence.controls.transactionalPreviousGeneration = control(
      persistedBeforeRestart.archiveCount >= 1
        && (persistedBeforeRestart.head?.storageRevision ?? 0) >= 2
        ? "Passed"
        : "Failed",
      {
        storageRevision: persistedBeforeRestart.head?.storageRevision ?? null,
        archiveCount: persistedBeforeRestart.archiveCount,
      },
    );
    evidence.controls.saveBuildVersionCandidateBinding = control(
      persistedBeforeRestart.head?.buildVersion === head ? "Passed" : "Failed",
      {
        expectedCandidateSha: head,
        persistedBuildVersion: persistedBeforeRestart.head?.buildVersion ?? null,
      },
      persistedBeforeRestart.head?.buildVersion === head
        ? null
        : "Packaged saves cannot be traced to the source candidate that created them.",
    );

    const secondRun = await connectToPackagedApp({ executable: APP_EXE, profileDirectory });
    activeRuns.add(secondRun);
    const secondOffline = await offlineProbe(secondRun.page);
    await restoreLoadFromMainMenu(secondRun.page);
    const persistedAfterRestart = await inspectPersistence(secondRun.page);
    const identityPreserved = JSON.stringify(persistedAfterRestart.keySnapshot)
      === JSON.stringify(persistedBeforeRestart.keySnapshot);
    const exactHeadPreserved = persistedAfterRestart.head?.recordHash
      === persistedBeforeRestart.head?.recordHash;
    const corruptionTarget = await corruptNewestHead(secondRun.page);
    const secondLog = await secondRun.closeGracefully();
    activeRuns.delete(secondRun);
    evidence.runs.push({
      name: "offline-restart-load-and-corrupt-newest-fixture",
      offline: secondOffline,
      persistence: persistedAfterRestart,
      identityPreserved,
      exactHeadPreserved,
      isolatedCorruptionFixture: corruptionTarget,
      gracefulExit: secondLog,
      diagnostics: {
        rendererConsoleErrors: secondRun.diagnostics.rendererConsoleErrors,
        rendererPageErrors: secondRun.diagnostics.rendererPageErrors,
        failedRequests: secondRun.diagnostics.failedRequests,
      },
    });
    evidence.controls.offlineSaveQuitReopenContinue = control(
      secondOffline.navigatorOnline === false && identityPreserved && exactHeadPreserved
        && runLog.exitedWithoutForce && secondLog.exitedWithoutForce
        ? "Passed"
        : "Failed",
      {
        identityPreserved,
        exactHeadPreserved,
        beforeHash: persistedBeforeRestart.head?.recordHash ?? null,
        afterHash: persistedAfterRestart.head?.recordHash ?? null,
      },
    );

    const recoveryRun = await connectToPackagedApp({ executable: APP_EXE, profileDirectory });
    activeRuns.add(recoveryRun);
    await openSavePicker(recoveryRun.page);
    const originalName = persistedBeforeRestart.head.name;
    await recoveryRun.page.getByRole("button", { name: `Load ${originalName}`, exact: true }).click();
    await recoveryRun.page.getByText("Offline Verifier", { exact: true }).waitFor({ timeout: 30_000 });
    const recoveryNotice = recoveryRun.page.getByRole("status").filter({ hasText: "Career loaded from a verified backup" });
    const firstLoadNotice = await recoveryNotice.innerText({ timeout: 5_000 }).catch(() => "");
    const recoveredState = await inspectPersistence(recoveryRun.page, corruptionTarget);
    const loadedRecoveredCareer = await recoveryRun.page
      .getByText("Offline Verifier", { exact: true })
      .isVisible({ timeout: 5_000 })
      .catch(() => false);
    const archiveMatchesOriginal = recoveredState.archives.some((archive) =>
      archive.slot === 1 && archive.id === recoveredState.selectedRecoveryId
      && persistedBeforeRestart.archives.some((original) => original.id === archive.id
        && original.stateHash === archive.stateHash && original.recordHash === archive.recordHash));
    await recoveryRun.page.reload();
    await openSavePicker(recoveryRun.page);
    const backupName = recoveredState.archives.find((archive) => archive.id === recoveredState.selectedRecoveryId)?.name;
    const knownBackup = recoveryRun.page.getByRole("button", {
      name: `Load ${backupName} from verified backup`,
      exact: true,
    });
    const backupCard = await knownBackup.innerText({ timeout: 5_000 }).catch(() => "");
    const recoveryDisclosure = { firstLoadNotice, backupCard };
    const recoveryLog = await recoveryRun.closeGracefully();
    activeRuns.delete(recoveryRun);
    evidence.runs.push({
      name: "corrupt-newest-recovery",
      disclosure: recoveryDisclosure,
      recoveredState,
      loadedRecoveredCareer,
      archiveMatchesOriginal,
      gracefulExit: recoveryLog,
      diagnostics: {
        rendererConsoleErrors: recoveryRun.diagnostics.rendererConsoleErrors,
        rendererPageErrors: recoveryRun.diagnostics.rendererPageErrors,
        failedRequests: recoveryRun.diagnostics.failedRequests,
      },
    });
    evidence.controls.corruptNewestGenerationRecovery = control(
      loadedRecoveredCareer && archiveMatchesOriginal && recoveredState.retainedDamagedHead ? "Passed" : "Failed",
      {
        loadedRecoveredCareer,
        archiveMatchesOriginal,
        retainedDamagedHead: recoveredState.retainedDamagedHead,
        archiveCount: recoveredState.archiveCount,
      },
    );
    evidence.controls.recoveryDisclosureAtEntry = control(
      firstLoadNotice.includes("damaged") && backupCard.includes("Verified backup") ? "Passed" : "Failed",
      recoveryDisclosure,
      firstLoadNotice && backupCard ? null : "Recovery must be disclosed on first load and in the subsequent save picker.",
    );

    await cp(APP_DIR, noSteamPackage, { recursive: true, force: false });
    const removedSdkFiles = [
      path.resolve(
        noSteamPackage,
        "resources",
        "app.asar.unpacked",
        "node_modules",
        "steamworks.js",
        "dist",
        "win64",
        "steamworksjs.win32-x64-msvc.node",
      ),
      path.resolve(
        noSteamPackage,
        "resources",
        "app.asar.unpacked",
        "node_modules",
        "steamworks.js",
        "dist",
        "win64",
        "steam_api64.dll",
      ),
    ];
    for (const sdkFile of removedSdkFiles) {
      if (isPathInside(noSteamPackage, sdkFile)) await rm(sdkFile, { force: true });
    }
    const noSteamProfile = path.resolve(noSteamPackage, "runtime-profile");
    await mkdir(noSteamProfile, { recursive: true });
    const noSteamRun = await connectToPackagedApp({
      executable: path.resolve(noSteamPackage, "TalentScout.exe"),
      profileDirectory: noSteamProfile,
      sdkFilesRemoved: true,
    });
    activeRuns.add(noSteamRun);
    const noSteamOffline = await offlineProbe(noSteamRun.page);
    const noSteamBridge = await steamUnavailableProbe(noSteamRun.page);
    await skipSplash(noSteamRun.page);
    const menuAvailable = await noSteamRun.page
      .getByRole("button", { name: "Start Youth Scout Career", exact: true })
      .isVisible({ timeout: 10_000 })
      .catch(() => false);
    const noSteamLog = await noSteamRun.closeGracefully();
    activeRuns.delete(noSteamRun);
    evidence.runs.push({
      name: "steam-sdk-files-absent-startup",
      removedSdkFiles: removedSdkFiles.map(normalizeRelative),
      offline: noSteamOffline,
      steam: noSteamBridge,
      menuAvailable,
      gracefulExit: noSteamLog,
      diagnostics: {
        rendererConsoleErrors: noSteamRun.diagnostics.rendererConsoleErrors,
        rendererPageErrors: noSteamRun.diagnostics.rendererPageErrors,
        failedRequests: noSteamRun.diagnostics.failedRequests,
      },
    });
    evidence.controls.steamSdkAbsentFallback = control(
      noSteamOffline.protocol === "app:"
        && noSteamBridge.bridgePresent
        && noSteamBridge.available === false
        && menuAvailable
        ? "Passed"
        : "Failed",
      {
        removedSdkFileCount: removedSdkFiles.length,
        bridge: noSteamBridge,
        menuAvailable,
      },
    );
  } finally {
    for (const run of activeRuns) {
      if (run?.child?.pid && run.child.exitCode === null) {
        await terminateProcessTree(run.child.pid).catch(() => undefined);
      }
    }
    if (!keepProfile) {
      await safeRemoveTransient(evidenceDir, profileDirectory);
      await safeRemoveTransient(evidenceDir, noSteamPackage);
    }
  }

  const exactInstallJourney = await runExactCandidateInstallJourney({
    evidenceDir,
    head,
    sourceTreeClean: evidence.sourceTreeClean,
    manifestBinding,
    authenticode,
    expectedAsarSha256: asarArtifact.sha256,
  });
  evidence.exactCandidateInstallJourney = exactInstallJourney;
  evidence.controls.installerInstalledAppOfflineSaveRestartUninstall = control(
    exactInstallJourney.status,
    {
      requested: exactInstallJourney.requested,
      preconditions: exactInstallJourney.preconditions,
      install: exactInstallJourney.install,
      restart: exactInstallJourney.restart
        ? {
            identityPreserved: exactInstallJourney.restart.identityPreserved,
            headPreserved: exactInstallJourney.restart.headPreserved,
          }
        : null,
      uninstall: exactInstallJourney.uninstall,
      failures: exactInstallJourney.failures,
    },
  );
  evidence.controls.interruptedWriteAtConfirmedTransactionBoundary = control(
    "Unverified",
    "Source-level fault injection covers transaction rollback, but this run did not prove that a forced process termination landed inside the packaged IndexedDB commit window.",
  );
  evidence.controls.cleanStandardUserInstalledRuntime = control(
    "Unverified",
    "The elevated installer journey did not relaunch and complete the matrix under a separate clean standard-user account.",
  );
  evidence.controls.networkLossDuringSave = control(
    "Unverified",
    "The run began offline but did not remove a live network connection during an in-progress packaged save.",
  );
  evidence.controls.saveSchemaV5Compatibility = control(
    "Unverified",
    "The packaged check requires a v5 golden career to round-trip and a pre-v5 import to be rejected while preserving the active v5 slot.",
  );
  evidence.controls.offlineReconnectNoDuplicateEffects = control(
    "Unverified",
    "The run did not reconnect after offline advancement and compare ledgers, rewards, reports, transfers, obligations, and season effects for duplication.",
  );
  evidence.controls.permissionDeniedAndDiskFull = control(
    "Unverified",
    "No filesystem ACL or volume-capacity mutation was performed on this workstation.",
  );
  evidence.controls.suspendRebootDuringRollover = control(
    "Unverified",
    "No physical suspend or reboot was performed.",
  );
  evidence.controls.liveSteamCloudConflictAndReconnect = control(
    "Unverified",
    "Steam was deliberately unavailable; local queueing was observed but a live two-device divergence was not created.",
  );
  evidence.controls.macosPackagedRuntime = control(
    "Unverified",
    "A Windows host cannot execute or certify macOS packages.",
  );
  evidence.controls.linuxPackagedRuntime = control(
    "Unverified",
    "A Windows host cannot execute or certify Linux packages.",
  );

  if (!evidence.sourceTreeClean) {
    evidence.limitations.push(
      "The source tree was dirty, so this evidence is not candidate-bound.",
    );
  }
  if (exactInstallJourney.status !== "Passed") {
    evidence.limitations.push(
      exactInstallJourney.requested
        ? "The installer + installed-app journey did not pass; this run remains supporting unpacked-runtime evidence only."
        : "The installer + installed-app journey was not requested; this run remains supporting unpacked-runtime evidence only.",
    );
  }
  evidence.limitations.push(
    "Remote debugging is used only by the verification harness; the shipped window keeps DevTools disabled.",
    "CDP network emulation plus an unreachable proxy is deterministic offline evidence, not a physical adapter-disconnect test.",
  );
  evidence.candidateBound = evidence.sourceTreeClean
    && manifestBinding.passed
    && evidence.controls.saveBuildVersionCandidateBinding?.status === "Passed"
    && !Object.values(evidence.controls).some((entry) => entry.status === "Failed");
  evidence.result = Object.values(evidence.controls).some((entry) => entry.status === "Failed")
    ? "supporting_fail"
    : "supporting_pass";

  const outputPath = path.resolve(evidenceDir, "supporting-runtime-evidence.json");
  await writeFile(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    result: evidence.result,
    output: normalizeRelative(outputPath),
    controls: Object.fromEntries(
      Object.entries(evidence.controls).map(([name, entry]) => [name, entry.status]),
    ),
  }, null, 2));

  if (strict && evidence.result !== "supporting_pass") process.exitCode = 1;
}

// Source-only diagnostics reuse the UI journey without entering the package
// certification path. Direct execution keeps every existing installer gate.
export {
  connectToPackagedApp,
  createOfflineCareer,
  inspectPersistence,
  openSettings,
  quickSaveToFirstSlot,
  restoreLoadFromMainMenu,
  terminateProcessTree,
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  });
}
