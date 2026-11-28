import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const policy: string[] = JSON.parse(readFileSync(resolve("electron/production-csp.json"), "utf8"));
const script = resolve("scripts/check-renderer-reporting.mjs");

describe("shipping renderer policy", () => {
  it("binds the meta tag and Electron response header to the same allowed sources", () => {
    expect(readFileSync(resolve("scripts/seal-renderer-csp.mjs"), "utf8")).toContain('from "../electron/renderer-csp.cjs"');
    expect(readFileSync(resolve("electron/main.js"), "utf8")).toContain('require("./renderer-csp.cjs")');
    expect(policy.find((rule) => rule.startsWith("script-src "))).not.toContain("'unsafe-inline'");
    const sources = policy.join(" ").split(/\s+/);
    for (const forbidden of ["'unsafe-eval'", "file:", "*", "https:", "wss:"]) expect(sources).not.toContain(forbidden);
    expect(policy).toContain("worker-src 'self' app: blob:");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("form-action 'self'");
  });

  it("seals page-specific hashes over actual inline bootstrap text, including redirects and error pages", () => {
    const dir = mkdtempSync(join(tmpdir(), "ts-csp-build-"));
    try {
      const bootstrap = 'self.boot("&amp;")\r\n';
      const pages = { "index.html": bootstrap, "404.html": "self.missing()", "play.html": "self.play()" };
      for (const [name, code] of Object.entries(pages)) {
        writeFileSync(join(dir, name), `<html><head><meta charSet="utf-8"/><script src="/app.js"></script></head><body><script>${code}</script></body></html>`);
      }
      const seal = () => spawnSync(process.execPath, [resolve("scripts/seal-renderer-csp.mjs"), dir], { encoding: "utf8" });
      const result = seal();
      expect(result.status, result.stderr).toBe(0);
      const manifest = JSON.parse(readFileSync(join(dir, "renderer-script-hashes.json"), "utf8"));
      for (const [name, code] of Object.entries(pages)) {
        const hash = "sha256-" + createHash("sha256").update(code.replace(/\r\n/g, "\n")).digest("base64");
        expect(manifest[name]).toEqual([hash]);
        const html = readFileSync(join(dir, name), "utf8");
        expect(html).toContain(`script-src 'self' app: '${hash}';`);
        expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script"));
        expect(html).toContain(`<script>${code}</script>`);
      }
      expect(seal().status).toBe(0);
      expect(readFileSync(join(dir, "play.html"), "utf8").match(/data-talentscout-csp="sealed"/g)).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["https://abc123@o9.ingest.sentry.io/1234", true],
    ["https://abc123@o9.ingest.us.sentry.io/1234", true],
    ["https://o9.ingest.sentry.io/1234", false],
    ["https://abc123@o9.ingest.sentry.io/", false],
    ["https://abc123@invalid.example/1234", false],
    ["not-a-url", false],
  ] as const)("checks DSN validity without logging its value (%s)", (dsn, valid) => {
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, NEXT_PUBLIC_SENTRY_DSN: dsn }, encoding: "utf8",
    });
    expect(result.status === 0).toBe(valid);
    expect(result.stderr).not.toContain(dsn);
  });

  it("rejects a map anywhere inside the packaged export", () => {
    const cwd = mkdtempSync(join(tmpdir(), "ts-private-maps-"));
    try {
      const folder = join(cwd, "out", "_next", "static", "chunks");
      mkdirSync(folder, { recursive: true });
      expect(spawnSync(process.execPath, [script, "--check-export"], { cwd }).status).toBe(0);
      writeFileSync(join(folder, "app.js.map"), "{}");
      expect(spawnSync(process.execPath, [script, "--check-export"], { cwd }).status).not.toBe(0);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
