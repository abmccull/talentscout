import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function isRendererDsn(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === "https:" && /^[a-z0-9]+$/i.test(url.username) && !url.password
    && !url.port && !url.search && !url.hash && /^\/[1-9]\d*\/?$/.test(url.pathname)
    && /^[a-z0-9-]+\.ingest(?:\.us)?\.sentry\.io$/i.test(url.hostname);
}

export async function assertPrivateMaps(directory) {
  for (const entry of await readdir(directory, { recursive: true })) {
    if (entry.endsWith(".map")) throw new Error(`Source map reached the shipping export: ${entry}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--check-export") await assertPrivateMaps("out");
  else if (!isRendererDsn(process.env.NEXT_PUBLIC_SENTRY_DSN)) {
    throw new Error("A tagged build requires a public Sentry HTTPS DSN on a configured ingest host with a project ID.");
  }
}
