import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { verifyFieldworkExport } from "../../scripts/retire-observation-export.mjs";
import { retiredObservationAssets } from "../../scripts/packaged-runtime-boundary.mjs";

it("removes retired export copies and detects reachable renderer code or new models", async () => {
  const root = await mkdtemp(join(tmpdir(), "ts-field-export-"));
  const write = async (name: string, content: string) => {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), content);
  };
  try {
    await write("play.html", "<html></html>");
    await write("images/backgrounds/park.webp", "ground photo");
    for (const asset of retiredObservationAssets) await write(asset, "archived art");
    await verifyFieldworkExport(root);
    for (const asset of retiredObservationAssets) await expect(readFile(join(root, asset))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(root, "images/backgrounds/park.webp"), "utf8")).toBe("ground photo");
    await write("_next/static/chunks/stale.js", "fetch('/models/touchline/footballer-v1.glb')");
    await expect(verifyFieldworkExport(root)).rejects.toThrow("retired match renderer");
    await write("_next/static/chunks/stale.js", "export const screen='fieldwork'");
    await write("models/touchline/new-mesh.glb", "model");
    await expect(verifyFieldworkExport(root)).rejects.toThrow("Retired observation model");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
