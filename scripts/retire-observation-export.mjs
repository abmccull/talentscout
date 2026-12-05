import { lstat, readdir, readFile, realpath, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { retiredObservationAssets } from "./packaged-runtime-boundary.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "out");

// Next copies public/ before static export. Remove only known shipping copies,
// never the source, and reject any newly added observation assets or renderer.
export async function verifyFieldworkExport(directory = root) {
  const actual = await realpath(directory);
  if (actual !== resolve(directory)) throw new Error("Refusing a redirected static-export directory");
  await readFile(join(actual, "play.html"), "utf8");
  for (const asset of retiredObservationAssets) {
    const file = join(actual, asset);
    const stat = await lstat(file).catch(error => { if (error.code !== "ENOENT") throw error; });
    if (!stat) continue;
    if (!stat.isFile() || await realpath(file) !== file) throw new Error("Unexpected static asset path: " + file);
    await unlink(file);
  }
  for (const entry of await readdir(actual, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    if (path.startsWith(join(actual, "models", "touchline") + (process.platform === "win32" ? "\\" : "/"))) {
      throw new Error("Retired observation model or texture in static export: " + path);
    }
    if (!entry.name.endsWith(".js")) continue;
    const chunk = await readFile(path, "utf8");
    if (["footballer-v1.glb", "sideline-v1.glb", "touchline-film-canvas", "WebGLRenderer: Error creating WebGL context"].some(marker => chunk.includes(marker))) {
      throw new Error("A playable route still loads the retired match renderer: " + path);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await verifyFieldworkExport();
}
