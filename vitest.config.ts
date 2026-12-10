import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    setupFiles: ["tests/setupPortraitRuntime.ts"],
    include: [
      "tests/**/*.test.ts",
      "src/engine/career/seasonReviewContext.test.ts",
      "src/components/game/evidence/**/*.test.ts",
    ],
    coverage: { enabled: false },
  },
});
