import { defineConfig, devices } from "@playwright/test";

const e2ePort = Number(process.env.PLAYWRIGHT_PORT ?? "3000");
const e2eBuildDir = process.env.PLAYWRIGHT_BUILD_DIR ?? "out-e2e";
const e2eBaseUrl = `http://127.0.0.1:${e2ePort}`;

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 1,
  workers: 1,
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR ?? "test-results",
  reporter: [["html", {
    open: "never",
    outputFolder: process.env.PLAYWRIGHT_HTML_OUTPUT_DIR ?? "playwright-report",
  }], ["list"]],
  timeout: 60_000,

  use: {
    baseURL: e2eBaseUrl,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "on-first-retry",
    navigationTimeout: 60_000,
  },

  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
          ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } }
          : {}),
      },
    },
  ],

  webServer: {
    command: `node scripts/serve-static.mjs --dir "${e2eBuildDir}" --port ${e2ePort} --require-e2e-bridge`,
    url: e2eBaseUrl,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
