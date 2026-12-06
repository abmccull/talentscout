import { spawn, spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { expect, it } from "vitest";
import { createWorkerOutputRelay } from "../../scripts/relay-child-output.mjs";

function sink(delay = 0) {
  const chunks: Buffer[] = [];
  const stream = new Writable({
    highWaterMark: 1,
    write(chunk, _encoding, complete) {
      setTimeout(() => {
        chunks.push(Buffer.from(chunk));
        complete();
      }, delay);
    },
  });
  return { stream, read: () => Buffer.concat(chunks) };
}

function child(script: string) {
  return spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "pipe"] });
}

it("drains inherited pipes and both slow console destinations after the worker exits", async () => {
  const out = sink(12);
  const err = sink(12);
  const relay = createWorkerOutputRelay({ stdout: out.stream, stderr: err.stream, maxOutputBytes: 65536 });
  // Pipe closure can follow process exit. Deliver the two events separately,
  // including bytes still waiting on stdout after the exit notification.
  const worker = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
  let finished = false;
  const result = relay.watch(worker, "late output").then(() => { finished = true; });
  worker.stdout.write(Buffer.from([0xc3]));
  worker.stderr.end("diagnostic");
  worker.emit("exit", 0, null);
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(finished).toBe(false);
  worker.stdout.end(Buffer.from([0xa9, 0, 255]));
  worker.emit("close", 0, null);
  await result;
  await relay.finish();
  expect(out.read()).toEqual(Buffer.from([0xc3, 0xa9, 0, 255]));
  expect(err.read().toString()).toBe("diagnostic");
  expect(out.stream.writableEnded).toBe(false);
});

it("never writes ahead of a shared destination's drain signal", async () => {
  const out = sink(20);
  let writesWhileFull = 0;
  const original = out.stream.write.bind(out.stream);
  out.stream.write = ((...args: Parameters<typeof original>) => {
    if (out.stream.writableNeedDrain) writesWhileFull++;
    return original(...args);
  }) as typeof out.stream.write;
  const relay = createWorkerOutputRelay({ stdout: out.stream, stderr: out.stream, maxOutputBytes: 100 });
  await Promise.all([
    relay.watch(child("process.stdout.write('a'); process.stderr.write('b')"), "a"),
    relay.watch(child("process.stdout.write('c'); process.stderr.write('d')"), "b"),
    relay.line("stdout", "start"),
  ]);
  await relay.finish();
  expect(writesWhileFull).toBe(0);
  expect([...out.read().toString()].sort()).toEqual([..."start\nabcd"].sort());
});

it("shares one exact byte allowance across progress markers, workers and channels", async () => {
  const out = sink();
  const err = sink();
  const relay = createWorkerOutputRelay({ stdout: out.stream, stderr: err.stream, maxOutputBytes: 7 });
  await relay.line("stdout", "go");
  await relay.watch(child("process.stdout.write('ab'); process.stderr.write('cd')"), "one");
  await expect(relay.watch(child("process.stderr.write('over')"), "two")).rejects.toThrow(/allowance[^\n]*\nover/);
  await expect(relay.finish()).rejects.toThrow(/allowance/);
  expect(out.read().toString()).toBe("go\nab");
  expect(err.read().toString()).toBe("cd");
});

it("propagates a failing child with its complete final bounded diagnostic", async () => {
  const out = sink();
  const err = sink(10);
  const relay = createWorkerOutputRelay({ stdout: out.stream, stderr: err.stream, maxOutputBytes: 1000, tailCodeUnits: 6 });
  await expect(relay.watch(child("process.stderr.write('early/final!'); process.exitCode=7"), "seed 4"))
    .rejects.toThrow("seed 4 failed (7)\nfinal!");
  await relay.finish();
  expect(err.read().toString()).toBe("early/final!");
});

it("fails output delivery on a broken console without hanging other pipes", async () => {
  const bad = new Writable({ highWaterMark: 1, write(_data, _encoding, cb) { cb(new Error("sink failure")); } });
  const relay = createWorkerOutputRelay({ stdout: bad, stderr: sink(15).stream, maxOutputBytes: 1000 });
  await expect(relay.watch(child("process.stdout.write('a'); process.stderr.write('b')"), "seed 2"))
    .rejects.toThrow("sink failure");
  await expect(relay.finish()).rejects.toThrow("sink failure");
});

it("enforces the shared budget in the real plan-only runner without spawning a career", () => {
  const plan = (limit: string) => spawnSync(process.execPath, ["scripts/run-long-career-release-soak.mjs"], {
    encoding: "utf8",
    env: { ...process.env, SOAK_PLAN_ONLY: "true", SOAK_MAX_OUTPUT_BYTES: limit, SOAK_CANDIDATE_SHA: undefined,
      RELEASE_CANDIDATE_SHA: undefined, GITHUB_SHA: undefined, SOAK_REQUIRE_CLEAN_CANDIDATE: "false" },
  });
  const ok = plan("67108864");
  expect(ok.status, ok.stderr).toBe(0);
  expect(JSON.parse(ok.stdout.slice("SOAK_RELEASE_PLAN ".length)).executionIdentity.maxOutputBytes).toBe(67108864);
  const over = plan("1");
  expect(over.status).toBe(1);
  expect(Buffer.byteLength(over.stdout) + Buffer.byteLength(over.stderr)).toBeLessThanOrEqual(1);
  const invalid = plan("0");
  expect(invalid.status).toBe(1);
  expect(invalid.stderr).toContain("SOAK_MAX_OUTPUT_BYTES");
});
