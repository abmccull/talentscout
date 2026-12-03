import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(process.argv[2] ?? "artifacts/open-vacancy-careers/matched-results.json");
const partials = mkdtempSync(join(tmpdir(), "scout-vacancy-outcomes-"));
const runs = [];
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
for (const [country, seed] of markets) {
  // The extra German cohort stays active through the winter window. Keep its results separate.
  for (const weeks of seed === "mandate-firstTeam" ? [12, 24] : [12]) {
    const part = join(partials, seed + "-" + weeks + ".json");
    const result = spawnSync(process.execPath, [
      "node_modules/vitest/vitest.mjs", "run", "--config", "vitest.release-soak.config.ts",
      "tests/release/openVacancyCareers.soak.ts",
    ], { cwd: repo, stdio: "inherit", env: { ...process.env, NEXT_PUBLIC_YOUTH_EARLY_ACCESS: "false", VACANCY_COUNTRY: country,
      VACANCY_WORLD_SEED: seed, VACANCY_ACTIVE_WEEKS: String(weeks), VACANCY_RESULTS: part } });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, seed + " (" + weeks + " weeks) failed");
    const cohort = JSON.parse(readFileSync(part, "utf8"));
    assert.equal(cohort.length, 3);
    runs.push(...cohort);
    writeFileSync(output, JSON.stringify(runs, null, 2));
  }
}
assert(runs.some(r => r.nominations.some(n => n.directorPlayer !== n.nominee && n.trial)), "No alternative won a trial");
assert(runs.some(r => r.afterNextWindow.some(n => n.directorPlayer !== n.nominee && n.status === "registered" &&
  n.movement && n.registrationPaid > 0)), "No alternative registered and paid the agency");
assert(runs.some(r => r.delegated.some(d => d.source && d.answer && d.ownerNewNames.length)),
  "No dated staff return while the owner discovered someone at a different fixture on the same day");
console.log("Validated", runs.length, "careers.", output);
