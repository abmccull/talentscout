import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const slots = [
  { name: "header", width: 920, height: 430, titleWidth: 710 },
  { name: "small", width: 462, height: 174, titleWidth: 406 },
  { name: "main", width: 1232, height: 706, titleWidth: 930 },
  { name: "vertical", width: 748, height: 896, titleWidth: 664 },
  { name: "library", width: 600, height: 900, titleWidth: 540, file: "steam-library-capsule-v2.png" },
];

async function reviewedSource(directory, name, hash) {
  const source = await readFile(join(directory, name));
  if (createHash("sha256").update(source).digest("hex") !== hash) {
    throw new Error("Review the changed capsule source before generating store assets: " + name);
  }
  return source;
}

export async function generateStoreCapsules(root) {
  const directory = join(root, "public/images/steam");
  const source = await reviewedSource(directory, "steam-store-hero-v2.png",
    "7b7f78cc0d2d4e0303a588a6a1aa45c2fe3a3c376aac0beeb9c09e4486ec8347");
  const title = await reviewedSource(join(root, "scripts/art"), "talentscout-wordmark.png",
    "5a8ab54da2390887aa3fda87b3f4b493e52e322359023f4cbc7c58b75873a2b3");
  await sharp({ create: {
    width: 1280, height: 720, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 },
  } })
    .composite([{ input: title, gravity: "centre" }])
    .png({ compressionLevel: 9 })
    .toFile(join(directory, "steam-logo-transparent.png"));

  for (const { name, width, height, titleWidth, file } of slots) {
    const cropWidth = Math.round(1240 * width / height);
    const left = Math.max(0, Math.min(3840 - cropWidth, Math.round(1530 - cropWidth * 0.4)));
    const resizedTitle = await sharp(title).resize({ width: titleWidth }).png().toBuffer();
    const titleHeight = Math.round(titleWidth * 144 / 1142);
    const titleTop = Math.min(Math.round(height * 0.70), height - titleHeight - Math.round(height * 0.09));
    const shade = Buffer.from(`<svg width="${width}" height="${height}">
      <defs><linearGradient id="shade" x1="0" x2="0" y1="0" y2="1">
        <stop offset=".4" stop-color="#08110d" stop-opacity="0"/>
        <stop offset="1" stop-color="#08110d" stop-opacity=".93"/>
      </linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#shade)"/>
    </svg>`);
    await sharp(source)
      .extract({ left, top: 0, width: cropWidth, height: 1240 })
      .resize(width, height)
      .composite([{ input: shade }, {
        input: resizedTitle, left: Math.round((width - titleWidth) / 2), top: titleTop,
      }])
      .png({ compressionLevel: 9 })
      .toFile(join(directory, file ?? "steam-" + name + "-capsule.png"));
  }
}
