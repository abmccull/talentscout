import path from "node:path";

const electronModules = new Set([
  "main.js", "preload.js", "crash-log.js", "file-io.js", "quit-save-controller.js",
  "save-rating-codec.js", "save-transfer.js", "security.js", "static-response.js", "steam-cloud.js", "steam-build.json",
  "renderer-csp.cjs", "production-csp.json",
]);
const imageDirectories = new Set(["avatars", "backgrounds", "branding", "portraits"]);
export const touchlineTextures = [
  "images/backgrounds/touchline-grass.webp",
  "images/backgrounds/touchline-broadleaf.webp",
  "models/touchline/skies/daylight.webp",
  "models/touchline/skies/overcast.webp",
  "models/touchline/skies/dusk.webp",
];
const touchlineAssets = new Set([
  "out/models/touchline/footballer-v1.glb",
  "out/models/touchline/sideline-v1.glb",
  ...touchlineTextures.map(texture => `out/${texture}`),
]);
const nativeFiles = {
  win32: ["win64", "steam_api64.dll", "steamworksjs.win32-x64-msvc.node"],
  darwin: ["osx", "libsteam_api.dylib", "steamworksjs.darwin-arm64.node", "steamworksjs.darwin-x64.node"],
  linux: ["linux64", "libsteam_api.so", "steamworksjs.linux-x64-gnu.node"],
};

function isRuntimePath(entry, native) {
  if (entry.split("/").some(part => part.startsWith("."))) return false;
  const [root, child, nested, folder, file, ...extra] = entry.split("/");
  if (root === "package.json") return !child;
  if (root === "electron") return !child || (!nested && electronModules.has(child));
  if (root === "out") {
    if (entry.endsWith(".map")) return false;
    if (!child || child === "_next" || child === "audio") return true;
    if (child === "images") return !nested || imageDirectories.has(nested);
    if (child === "models") return ["out/models", "out/models/touchline", "out/models/touchline/skies"].includes(entry) || touchlineAssets.has(entry);
    return !nested && (child === "renderer-script-hashes.json" || /^(?:404|index|play)\.(?:html|txt)$|^favicon\.(?:ico|png)$/.test(child));
  }
  if (root !== "node_modules") return false;
  if (!child) return true;
  if (child !== "steamworks.js") return false;
  if (!nested) return true;
  if (nested !== "dist") return !folder && ["index.js", "package.json", "README.md", "LICENSE"].includes(nested);
  return !folder || (folder === native[0] && (!file || (native.slice(1).includes(file) && !extra.length)));
}

/** Reject unintended payloads even if a packager silently broadens its file matchers. */
export function inspectRuntimeInventory(entries, platform) {
  const native = nativeFiles[platform];
  if (!native) throw new Error(`Unsupported Electron packaging platform: ${platform}`);
  const paths = new Set(entries.map(entry => entry.replaceAll("\\", "/").replace(/^\/+/, "")));
  const required = [
    "package.json", "out/index.html", "out/play.html", "out/404.html", "out/renderer-script-hashes.json", ...touchlineAssets, "node_modules/steamworks.js/index.js",
    ...[...electronModules].map(name => `electron/${name}`),
    ...native.slice(1).map(name => `node_modules/steamworks.js/dist/${native[0]}/${name}`),
  ];
  return {
    unexpected: [...paths].filter(entry => !isRuntimePath(entry, native)).sort(),
    missing: required.filter(entry => !paths.has(entry)).sort(),
  };
}

/**
 * Extract top-level runtime dependencies from electron/asar's entry list.
 * electron/asar has emitted both POSIX and Windows separators across versions
 * and hosts, so package validation must not depend on the build platform.
 */
export function uniqueTopLevelPackages(entries) {
  const packages = new Set();
  for (const entry of entries) {
    const normalized = entry.replaceAll("\\", "/");
    if (!normalized.startsWith("/node_modules/")) continue;
    const segments = normalized.split("/").filter(Boolean);
    if (segments[0] !== "node_modules" || segments.length < 2) continue;
    if (segments[1].startsWith("@") && segments.length >= 3) {
      packages.add(`${segments[1]}/${segments[2]}`);
      continue;
    }
    packages.add(segments[1]);
  }
  return [...packages].sort();
}

export function defaultPackagedAppDirectory(platform, distDirectory = "dist") {
  if (platform === "win32") return path.join(distDirectory, "win-unpacked");
  if (platform === "linux") return path.join(distDirectory, "linux-unpacked");
  if (platform === "darwin") return distDirectory;
  throw new Error(`Unsupported Electron packaging platform: ${platform}`);
}

export function resourceDirectoryCandidates(appDirectory) {
  return [
    path.join(appDirectory, "resources"),
    path.join(appDirectory, "Contents", "Resources"),
  ];
}
