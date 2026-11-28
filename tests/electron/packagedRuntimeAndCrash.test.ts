import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { rendererDiagnosticTags, setRendererDiagnosticContext } from "@/lib/rendererDiagnostics";

const require = createRequire(import.meta.url);
const { recordCrash } = require("../../electron/crash-log.js");
const packageSteamRuntime = require("../../scripts/package-steam-runtime.cjs");
const directories: string[] = [];
async function isolatedDirectory() {
  const directory = await mkdtemp(join(tmpdir(), "talentscout-runtime-"));
  directories.push(directory);
  return directory;
}
afterEach(async () => {
  vi.unstubAllEnvs();
  setRendererDiagnosticContext({});
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

it("rotates the local crash log and records only allowed process details", async () => {
  const directory = await isolatedDirectory();
  const log = join(directory, "main-crash.log");
  const previous = "a".repeat(64 * 1024);
  await writeFile(log, previous);
  recordCrash(directory, "renderer-gone", { exitCode: 137, reason: "oom", message: "private account" });
  expect(await readFile(log + ".1", "utf8")).toBe(previous);
  const entry = JSON.parse(await readFile(log, "utf8"));
  expect(entry).toEqual({ at: expect.any(String), exitCode: 137, reason: "oom", kind: "renderer-gone" });
  recordCrash(directory, "private account", {});
  expect((await readFile(log, "utf8")).trim().split("\n")).toHaveLength(1);
});

it("includes documented renderer tags and drops user text and unrecognized codes", () => {
  setRendererDiagnosticContext({ screen: "dashboard", season: 2, week: 4, workerRoute: "worker", specialization: "youth" });
  expect(rendererDiagnosticTags("QuotaExceededError")).toEqual({
    runtime: "renderer", screen: "dashboard", season: "2", week: "4",
    workerRoute: "worker", specialization: "youth", errorCode: "QuotaExceededError",
  });
  setRendererDiagnosticContext({ screen: "Private name", season: -1, week: 199, workerRoute: "private/path", specialization: "private" });
  expect(rendererDiagnosticTags("private details")).toEqual({ runtime: "renderer" });
});

it.each([
  ["win32", "win64", "steam_api64.dll"], ["linux", "linux64", "libsteam_api.so"], ["darwin", "osx", "libsteam_api.dylib"],
])("requires the provisioned library in the native loader directory on %s", async (platform, folder, library) => {
  const dir = await isolatedDirectory();
  const projectDir = join(dir, "provisioned");
  const resources = platform === "darwin" ? join(dir, "TalentScout.app", "Contents", "Resources") : join(dir, "resources");
  const dist = join(resources, "app.asar.unpacked", "node_modules", "steamworks.js", "dist");
  const target = join(dist, folder, library);
  await mkdir(join(dist, folder), { recursive: true });
  await mkdir(projectDir);
  await writeFile(target, "bundled library");
  const context = { electronPlatformName: platform, appOutDir: dir, packager: { projectDir, appInfo: { productFilename: "TalentScout" } } };
  vi.stubEnv("REQUIRE_STEAM_SDK", "true");
  await expect(packageSteamRuntime(context)).rejects.toMatchObject({ code: "ENOENT" });
  await writeFile(join(projectDir, library), "provisioned SDK");
  await packageSteamRuntime(context);
  expect(await readFile(target, "utf8")).toBe("provisioned SDK");
  await mkdir(join(dist, "other-platform"));
  await expect(packageSteamRuntime(context)).rejects.toThrow("Unexpected Steam binding");
});
