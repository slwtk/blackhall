import { defineConfig } from "astro/config";
import config from "../../astro.config.mjs";

export default defineConfig({
  ...config,
  srcDir: "./tests/fixtures/site",
  outDir: "./output/playwright/fixture-dist",
});
