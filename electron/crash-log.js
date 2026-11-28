"use strict";

const fs = require("node:fs");
const path = require("node:path");

const kinds = new Set(["main-exception", "main-rejection", "child-gone", "renderer-gone"]);
const reasons = new Set(["clean-exit", "abnormal-exit", "killed", "crashed", "oom", "launch-failed", "integrity-failure", "memory-eviction"]);

// Persist only fixed categories and numeric exit codes. Errors can contain save data or paths.
function recordCrash(directory, kind, details = {}) {
  if (!kinds.has(kind)) return;
  try {
    fs.mkdirSync(directory, { recursive: true });
    const filename = path.join(directory, "main-crash.log");
    if (fs.existsSync(filename) && fs.statSync(filename).size >= 64 * 1024) {
      fs.renameSync(filename, `${filename}.1`);
    }
    const entry = { at: new Date().toISOString(), kind };
    if (reasons.has(details.reason)) entry.reason = details.reason;
    if (Number.isSafeInteger(details.exitCode)) entry.exitCode = details.exitCode;
    fs.appendFileSync(filename, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  } catch {
    // Log storage can be unavailable during shutdown. Preserve the original exit path.
  }
}

module.exports = { recordCrash };
