import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import sharp from "sharp";
import { generateStoreCapsules } from "./lib/steamStoreCapsules.mjs";

const root = resolve(process.cwd());
const argumentsByName = Object.fromEntries(
  process.argv.slice(2).map((argument) => {
    const separator = argument.indexOf("=");
    return separator > 0
      ? [argument.slice(0, separator), argument.slice(separator + 1)]
      : [argument, "true"];
  }),
);
const wideSourceArgument = argumentsByName["--wide-source"] ?? "";
const portraitSourceArgument = argumentsByName["--portrait-source"] ?? "";
// Store capsules, the library capsule and logo use checked-in reviewed artwork.
if (!wideSourceArgument && !portraitSourceArgument) {
  await generateStoreCapsules(root);
  process.exit(0);
}
if (!wideSourceArgument || !portraitSourceArgument) {
  throw new Error("Provide --wide-source=<png> and --portrait-source=<png>");
}
if (!isAbsolute(wideSourceArgument) || !isAbsolute(portraitSourceArgument)) {
  throw new Error("Steam store art source paths must be absolute files");
}
const wideSource = resolve(wideSourceArgument);
const portraitSource = resolve(portraitSourceArgument);

const expectedSourceHashes = new Map([
  [wideSource, "ad833fdbcc9a818b79cf3640f76a9523f08b72fda5d725224d2d2a656c88464f"],
  [portraitSource, "c80b36440e09917e8085804a9628eda17d18de3c0c6a7284de26bf69c64d5735"],
]);

async function sha256(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

for (const [sourcePath, expectedHash] of expectedSourceHashes) {
  const actualHash = await sha256(sourcePath);
  if (actualHash !== expectedHash) {
    throw new Error(`Steam store art source hash mismatch for ${sourcePath}: ${actualHash}`);
  }
}

const outputDirectory = resolve(root, "public/images/steam");
await mkdir(outputDirectory, { recursive: true });

async function background(source, width, height, options = {}) {
  const { position = "centre", darken = 0 } = options;
  let pipeline = sharp(source).resize(width, height, { fit: "cover", position });
  if (darken > 0) pipeline = pipeline.modulate({ brightness: 1 - darken });
  return pipeline.png({ compressionLevel: 9 }).toBuffer();
}

async function writeArtwork(source, outputName, width, height, options = {}) {
  const base = await background(source, width, height, options);
  await sharp(base)
    .png({ compressionLevel: 9 })
    .toFile(resolve(outputDirectory, outputName));
}

await writeArtwork(wideSource, "steam-store-hero-v2.png", 3840, 1240, {
  position: "centre",
  darken: 0.06,
});
await writeArtwork(wideSource, "steam-library-hero.png", 3840, 1240, {
  position: "centre",
  darken: 0.12,
});
await writeArtwork(wideSource, "steam-page-background.png", 1438, 810, {
  position: "centre",
  darken: 0.32,
});
const expectedOutputHashes = {
  "steam-library-hero.png": "725640c40a097befd5c20f590b82ca322c27a1d01979a935d0243f3a6fb7ec81",
  "steam-page-background.png": "05ea5db649485bf75b94027903000131534afd6b326d812af832682be92c6684",
  "steam-store-hero-v2.png": "7b7f78cc0d2d4e0303a588a6a1aa45c2fe3a3c376aac0beeb9c09e4486ec8347",
};

for (const [fileName, expectedHash] of Object.entries(expectedOutputHashes)) {
  const actualHash = await sha256(resolve(outputDirectory, fileName));
  if (actualHash !== expectedHash) {
    throw new Error(`Steam store art output hash mismatch for ${fileName}: ${actualHash}`);
  }
}

await generateStoreCapsules(root);
console.info("STEAM_STORE_ART_GENERATED 9");
