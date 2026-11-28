import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = resolve("scripts/steam-depot.py");
const python = process.platform === "win32" ? "python" : "python3";
const sha = "1".repeat(40);
const roots: string[] = [];
function run(...args: string[]) {
  return spawnSync(python, [script, ...args], { encoding: "utf8" });
}
function write(path: string, data: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ts-depot-"));
  roots.push(root);
  const app = join(root, "signed", "TalentScout.app");
  const framework = join(app, "Contents", "Frameworks", "Game.framework");
  write(join(framework, "Versions", "A", "Game"), "signed binary bytes");
  write(join(root, "dist", "win-unpacked", "game.exe"), "win");
  write(join(root, "dist", "linux-unpacked", "game"), "linux");
  return { root, app, framework, archive: join(root, "steam-macos.tar.gz"), depot: join(root, "steam-stage", "macos"), report: join(root, "inventory.json") };
}
afterEach(() => { while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true }); });

describe("release depot transport", () => {
  it("restores the Linux binary with its original launch permissions alongside another depot", () => {
    const f = fixture();
    const original = join(f.root, "signed", "linux-unpacked");
    const destination = join(f.root, "dist", "linux-unpacked");
    renameSync(destination, original);
    chmodSync(join(original, "game"), 0o755);
    const mode = statSync(join(original, "game")).mode & 0o777;
    const archive = join(f.root, "steam-linux.tar.gz");
    for (const args of [["pack-linux", original, archive], ["unpack-linux", archive, dirname(destination)]]) {
      const result = run(...args);
      expect(result.status, result.stderr).toBe(0);
    }
    expect(statSync(join(destination, "game")).mode & 0o777).toBe(mode);
    expect(readFileSync(join(destination, "game"), "utf8")).toBe("linux");
    expect(readFileSync(join(f.root, "dist", "win-unpacked", "game.exe"), "utf8")).toBe("win");
  });

  it("verifies all three exact depots and detects changes to a file or candidate identity", () => {
    const f = fixture();
    for (const args of [["pack", f.app, f.archive], ["unpack", f.archive, f.depot],
      ["inventory", f.root, f.report, sha], ["verify", f.root, f.report, sha]]) {
      const result = run(...args);
      expect(result.status, result.stderr).toBe(0);
    }
    expect(run("verify", f.root, f.report, "2".repeat(40)).status).not.toBe(0);
    write(join(f.root, "dist", "linux-unpacked", "game"), "different");
    expect(run("verify", f.root, f.report, sha).status).not.toBe(0);
    expect(run("unpack", f.archive, f.depot).status).not.toBe(0);
  });

  it("preserves actual framework links and binds their targets to the signed bundle", (context) => {
    const f = fixture();
    const current = join(f.framework, "Versions", "Current");
    try { symlinkSync("A", current, "dir"); }
    catch (error) {
      if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") {
        context.skip("Host requires separate permission for symbolic links");
        return;
      }
      throw error;
    }
    symlinkSync("Versions/Current/Game", join(f.framework, "Game"), "file");
    for (const args of [["pack", f.app, f.archive], ["unpack", f.archive, f.depot], ["inventory", f.root, f.report, sha]]) {
      const result = run(...args);
      expect(result.status, result.stderr).toBe(0);
    }
    const copy = join(f.depot, "TalentScout.app", "Contents", "Frameworks", "Game.framework");
    expect(readlinkSync(join(copy, "Versions", "Current"))).toBe("A");
    expect(readFileSync(join(copy, "Game"), "utf8")).toBe("signed binary bytes");
    const mac = JSON.parse(readFileSync(f.report, "utf8")).depots.find((d: { artifactName: string }) => d.artifactName === "steam-macos");
    expect(mac.files).toContainEqual(expect.objectContaining({ type: "symlink", target: "Versions/Current/Game" }));
    unlinkSync(join(copy, "Game"));
    symlinkSync("Versions/A/Game", join(copy, "Game"), "file");
    expect(run("verify", f.root, f.report, sha).status).not.toBe(0);
    const unrelated = join(f.root, "signed", "adjacent");
    write(unrelated, "another artifact");
    unlinkSync(join(f.framework, "Game"));
    symlinkSync(relative(f.framework, unrelated), join(f.framework, "Game"), "file");
    const rejected = run("pack", f.app, join(f.root, "invalid.tar.gz"));
    expect(rejected.status).not.toBe(0);
    expect(rejected.stderr).toContain("Framework link left its application");
  });
});
