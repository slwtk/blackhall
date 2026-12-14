import { expect, test } from "./fixtures";
import { listings } from "../src/data/products";
import AxeBuilder from "@axe-core/playwright";

const adult = listings["/adult/"] ?? [];
const direct = adult.length ? `/products/${adult[0].id}/` : "/adult/";

test("direct entry, refusal and confirmation in one tab", async ({
  page,
  context,
}) => {
  await page.goto(direct);
  const notice = page.locator("#age-notice");
  await expect(notice).toBeVisible();
  await expect(page.locator("main")).toBeHidden();
  await expect(notice.getByRole("link")).toHaveAttribute("href", "/catalog/");
  await notice.getByRole("link").click();
  await expect(page).toHaveURL("/catalog/");
  await expect(page.locator("main")).toBeVisible();
  await page.locator('.trail a[href="/adult/"]').click();
  await expect(notice).toBeVisible();
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(audit.violations).toEqual([]);
  await page.keyboard.press("Tab");
  await expect(notice.getByRole("button")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  if (adult.length) {
    await page.locator(".card-link").first().click();
    await expect(page).toHaveURL(direct);
    await expect(notice).toBeHidden();
    await expect(page.locator(".purchase-button")).toBeVisible();
    if (adult.length > 1) await page.goto(`/products/${adult[1].id}/`);
  }
  await page.reload();
  await expect(notice).toBeHidden();
  const other = await context.newPage();
  await other.goto(direct);
  await expect(other.locator("#age-notice")).toBeVisible();
});

test("blocked storage permits a single page", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new Error("blocked");
      },
    }),
  );
  await page.goto("/adult/");
  await page.locator("#age-notice button").click();
  await expect(page.locator("main")).toBeVisible();
  await page.goto(direct);
  await expect(page.locator("#age-notice")).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("warning and exit remain usable on both routes", async ({ page }) => {
    for (const path of ["/adult/", direct]) {
      await page.goto(path);
      await expect(page.locator("#age-notice")).toContainText("JavaScript", {
        useInnerText: true,
      });
      await expect(page.locator("#age-notice button")).toBeHidden();
      await expect(page.locator("main")).toBeHidden();
      await page.locator("#age-notice a").click();
      await expect(page).toHaveURL("/catalog/");
      await expect(page.locator("main")).toBeVisible();
    }
  });
});
