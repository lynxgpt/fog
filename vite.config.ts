import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative, so the page works at any address it is linked from.
  base: "./",
  worker: { format: "es" },
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
  test: { include: ["tests/unit/**/*.test.ts"] },
});
