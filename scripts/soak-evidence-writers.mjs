import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function releaseLease(directory, token) {
  // The unique filename prevents two recoveries from removing a later owner's lease.
  unlinkSync(join(directory, token));
  try {
    rmdirSync(directory);
  } catch (error) {
    // Another owner can atomically publish a populated directory in this interval.
    if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes(error.code)) throw error;
  }
}

function acquire(resource) {
  const directory = resolve(resource) + ".writer-lock";
  const token = randomUUID();
  const staging = directory + ".pending-" + token;
  mkdirSync(dirname(directory), { recursive: true });
  mkdirSync(staging);
  try {
    writeFileSync(join(staging, token), JSON.stringify({ pid: process.pid, host: hostname() }));
    // Both NTFS and POSIX refuse to rename a directory over a populated directory.
    renameSync(staging, directory);
  } catch (error) {
    if (readdirSync(staging).includes(token)) unlinkSync(join(staging, token));
    rmdirSync(staging);
    if (["EEXIST", "ENOTEMPTY", "EPERM", "EACCES"].includes(error.code)) {
      let priorToken;
      try { [priorToken] = readdirSync(directory); } catch { /* report the original error */ }
      if (priorToken) throw new Error(
        `Release evidence is already leased at ${directory}. After the owner and its workers exit, `
        + `run node scripts/soak-evidence-writers.mjs --recover "${directory}" ${priorToken}.`,
        { cause: error },
      );
    }
    throw error;
  }
  return () => releaseLease(directory, token);
}

export function acquireSoakWriters(resources) {
  const releases = [];
  function release() {
    const errors = [];
    while (releases.length) {
      try { releases.pop()(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "Unable to release all soak evidence leases.");
  }
  try {
    const paths = resources.map((entry) => resolve(entry));
    const keys = paths.map((path) => process.platform === "win32" ? path.toLowerCase() : path);
    if (new Set(keys).size !== keys.length) throw new Error("Soak evidence outputs must have distinct paths.");
    for (const resource of paths) {
      releases.push(acquire(resource));
    }
    return release;
  } catch (error) {
    release();
    throw error;
  }
}

function activeWorkerExists() {
  // A killed orchestrator can leave its Vitest process or fork writing retained storage inputs.
  const lines = process.platform === "win32"
    ? execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "(Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\" -ErrorAction Stop).CommandLine"],
      { encoding: "utf8", windowsHide: true })
    : execFileSync("ps", ["-ww", "-eo", "comm=,args="], { encoding: "utf8" })
      .split(/\r?\n/).filter((line) => /^\s*(?:\S*\/)?(?:node|vitest)(?:\s|$)/.test(line)).join("\n");
  return /vitest\.release-soak\.config|(?:tinypool|vitest)[/\\]dist[/\\](?:entry|workers)[/\\]/i.test(lines);
}

export function recoverSoakWriter(path, token, inspectWorkers = activeWorkerExists) {
  const directory = resolve(path);
  if (!directory.endsWith(".writer-lock") || !/^[a-f\d-]{36}$/i.test(token)) {
    throw new Error("Supply the exact writer-lock directory and ownership token from the conflict.");
  }
  const owner = JSON.parse(readFileSync(join(directory, token), "utf8"));
  if (owner.host !== hostname() || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) {
    throw new Error("Cannot verify this writer belongs to this host.");
  }
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
    if (inspectWorkers()) throw new Error("A Vitest worker is still active. Retry recovery after all workers exit.");
    releaseLease(directory, token);
    return;
  }
  throw new Error(`Release evidence writer PID ${owner.pid} is still active.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] !== "--recover" || process.argv.length !== 5) {
    throw new Error("Usage: node scripts/soak-evidence-writers.mjs --recover <writer-lock> <token>");
  }
  recoverSoakWriter(process.argv[3], process.argv[4]);
}
