import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Run a single preserved set of human-input policies against either source tree.
// The control product, its configuration and its saves are never modified.
const harness = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [sourceArg, outputArg, testCase, mode] = process.argv.slice(2);
const standard = ["month","quarter","season","quiet"].includes(testCase);
const questionSeed = /^questions-0[1-5]$/.test(testCase);
if (!sourceArg || !outputArg || !(standard || testCase === "demand" || questionSeed) || !["control","candidate"].includes(mode)) {
  throw new Error("Usage: node scripts/qualify-agency-week.mjs <source checkout> <evidence directory> month|quarter|season|quiet|demand|questions-01..05 control|candidate");
}
const source = resolve(sourceArg), output = resolve(outputArg);
const git = (...args) => execFileSync("git",["-C",source,...args],{encoding:"utf8"}).trim();
const suite = standard ? "tests/release/agencyWorkWeek.soak.ts" : testCase === "demand"
  ? "tests/release/clientMarketSupply.soak.ts" : "tests/release/clientAgencyPolicies.soak.ts";
const temp = await mkdtemp(join(tmpdir(),"talent-scout-agency-qualification-"));
const config = join(temp,"vitest.config.mjs");
const hash = data => createHash("sha256").update(data).digest("hex");
async function sourceRevision() {
  const names = new Set([...git("diff","--name-only","HEAD","--","src","messages").split(/\r?\n/),
    ...git("ls-files","--others","--exclude-standard","--","src","messages").split(/\r?\n/)]);
  names.delete("");
  const files = await Promise.all([...names].sort().map(async path => {
    try { return {path,sha256:hash(await readFile(join(source,path)))}; }
    catch (error) { if (error.code === "ENOENT") return {path,deleted:true}; throw error; }
  }));
  const commit = git("rev-parse","HEAD");
  return {commit,files,fingerprint:hash(JSON.stringify([commit,files]))};
}
const revision = await sourceRevision();
const protocol = {
  ...revision, source, mode, testCase,
  suiteHash:hash(await readFile(join(harness,suite))), driverHash:hash(await readFile(join(harness,"tests/release/autonomousYouthCareerDriver.ts"))),
  started:new Date().toISOString(), provider:"disposable local autosave stub; no remote or release writes",
};
await mkdir(output,{recursive:true});
await writeFile(join(output,testCase+"-protocol.json"),JSON.stringify(protocol,null,2)+"\n");
try {
  await writeFile(config,"export default "+JSON.stringify({
    root:harness,resolve:{alias:{"@":join(source,"src")}},
    test:{include:[suite],environment:"node",testTimeout:900_000,hookTimeout:120_000,
      maxWorkers:1,execArgv:["--max-old-space-size=2048","--expose-gc"]},
  })+";");
  const child = spawn(process.execPath,[join(harness,"node_modules/vitest/vitest.mjs"),"run","--config",config,suite],
    {cwd:harness,stdio:"inherit",env:{...process.env,AGENCY_WEEK_OUTPUT:output,AGENCY_WEEK_CASE:testCase,AGENCY_WEEK_CONTROL:String(mode==="control")}});
  const code = await new Promise((res,rej)=>{child.once("error",rej);child.once("close",res);});
  const finalRevision = await sourceRevision();
  const stableSource = revision.fingerprint === finalRevision.fingerprint;
  process.exitCode = code ?? 1;
  if (!stableSource && process.exitCode === 0) process.exitCode = 1;
  await writeFile(join(output,testCase+"-protocol.json"),JSON.stringify({...protocol,
    finished:new Date().toISOString(), testExitCode:code, exitCode:process.exitCode,
    stableSource, finalFingerprint:finalRevision.fingerprint},null,2)+"\n");
} finally {
  await rm(config,{force:true});
  await rmdir(temp);
}
