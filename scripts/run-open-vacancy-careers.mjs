import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { summarizeTrialEnquiries } from "./summarize-trial-enquiry-careers.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const mode = process.argv.includes("--enquiries");
const output = resolve(process.argv.slice(2).find(arg => !arg.startsWith("--")) ?? "artifacts/open-vacancy-careers/matched-results.json");
const partials = mkdtempSync(join(tmpdir(), "scout-vacancy-outcomes-"));
const markets = [
  ["germany", "mandate-firstTeam"],
  ["england", "mandate-regional"],
  ["brazil", "mandate-data"],
  // Preserve every seed from the earlier English staffing benchmark, including quiet or unsuccessful markets.
  ["england", "quality-balance-smoke-discovery-v1-01"],
  ["england", "agency-questions-england-02"],
  ["england", "agency-questions-england-03"],
  ["england", "agency-questions-england-04"],
  ["england", "agency-questions-england-05"],
];
mkdirSync(dirname(output), { recursive: true });
const jobs = markets.flatMap(([country, seed]) =>
  // The extra German cohort stays active through the winter window. Keep its results separate.
  (!mode && seed === "mandate-firstTeam" ? [12, 24] : [12]).map(weeks => ({ country, seed, weeks })));
const finished = [];
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const index = next++;
    const { country, seed, weeks } = jobs[index];
    const part = join(partials, seed + "-" + weeks + ".json");
    const child = spawn(process.execPath, [
      "node_modules/vitest/vitest.mjs", "run", "--config", "vitest.release-soak.config.ts",
      "tests/release/openVacancyCareers.soak.ts",
    ], { cwd: repo, stdio: "inherit", env: { ...process.env, NEXT_PUBLIC_YOUTH_EARLY_ACCESS: "false", VACANCY_COUNTRY: country,
      VACANCY_WORLD_SEED: seed, VACANCY_ACTIVE_WEEKS: String(weeks), VACANCY_RESULTS: part, VACANCY_COMPARE_ENQUIRIES: mode ? "1" : "" } });
    const code = await new Promise((accept, reject) => { child.on("error", reject); child.on("close", accept); });
    assert.equal(code, 0, seed + " (" + weeks + " weeks) failed");
    const cohort = JSON.parse(readFileSync(part, "utf8"));
    assert.equal(cohort.length, 3);
    finished[index] = cohort;
    writeFileSync(output, JSON.stringify(finished.flat(), null, 2));
  }
}
await Promise.all(Array.from({ length: mode ? 2 : 1 }, worker));
const runs = finished.flat();
if (mode) {
  assert.equal(runs.length, markets.length * 3);
  const summary = summarizeTrialEnquiries(runs);
  writeFileSync(join(dirname(output), "enquiry-outcomes.json"), JSON.stringify(summary, null, 2));
  console.log("Validated", runs.length, "matched enquiry careers.", output);
} else {
  assert(runs.some(r => r.nominations.some(n => n.directorPlayer !== n.nominee && n.trial)), "No alternative won a trial");
  assert(runs.some(r => r.afterNextWindow.some(n => n.directorPlayer !== n.nominee && n.status === "registered" &&
    n.movement && n.registrationPaid > 0)), "No alternative registered and paid the agency");
  assert(runs.some(r => r.delegated.some(d => d.source && d.answer && d.ownerNewNames.length)),
    "No dated staff return while the owner discovered someone at a different fixture on the same day");
  console.log("Validated", runs.length, "careers.", output);
}
