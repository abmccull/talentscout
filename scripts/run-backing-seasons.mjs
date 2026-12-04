import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const markets = [
  ["original", "germany", "mandate-firstTeam"], ["original", "england", "mandate-regional"], ["original", "brazil", "mandate-data"],
  ["original", "england", "quality-balance-smoke-discovery-v1-01"], ["original", "england", "agency-questions-england-02"],
  ["original", "england", "agency-questions-england-03"], ["original", "england", "agency-questions-england-04"],
  ["original", "england", "agency-questions-england-05"], ["held-out","germany","backing-unseen-de-river-01"],
  ["held-out","germany","backing-unseen-de-fen-02"], ["held-out","brazil","backing-unseen-br-river-01"],
  ["held-out","brazil","backing-unseen-br-fen-02"], ["held-out","england","backing-unseen-en-river-01"],
  ["held-out","england","backing-unseen-en-fen-02"],
];
const repo = fileURLToPath(new URL("../",import.meta.url));
const [, , policy, outputFile, threads = "2"] = process.argv;
assert(["control","backing"].includes(policy) && outputFile, "Usage: node scripts/run-backing-seasons.mjs control|backing output.json [workers]");
const workers = Number(threads);
assert(Number.isInteger(workers) && workers > 0 && workers <= 4);
const source = execFileSync("git",["rev-parse","HEAD"],{cwd: repo, encoding:"utf8"}).trim();
const output = resolve(outputFile), partDir = join(dirname(output),policy + "-" + source.slice(0,8));
mkdirSync(partDir,{recursive:true});
const results = [];
let next = 0;
async function run() {
  while (next < markets.length) {
    const index = next++, [group,country,seed] = markets[index], part = join(partDir,seed + ".json");
    const log = openSync(join(partDir,seed + ".log"),"w");
    try {
      const child = spawn(process.execPath, ["node_modules/vitest/vitest.mjs","run","--config","vitest.release-soak.config.ts","tests/release/backingSeason.soak.ts"], {
        cwd:repo,stdio:["ignore",log,log],env:{...process.env,NEXT_PUBLIC_YOUTH_EARLY_ACCESS:"false",
          BACKING_COUNTRY:country,BACKING_WORLD_SEED:seed,BACKING_ARM:policy,BACKING_RESULT:part,BACKING_EXAMPLES:partDir},
      });
      const exit = await new Promise((yes,no) => {child.once("error",no);child.once("close",yes);});
      assert.equal(exit,0,"Career failed, see " + join(partDir,seed + ".log"));
    } finally {closeSync(log);}
    const result = JSON.parse(readFileSync(part,"utf8"));
    assert(result.seed === seed && result.policy === policy && result.sourceCommit === source);
    assert(result.bankrupt || (result.endingDate.season > result.season && result.completedWeeks === result.scheduledWeeks));
    results[index] = {group,...result};
    writeFileSync(output,JSON.stringify(results.filter(Boolean)));
    console.log(policy, group, seed, result.completedWeeks, "weeks", result.cases.length, "cases");
  }
}
await Promise.all(Array.from({length:workers},run));
assert.equal(results.length,markets.length);
console.log("Verified",results.length,"complete season outcomes at",source);
