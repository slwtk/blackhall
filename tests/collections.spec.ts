import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";
import {
  collections,
  stores,
  brandPages,
  collectionPath,
} from "../src/data/collections";
import { storeKey } from "../src/data/products";
import { countLabel } from "../src/data/display";

const store = [...stores.values()].find((group) => group.items.length);
const shared = [...brandPages.values()].find(
  (group) => new Set(group.items.map(storeKey)).size > 1,
);
const mixed = [...brandPages.values(), ...stores.values()].find(
  (group) => group.items.length && group.restricted.length,
);

for (const width of [360, 390, 768, 1024, 1440, 1920]) {
  test(`directories, collections, about and product at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(response.url());
    });
    page.on("requestfailed", (request) => {
      if (request.failure()?.errorText !== "net::ERR_ABORTED")
        errors.push(request.url());
    });
    const paths = ["/stores/", "/brands/", "/about/"];
    if (store) paths.push(store.href, `/products/${store.items[0].id}/`);
    if (shared) paths.push(shared.href);
    for (const path of paths) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        path,
      ).toBe(width);
      if (width === 390 || width === 1440) {
        const audit = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(audit.violations, path).toEqual([]);
      }
    }
    expect(errors).toEqual([]);
  });
}

test("brand page filters and search stay within one brand", async ({
  page,
}) => {
  if (!shared) return test.skip(true, "No shared brand");
  await page.goto("/brands/");
  await page.locator(`main a[href="${shared.href}"]`).click();
  await expect(page.locator("input[name=brand]")).toHaveCount(0);
  const seller = storeKey(shared.items[0]);
  await page.locator(`input[name=store][value="${seller}"]`).check();
  await expect(page.getByRole("status")).toHaveText(
    countLabel(shared.items.filter((p) => storeKey(p) === seller).length),
  );
  await page.locator(".active [data-reset]").click();
  await expect(page.getByRole("status")).toHaveText(
    countLabel(shared.items.length),
  );
  await page.getByRole("searchbox").fill(String(shared.items[0].id));
  await page.getByRole("searchbox").press("Enter");
  await expect(page.locator(".card-link").first()).toHaveAttribute(
    "href",
    `/products/${shared.items[0].id}/`,
  );
  await page.locator(".card-link").first().click();
  await page.locator(".product-intro .brand").click();
  await expect(page).toHaveURL(shared.href);
});

test("mixed selection keeps adult cards behind confirmation", async ({
  page,
}) => {
  if (!mixed) return test.skip(true, "No mixed collection");
  await page.goto(mixed.href);
  const path = collectionPath(mixed, true);
  await page.locator(`.trail a[href="${path}"]`).click();
  await expect(page.locator("main")).toBeHidden();
  await page.locator("#age-notice button").click();
  await expect(page.getByRole("status")).toHaveText(
    countLabel(mixed.restricted.length),
  );
  await page.locator(".card-link").first().click();
  await expect(page.locator("#age-notice")).toBeHidden();
  await page.locator(`.product-intro a[href="${path}"]`).click();
  await page.locator(`.trail a[href="${mixed.href}"]`).click();
  await expect(page.getByRole("status")).toHaveText(
    countLabel(mixed.items.length),
  );
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("normal pages link to all their products and restricted pages offer an exit", async ({
    page,
  }) => {
    for (const { path, group, adult } of collections) {
      await page.goto(path);
      if (adult) {
        await expect(page.locator("#age-notice a")).toHaveAttribute(
          "href",
          "/catalog/",
        );
        await expect(page.locator("main")).toBeHidden();
      } else {
        await expect(page.getByRole("article")).toHaveCount(group.items.length);
      }
    }
  });
});
