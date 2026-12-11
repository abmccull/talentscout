import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import htmlParser from "next/dist/compiled/node-html-parser/index.js";
import renderer from "../electron/renderer-csp.cjs";

export async function sealRendererExport(root, options = {}) {
  const target = options.target ?? "default";
  const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(".html")).sort();
  if (!files.includes("play.html") && !files.includes("play/index.html")) {
    throw new Error("Static export is missing play.html");
  }
  const manifests = {};
  for (const file of files) {
    const path = resolve(root, file);
    let html = await readFile(path, "utf8");
    const document = htmlParser.parse(html);
    const hashes = [...new Set(document.querySelectorAll("script")
      .filter((script) => !script.hasAttribute("src"))
      .map((script) => "sha256-" + createHash("sha256").update(script.rawText.replace(/\r\n?/g, "\n")).digest("base64")))].sort();
    manifests[relative(root, path).replaceAll("\\", "/")] = hashes;
    // Insert before preloads and executable scripts without reserializing any
    // script or hydration payload. Keep the character encoding first.
    html = html.replace(/<meta data-talentscout-csp="sealed"[^>]*>/g, "");
    const start = /<head>(?:<meta\s+charset="[^"]*"\s*\/?>)?/i;
    if (!start.test(html)) throw new Error(`Missing head in ${file}`);
    const meta = `<meta data-talentscout-csp="sealed" http-equiv="Content-Security-Policy" content="${renderer.rendererCsp(hashes, false, target)}"/>`;
    await writeFile(path, html.replace(start, (head) => head + meta));
  }
  await writeFile(resolve(root, "renderer-script-hashes.json"), JSON.stringify(manifests) + "\n");
  return manifests;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const targetFlag = args.find((arg) => arg.startsWith("--target="));
  const target = targetFlag ? targetFlag.slice("--target=".length) : "default";
  const rootArg = args.find((arg) => !arg.startsWith("--")) ?? "out";
  const pages = await sealRendererExport(resolve(rootArg), { target });
  console.info(`Sealed bootstrap CSP (${target}) on ${Object.keys(pages).length} exported HTML routes.`);
}
