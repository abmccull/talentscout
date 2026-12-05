import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { acquireSoakWriters, recoverSoakWriter } from "../../scripts/soak-evidence-writers.mjs";

const scripts = join(process.cwd(), "scripts");
const roots: string[] = [];

function temporaryDirectory() {
  const root = mkdtempSync(join(tmpdir(), "soak-writer-test-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it("allows independent seeds and refuses either shared resource without leaking partial leases", () => {
  const root = temporaryDirectory();
  const first = join(root, "seed-one");
  const second = join(root, "seed-two");
  const a = acquireSoakWriters([first + ".json", join(first, "checkpoint.json")]);
  const b = acquireSoakWriters([second + ".json", join(second, "checkpoint.json")]);
  try {
    expect(() => acquireSoakWriters([first + ".json", join(root, "other")])).toThrow(/already leased/);
    expect(() => acquireSoakWriters([join(root, "other"), join(first, "checkpoint.json")])).toThrow(/already leased/);
    expect(existsSync(join(root, "other.writer-lock"))).toBe(false);
  } finally {
    a();
    b();
  }
  acquireSoakWriters([first + ".json", join(first, "checkpoint.json")])();
});

it("preserves exact evidence across competing runner and aggregator processes and permits a read-only plan", () => {
  const cwd = temporaryDirectory();
  const generated = join(cwd, "artifacts");
  mkdirSync(generated);
  writeFileSync(join(cwd, ".gitignore"), "artifacts/\n");
  for (const args of [["init"], ["add", "."], ["-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-m", "fixture"]]) {
    expect(spawnSync("git", args, { cwd }).status).toBe(0);
  }
  const output = join(generated, "summary.json");
  const workers = join(generated, "workers");
  mkdirSync(workers);
  writeFileSync(output, '{"previous":"accepted"}\n');
  writeFileSync(join(workers, "checkpoint.json"), '{"previous":"checkpoint"}\n');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GITHUB_|RELEASE_|SOAK_)/.test(key)));
  Object.assign(env, { SOAK_SEEDS: "1", SOAK_SEASONS: "1", SOAK_CONCURRENCY: "1", SOAK_OUTPUT: output, SOAK_WORKER_DIRECTORY: workers });
  const run = (script: string, extra: Record<string, string> = {}) => spawnSync(process.execPath, [join(scripts, script)], {
    cwd, env: { ...env, ...extra, NODE_ENV: "test" }, encoding: "utf8",
  });
  const release = acquireSoakWriters([output]);
  try {
    for (const script of ["run-long-career-release-soak.mjs", "aggregate-release-soak-shards.mjs"]) {
      const attempt = run(script);
      expect(attempt.status).not.toBe(0);
      expect(attempt.stderr).toMatch(/already leased/);
    }
    const plan = run("run-long-career-release-soak.mjs", { SOAK_PLAN_ONLY: "true" });
    expect(plan.status, plan.stderr).toBe(0);
    expect(plan.stdout).toContain("SOAK_RELEASE_PLAN");
    expect(readFileSync(output, "utf8")).toBe('{"previous":"accepted"}\n');
    expect(readFileSync(join(workers, "checkpoint.json"), "utf8")).toBe('{"previous":"checkpoint"}\n');
  } finally {
    release();
  }
});

it("recovers a dead local owner by exact token after workers exit and never clears a live or foreign owner's lease", () => {
  const root = temporaryDirectory();
  const resource = join(root, "receipt");
  const path = resource + ".writer-lock";
  acquireSoakWriters([resource]);
  const [token] = readdirSync(path);
  expect(() => recoverSoakWriter(path, token, () => false)).toThrow(/still active/);
  const exited = spawnSync(process.execPath, ["-e", ""], { cwd: root });
  expect(exited.status).toBe(0);
  writeFileSync(join(path, token), JSON.stringify({ pid: exited.pid, host: "different-host" }));
  expect(() => recoverSoakWriter(path, token, () => false)).toThrow(/this host/);
  writeFileSync(join(path, token), JSON.stringify({ pid: exited.pid, host: hostname() }));
  expect(() => acquireSoakWriters([resource])).toThrow(/already leased/);
  expect(() => recoverSoakWriter(path, token, () => true)).toThrow(/worker is still active/);
  recoverSoakWriter(path, token, () => false);
  const release = acquireSoakWriters([resource]);
  expect(() => recoverSoakWriter(path, token, () => false)).toThrow();
  expect(() => acquireSoakWriters([resource])).toThrow(/already leased/);
  release();
});
