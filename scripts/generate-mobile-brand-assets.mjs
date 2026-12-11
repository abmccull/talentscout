import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceBadge = resolve(root, "public/images/branding/icon-whistle-badge.png");
const BG = { r: 16, g: 20, b: 17, alpha: 1 }; // #101411

async function writeOpaqueIcon(outPath, size) {
  await mkdir(dirname(outPath), { recursive: true });
  await sharp(sourceBadge)
    .resize(size, size, { fit: "cover" })
    .flatten({ background: BG })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function writeRoundIcon(outPath, size) {
  await mkdir(dirname(outPath), { recursive: true });
  const mask = Buffer.from(
    `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#ffffff"/></svg>`,
  );
  await sharp(sourceBadge)
    .resize(size, size, { fit: "cover" })
    .composite([{ input: mask, blend: "dest-in" }])
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function writeAdaptiveForeground(outPath, size) {
  await mkdir(dirname(outPath), { recursive: true });
  // Adaptive icon safe zone is the center 66% (72/108dp). Keep artwork nicely framed.
  const inset = Math.round(size * 0.64);
  const badge = await sharp(sourceBadge)
    .resize(inset, inset, { fit: "contain" })
    .png()
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 4, background: { r: 16, g: 20, b: 17, alpha: 0 } },
  })
    .composite([{ input: badge, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function writeSplash(outPath, width, height) {
  await mkdir(dirname(outPath), { recursive: true });
  const badgeSize = Math.round(Math.min(width, height) * 0.32);
  const badge = await sharp(sourceBadge)
    .resize(badgeSize, badgeSize, { fit: "contain" })
    .png()
    .toBuffer();
  await sharp({
    create: { width, height, channels: 4, background: BG },
  })
    .composite([{ input: badge, gravity: "center" }])
    .flatten({ background: BG })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function main() {
  // iOS AppIcon (1024x1024 opaque — App Store rejects alpha channel)
  await writeOpaqueIcon(
    resolve(root, "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png"),
    1024,
  );

  // iOS universal launch splash variants (2732x2732)
  for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) {
    await writeSplash(
      resolve(root, "ios/App/App/Assets.xcassets/Splash.imageset", name),
      2732,
      2732,
    );
  }

  // Android mipmap launcher icons + adaptive foregrounds
  const androidIcons = [
    ["mdpi", 48, 108],
    ["hdpi", 72, 162],
    ["xhdpi", 96, 216],
    ["xxhdpi", 144, 324],
    ["xxxhdpi", 192, 432],
  ];
  for (const [density, iconPx, fgPx] of androidIcons) {
    const dir = resolve(root, `android/app/src/main/res/mipmap-${density}`);
    await writeOpaqueIcon(resolve(dir, "ic_launcher.png"), iconPx);
    await writeRoundIcon(resolve(dir, "ic_launcher_round.png"), iconPx);
    await writeAdaptiveForeground(resolve(dir, "ic_launcher_foreground.png"), fgPx);
  }

  // Android splash drawables (default + portrait + landscape densities)
  const androidSplashes = [
    ["drawable/splash.png", 480, 320],
    ["drawable-port-mdpi/splash.png", 320, 480],
    ["drawable-port-hdpi/splash.png", 480, 800],
    ["drawable-port-xhdpi/splash.png", 720, 1280],
    ["drawable-port-xxhdpi/splash.png", 960, 1600],
    ["drawable-port-xxxhdpi/splash.png", 1280, 1920],
    ["drawable-land-mdpi/splash.png", 480, 320],
    ["drawable-land-hdpi/splash.png", 800, 480],
    ["drawable-land-xhdpi/splash.png", 1280, 720],
    ["drawable-land-xxhdpi/splash.png", 1600, 960],
    ["drawable-land-xxxhdpi/splash.png", 1920, 1280],
  ];
  for (const [relPath, width, height] of androidSplashes) {
    await writeSplash(resolve(root, "android/app/src/main/res", relPath), width, height);
  }

  console.info("MOBILE_BRAND_ASSETS_GENERATED ios=4 android=26");
}

await main();
