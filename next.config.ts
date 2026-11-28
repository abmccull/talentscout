import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { withSentryConfig } from "@sentry/nextjs/config";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  experimental: {
    // The app has a large client-only workspace graph. Build each webpack
    // compiler in its own isolated worker and serialize static export work so
    // Windows/synced workspaces cannot race route-manifest writes.
    webpackBuildWorker: true,
    cpus: 1,
  },
  env: {
    // Compile the test bridge away unless build:e2e explicitly opts in.
    NEXT_PUBLIC_ENABLE_E2E_BRIDGE:
      process.env.NEXT_PUBLIC_ENABLE_E2E_BRIDGE ?? "false",
  },
};

const configured = withNextIntl(nextConfig);
const uploadSourceMaps = process.env.TALENTSCOUT_UPLOAD_SOURCEMAPS === "true";
if (uploadSourceMaps && ["SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT", "NEXT_PUBLIC_BUILD_VERSION"]
  .some((name) => !process.env[name]?.trim())) {
  throw new Error("Tagged source-map uploads require the Sentry token, organization, project and exact build SHA.");
}
export default uploadSourceMaps
  ? withSentryConfig(configured, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      release: { name: process.env.NEXT_PUBLIC_BUILD_VERSION, setCommits: false, finalize: false },
      telemetry: false,
      sourcemaps: { deleteSourcemapsAfterUpload: true },
    })
  : configured;
