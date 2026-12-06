import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const exported = join(root, "out");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const review = JSON.parse(await readFile(join(root, "docs/release/caveat-source-provenance.json"), "utf8"));
const fonts = join(exported, "_next/static/media");
const candidates = (await readdir(fonts)).filter((name) => name.endsWith(".ttf"));
const hashes = await Promise.all(candidates.map(async (name) => digest(await readFile(join(fonts, name)))));
if (!hashes.includes(review.font.sha256)) {
  throw new Error("The static export is missing the reviewed Caveat font.");
}
const license = await readFile(join(exported, "licenses/Caveat-OFL.txt"));
if (digest(license) !== review.notice.sha256) {
  throw new Error("The exported Caveat license differs from the original license in its source record.");
}
const notice = await readFile(join(exported, "licenses/THIRD-PARTY-NOTICES.txt"), "utf8");
if (!notice.includes("The Caveat Project Authors") || !notice.includes("Caveat-OFL.txt")) {
  throw new Error("The exported third-party notice must credit the Caveat authors and identify the license.");
}
console.info("Verified the exported Caveat font, original license and attribution.");
