"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const runtimes = {
  win32: ["win64", "steam_api64.dll"],
  linux: ["linux64", "libsteam_api.so"],
  darwin: ["osx", "libsteam_api.dylib"],
};

/** Runs before signing. Put the verified SDK next to the binding that actually loads it. */
module.exports = async function packageSteamRuntime(context) {
  const platform = context.electronPlatformName;
  const [folder, library] = runtimes[platform];
  const resources = platform === "darwin"
    ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, "Contents", "Resources")
    : path.join(context.appOutDir, "resources");
  const dist = path.join(resources, "app.asar.unpacked", "node_modules", "steamworks.js", "dist");
  const source = path.join(context.packager.projectDir, library);
  const target = path.join(dist, folder, library);
  const actualFolders = await fs.readdir(dist);
  if (actualFolders.some((name) => name !== folder)) throw new Error(`Unexpected Steam binding for ${platform}`);
  await fs.access(target);
  try {
    await fs.copyFile(source, target);
  } catch (error) {
    if (error.code !== "ENOENT" || process.env.REQUIRE_STEAM_SDK === "true") throw error;
    console.info("Using the bundled Steam library for a local verification build.");
  }
};
