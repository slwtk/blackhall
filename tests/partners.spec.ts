import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

const email = "blackhall123@yandex.ru";
const canonical = "https://black-hall.ru/partners/";

for (const width of [390, 1440]) {
  test(`partner navigation, contact and accessibility at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    if (width < 1024) await page.locator(".mobile-menu summary").press("Enter");
    await page
      .locator("header")
      .getByRole("link", { name: "Партнёрам" })
      .press("Enter");
    await expect(page).toHaveURL("/partners/");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "Разместите свои товары на Black Hall®",
    );
    await expect(main.getByRole("heading", { level: 2 })).toHaveText([
      "Что вы получаете",
      "Как это работает",
      "Почему это выгодно вам",
      "Условия сотрудничества",
      "Оставьте заявку",
    ]);
    await expect(main.locator("ul li strong")).toHaveCount(4);
    await expect(main.locator("ol li")).toHaveCount(4);
    await expect(main.locator("form")).toHaveCount(0);
    const contact = main.getByRole("link", { name: email });
    await expect(contact).toBeVisible();
    await expect(contact).toHaveAttribute("href", "mailto:" + email);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(main).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(contact).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
  });
}

test("footer leads to static partner information with dedicated metadata", async ({
  page,
}) => {
  await page.goto("/catalog/");
  await page.locator("footer").getByRole("link", { name: "Партнёрам" }).click();
  await expect(page).toHaveURL("/partners/");
  await expect(page).toHaveTitle(/Партнёрам.*Black Hall®/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    canonical,
  );
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    "content",
    canonical,
  );
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /условия сотрудничества/,
  );
});
