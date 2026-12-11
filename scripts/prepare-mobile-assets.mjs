import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { sealRendererExport } from "./seal-renderer-csp.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = resolve(repositoryRoot, "out");
const mobileDir = resolve(repositoryRoot, "out-mobile");

const EXCLUDED_PREFIXES = [
  "images/steam",
  "images/steam/",
];

function shouldInclude(src) {
  const rel = relative(sourceDir, src).replaceAll("\\", "/");
  if (!rel) return true;
  return !EXCLUDED_PREFIXES.some((prefix) => rel === prefix || rel.startsWith(`${prefix}/`) || rel.startsWith(prefix));
}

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

async function optimizePngInPlace(filePath, maxWidth) {
  const before = (await stat(filePath)).size;
  const input = await readFile(filePath);
  const metadata = await sharp(input).metadata();
  const pipeline = sharp(input);
  if ((metadata.width ?? 0) > maxWidth) {
    pipeline.resize({ width: maxWidth, withoutEnlargement: true });
  }
  const optimized = await pipeline
    .png({
      palette: true,
      quality: 82,
      compressionLevel: 9,
      effort: 8,
    })
    .toBuffer();

  if (optimized.byteLength < before) {
    await writeFile(filePath, optimized);
    return before - optimized.byteLength;
  }
  return 0;
}

export async function prepareMobileAssets() {
  try {
    await stat(resolve(sourceDir, "play.html"));
  } catch {
    throw new Error("Missing out/play.html. Run `npm run build` before preparing mobile assets.");
  }

  await rm(mobileDir, { recursive: true, force: true });
  await cp(sourceDir, mobileDir, {
    recursive: true,
    filter: shouldInclude,
  });

  // Optimize PNG backgrounds, avatars, and branding in-place (preserving exact
  // filenames referenced across src/ so zero broken image links can occur).
  const allFiles = await walkFiles(mobileDir);
  let savedBytes = 0;
  let optimizedCount = 0;

  for (const file of allFiles) {
    const rel = relative(mobileDir, file).replaceAll("\\", "/");
    if (extname(rel).toLowerCase() !== ".png") continue;

    let maxWidth = 0;
    if (rel.startsWith("images/backgrounds/")) {
      maxWidth = 1280;
    } else if (rel.startsWith("images/avatars/") || rel.startsWith("images/branding/")) {
      maxWidth = 512;
    }
    if (maxWidth === 0) continue;

    const delta = await optimizePngInPlace(file, maxWidth);
    if (delta > 0) {
      savedBytes += delta;
      optimizedCount += 1;
    }
  }

  // Capacitor's embedded static server resolves clean paths (/play, /privacy)
  // via directory index files as well as .html files. Emit both cleanly so
  // Next.js App Router hydration matches /play with zero 404s.
  for (const route of ["play", "privacy"]) {
    const htmlSource = resolve(mobileDir, `${route}.html`);
    const routeDir = resolve(mobileDir, route);
    await mkdir(routeDir, { recursive: true });
    await cp(htmlSource, resolve(routeDir, "index.html"));
  }

  // Ensure the root redirect shell matches the dark game canvas (#101411) so
  // cold launch never flashes white before /play paints.
  const rootIndexPath = resolve(mobileDir, "index.html");
  const rootIndexHtml = await readFile(rootIndexPath, "utf8");
  const styledRootHtml = rootIndexHtml.includes("background:#101411")
    ? rootIndexHtml
    : rootIndexHtml.replace(
        "</head>",
        '<style>html,body{background:#101411;color:#f2f0e8;margin:0}</style></head>',
      );
  await writeFile(rootIndexPath, styledRootHtml, "utf8");

  // Re-seal every exported mobile HTML file with the Capacitor-compatible CSP.
  const manifests = await sealRendererExport(mobileDir, { target: "mobile" });

  let totalBytes = 0;
  for (const file of await walkFiles(mobileDir)) {
    totalBytes += (await stat(file)).size;
  }

  console.info(
    `MOBILE_ASSETS_PREPARED routes=${Object.keys(manifests).length} `
    + `optimizedPngs=${optimizedCount} savedMiB=${(savedBytes / (1024 * 1024)).toFixed(2)} `
    + `totalMiB=${(totalBytes / (1024 * 1024)).toFixed(2)}`,
  );
  return { totalBytes, savedBytes, optimizedCount, routes: Object.keys(manifests) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareMobileAssets();
}
