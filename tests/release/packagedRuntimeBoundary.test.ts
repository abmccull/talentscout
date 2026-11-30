import { describe, expect, it } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import {
  defaultPackagedAppDirectory,
  inspectRuntimeInventory,
  resourceDirectoryCandidates,
  touchlineTextures,
  uniqueTopLevelPackages,
} from "../../scripts/packaged-runtime-boundary.mjs";

const require = createRequire(import.meta.url);
const { doMergeConfigs } = require("app-builder-lib/out/util/config/config");
const { getMainFileMatchers } = require("app-builder-lib/out/fileMatcher");
const builderConfig = doMergeConfigs([require("js-yaml").load(readFileSync("electron-builder.yml", "utf8"))]);

describe("packaged runtime dependency boundary", () => {
  it.each(["win", "mac", "linux"])("checks %s file filters after Electron Builder normalizes them", (target) => {
    const root = process.cwd();
    const output = path.resolve(root, "dist");
    const matchers = getMainFileMatchers(root, output, (value: string) => value, builderConfig[target], {
      info: { projectDir: root, buildResourcesDir: "build", config: builderConfig, debugLogger: { isEnabled: false } },
    }, output, false);
    const file = statSync("package.json");
    type Filter = (name: string, stat: typeof file) => boolean;
    const filters: Filter[] = matchers.map((matcher: { createFilter(): Filter }) => matcher.createFilter());
    const includes = (relative: string) => filters.some(filter => filter(path.resolve(root, relative), file));
    for (const name of ["package.json", "electron/main.js", "electron/steam-build.json", "electron/save-rating-codec.js", "electron/renderer-csp.cjs",
      "electron/production-csp.json", "out/renderer-script-hashes.json", "out/404.html", "out/play.html", "out/_next/static/chunks/game.js",
      "out/models/touchline/footballer-v1.glb", "out/models/touchline/sideline-v1.glb",
      ...touchlineTextures.map(texture => `out/${texture}`)]) {
      expect(includes(name), name).toBe(true);
    }
    for (const name of [".env.local", "test-results/.last-run.json", "src/app/play/page.tsx", "out-e2e/play.html",
      "steam_build_output/log.txt", "out/images/steam/steam-main-capsule.png", "out/release-notes.txt",
      "out/.e2e-bridge.json", "out/_next/static/chunks/game.js.map", "out/models/touchline/footballer-source.blend",
      "out/models/touchline/sideline-source.fbx", "out/models/touchline/temp-export.glb", "out/models/touchline/skies/camera-source.exr",
      "out/models/touchline/skies/test.webp"]) {
      expect(includes(name), name).toBe(false);
    }
  });

  it("rejects unintended files at the ASAR boundary, including store art and foreign native bindings", () => {
    const accepted = ["\\electron\\main.js", "/out/play.html", "/out/_next/static/chunks/game.js",
      "/out/images/portraits/profile.webp", "/node_modules/steamworks.js/dist/win64/steam_api64.dll"];
    const unexpected = ["src/user.ts", "test-results/.last-run.json", "out/images/steam/capsule.png",
      "out/_next/static/game.js.map", "out/audio/.env", "electron/release-notes.txt", "out/models/touchline/footballer-source.blend",
      "out/models/touchline/sideline-source.fbx", "out/models/touchline/temp-export.glb", "out/models/touchline/skies/test.webp",
      "node_modules/steamworks.js/dist/win64/steam_api64.lib", "node_modules/steamworks.js/dist/linux64/libsteam_api.so"];
    const inventory = inspectRuntimeInventory([...accepted, ...unexpected], "win32");
    expect(inventory.unexpected).toEqual([...unexpected].sort());
    expect(inventory.missing).toContain("electron/preload.js");
    expect(inventory.missing).toEqual(expect.arrayContaining([
      "electron/renderer-csp.cjs", "electron/production-csp.json", "out/renderer-script-hashes.json", "out/models/touchline/footballer-v1.glb", "out/models/touchline/sideline-v1.glb",
      ...touchlineTextures.map(texture => `out/${texture}`),
    ]));
  });

  it.each([
    ["Windows separators", "\\node_modules\\steamworks.js\\index.js"],
    ["POSIX separators", "/node_modules/steamworks.js/index.js"],
  ])("recognizes the Steam bridge with %s", (_label, entry) => {
    expect(uniqueTopLevelPackages([entry])).toEqual(["steamworks.js"]);
  });

  it("handles scoped packages and ignores non-runtime entries consistently", () => {
    expect(uniqueTopLevelPackages([
      "/out/index.html",
      "/node_modules/@scope/runtime/index.js",
      "\\node_modules\\steamworks.js\\package.json",
      "/node_modules/steamworks.js/index.js",
    ])).toEqual(["@scope/runtime", "steamworks.js"]);
  });

  it("selects native output roots and macOS bundle resources without Windows assumptions", () => {
    expect(defaultPackagedAppDirectory("win32", "dist")).toMatch(/dist[\\/]win-unpacked$/);
    expect(defaultPackagedAppDirectory("linux", "dist")).toMatch(/dist[\\/]linux-unpacked$/);
    expect(defaultPackagedAppDirectory("darwin", "dist")).toBe("dist");
    expect(resourceDirectoryCandidates("dist/mac/TalentScout.app")).toEqual([
      expect.stringMatching(/TalentScout\.app[\\/]resources$/),
      expect.stringMatching(/TalentScout\.app[\\/]Contents[\\/]Resources$/),
    ]);
  });
});
