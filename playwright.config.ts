import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: 3,
  reporter: "list",
  use: {
    baseURL: "http://localhost:4199/",
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: { args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] },
  },
  webServer: {
    command: "npx vite preview --outDir dist-test --port 4199 --strictPort",
    url: "http://localhost:4199/",
    reuseExistingServer: false,
  },
});
