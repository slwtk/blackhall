import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "@playwright/test";
import { products } from "../src/data/products.ts";

const photos = products.flatMap((product) => product.photos.slice(0, 1));
const sample = new Set([
  photos.at(0),
  photos.at(Math.floor(photos.length / 2)),
  photos.at(-1),
]);
test(
  "Wildberries CDN serves decodable covers and thumbnails",
  { skip: !photos.length },
  async (t) => {
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const urls = new Set(
      [...sample].flatMap((photo) =>
        photo ? [photo.url, photo.thumbnailUrl] : [],
      ),
    );
    for (const url of urls) {
      if (!url) continue;
      await t.test(url, async () => {
        const response = await page.goto(url, { timeout: 5000 });
        assert.ok(response?.ok(), `HTTP ${response?.status()}`);
        await page
          .locator("img")
          .evaluate((image: HTMLImageElement) => image.decode(), undefined, {
            timeout: 5000,
          });
      });
    }
  },
);
