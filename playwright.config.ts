import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testIgnore: "**/unit/**",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: [
    ["list"],
    ["html", { outputFolder: "output/playwright/report", open: "never" }],
  ],
  outputDir: "output/playwright/test-results",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://127.0.0.1:4342",
    reducedMotion: "reduce",
    trace: "retain-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
  webServer: [
    {
      command: "npm run preview -- --port 4342 --ignore-lock",
      url: "http://127.0.0.1:4342",
      reuseExistingServer: false,
      env: { ASTRO_TELEMETRY_DISABLED: "1" },
    },
    {
      command:
        "astro build --config tests/fixtures/astro.config.mjs && npm run preview -- --config tests/fixtures/astro.config.mjs --port 4344 --ignore-lock",
      url: "http://127.0.0.1:4344/populated/",
      reuseExistingServer: false,
      env: { ASTRO_TELEMETRY_DISABLED: "1" },
    },
  ],
});
