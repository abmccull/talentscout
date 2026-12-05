import { defineConfig, mergeConfig } from "vitest/config";
import base from "../vitest.config";
const config = mergeConfig(base, defineConfig({ test: {
  env: { NEXT_PUBLIC_YOUTH_EARLY_ACCESS: "false", NEXT_PUBLIC_DEMO: "false" },
  maxWorkers: 1, testTimeout: 7_200_000,
} }));
// mergeConfig concatenates include globs. This study should import only the fieldwork harness.
config.test!.include = ["scripts/audit-fieldwork-variety.proof.ts"];
export default config;
