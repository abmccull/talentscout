import { spawnSync } from "node:child_process";
import { stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skipWebBuild = process.argv.includes("--skip-web-build");

function runNode(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: repositoryRoot,
    env: {
      ...process.env,
      NEXT_PUBLIC_ENABLE_E2E_BRIDGE: "false",
    },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

let hasExistingWebExport = false;
if (skipWebBuild) {
  try {
    await stat(resolve(repositoryRoot, "out", "play.html"));
    hasExistingWebExport = true;
  } catch {
    hasExistingWebExport = false;
  }
}

if (!hasExistingWebExport) {
  runNode(resolve(repositoryRoot, "scripts/build-production.mjs"));
}
runNode(resolve(repositoryRoot, "scripts/prepare-mobile-assets.mjs"));
runNode(resolve(repositoryRoot, "scripts/assert-mobile-bundle-budget.mjs"));
