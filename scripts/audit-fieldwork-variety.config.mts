import { defineConfig, mergeConfig } from "vitest/config";
import base from "../vitest.config";
export default mergeConfig(base, defineConfig({ test: {
  env: { NEXT_PUBLIC_YOUTH_EARLY_ACCESS: "false", NEXT_PUBLIC_DEMO: "false" },
  include: ["scripts/audit-fieldwork-variety.proof.ts"], maxWorkers: 1, testTimeout: 7_200_000,
} }));
