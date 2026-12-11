import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mobileDir = resolve(repositoryRoot, "out-mobile");

// Keep the complete offline mobile payload well under Apple's cellular download
// friction threshold and Google Play's base AAB cap without requiring asset packs.
const MAXIMUM_MOBILE_PAYLOAD_BYTES = 95 * 1024 * 1024; // 95 MiB hard ceiling

async function walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

const files = await walkFiles(mobileDir);
const relFiles = files.map((file) => relative(mobileDir, file).replaceAll("\\", "/"));

for (const required of ["index.html", "play/index.html", "privacy/index.html", "renderer-script-hashes.json"]) {
  if (!relFiles.includes(required)) {
    throw new Error(`Mobile export is missing required route/file: ${required}`);
  }
}

const forbiddenSteamFiles = relFiles.filter((file) => file.startsWith("images/steam/"));
if (forbiddenSteamFiles.length > 0) {
  throw new Error(`Mobile export still contains desktop-only Steam assets (${forbiddenSteamFiles.length} files).`);
}

let totalBytes = 0;
for (const file of files) {
  totalBytes += (await stat(file)).size;
}

if (totalBytes > MAXIMUM_MOBILE_PAYLOAD_BYTES) {
  throw new Error(
    `Mobile payload is ${(totalBytes / (1024 * 1024)).toFixed(2)} MiB; `
    + `budget ceiling is ${(MAXIMUM_MOBILE_PAYLOAD_BYTES / (1024 * 1024)).toFixed(2)} MiB.`,
  );
}

// Verify every mobile HTML page is sealed with Capacitor-compatible CSP and zero unsafe-eval.
for (const htmlFile of relFiles.filter((file) => file.endsWith(".html"))) {
  const html = await readFile(resolve(mobileDir, htmlFile), "utf8");
  const cspMatch = /<meta data-talentscout-csp="sealed" http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
  if (!cspMatch) {
    throw new Error(`Missing sealed mobile CSP meta tag in ${htmlFile}`);
  }
  const csp = cspMatch[1];
  if (!csp.includes("capacitor:") || !csp.includes("https://localhost")) {
    throw new Error(`Sealed CSP in ${htmlFile} is missing Capacitor iOS/Android origins.`);
  }
  if (csp.includes("unsafe-eval")) {
    throw new Error(`Sealed CSP in ${htmlFile} must not permit unsafe-eval.`);
  }
}

// Verify the E2E bridge is completely stripped from mobile shipping JS chunks.
for (const jsFile of relFiles.filter((file) => file.startsWith("_next/static/") && file.endsWith(".js"))) {
  const contents = await readFile(resolve(mobileDir, jsFile), "utf8");
  if (contents.includes("__GAME_STORE__")) {
    throw new Error(`Mobile shipping JS chunk contains E2E bridge symbol __GAME_STORE__: ${jsFile}`);
  }
}

console.info(
  `MOBILE_BUNDLE_BUDGET_PASS files=${files.length} `
  + `totalMiB=${(totalBytes / (1024 * 1024)).toFixed(2)} `
  + `budgetMiB=${(MAXIMUM_MOBILE_PAYLOAD_BYTES / (1024 * 1024)).toFixed(2)}`,
);
