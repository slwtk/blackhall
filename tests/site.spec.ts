import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

for (const width of [360, 390, 768, 1024, 1440]) {
  test(`catalogue, assets, anchors and layout at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("requestfailed", (request) =>
      errors.push(`${request.url()}: ${request.failure()?.errorText}`),
    );
    page.on("response", (response) => {
      if (response.status() >= 400)
        errors.push(`${response.status()} ${response.url()}`);
    });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );
    expect(await page.getByRole("article").count()).toBeGreaterThan(0);
    await page
      .getByRole("link", { name: "Смотреть каталог", exact: true })
      .click();
    await expect(page).toHaveURL(/#catalog$/);
    await expect(
      page.getByRole("heading", { name: "Рядом с первых дней" }),
    ).toBeInViewport();
    for (const link of await page
      .getByRole("navigation", { name: "Категории каталога" })
      .getByRole("link")
      .all()) {
      const href = await link.getAttribute("href");
      await link.click();
      await expect(page.locator(href!)).toBeInViewport();
    }
    for (const image of await page.locator("img").all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(async (node: HTMLImageElement) => {
        await node.decode();
      });
      await expect(image).toHaveAttribute("alt", /.+/);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(errors).toEqual([]);
    await expect(page.locator("input, form")).toHaveCount(0);
    // Every local link must point to a real destination, including footer navigation.
    expect(
      await page
        .locator('a[href^="#"]')
        .evaluateAll((links) =>
          links
            .filter(
              (link) =>
                !document.getElementById(
                  (link as HTMLAnchorElement).hash.slice(1),
                ),
            )
            .map((link) => link.outerHTML),
        ),
    ).toEqual([]);
  });
}

test("mobile menu: keyboard, Escape, hidden links and navigation focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const summary = page.locator(".mobile-menu summary");
  const nav = page.getByRole("navigation", { name: "Мобильная навигация" });
  await expect(nav).not.toBeVisible();
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(nav).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nav).not.toBeVisible();
  await expect(summary).toBeFocused();
  await summary.press("Space");
  await page.keyboard.press("Tab");
  await expect(
    nav.getByRole("link", { name: "Каталог", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#catalog$/);
  await expect(nav).not.toBeVisible();
  await expect(page.locator("#catalog")).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 0));
  await summary.click();
  await page.locator(".hero-description").click();
  await expect(nav).not.toBeVisible();
  await summary.click();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.locator(".mobile-menu")).not.toHaveAttribute("open");
});

for (const width of [390, 1440]) {
  test(`WCAG 2.2 AA automated audit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

test("mobile navigation and catalogue work without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await page.goto("/");
  await page.locator(".mobile-menu summary").click();
  await page
    .getByRole("navigation", { name: "Мобильная навигация" })
    .getByRole("link", { name: "Каталог", exact: true })
    .click();
  await expect(page).toHaveURL(/#catalog$/);
  await expect(
    page.getByRole("heading", { name: "Рядом с первых дней" }),
  ).toBeInViewport();
  const categories = page.getByRole("navigation", {
    name: "Категории каталога",
  });
  const category = categories.getByRole("link").first();
  const href = await category.getAttribute("href");
  await category.click();
  await expect(page.locator(href!)).toBeInViewport();
  await expect(page.getByRole("article").first()).toBeVisible();
  await context.close();
});

test("the local preview publishes the six source products without purchase links", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("article")).toHaveCount(6);
  await expect(page.locator(".product-card img")).toHaveCount(6);
  await expect(
    page.locator('a[href^="https://www.wildberries.ru"]'),
  ).toHaveCount(0);
  await expect(
    page.getByText("Предварительная версия · Покупка пока недоступна"),
  ).toBeVisible();
});

test.describe("mobile touch", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 360, height: 844 },
  });

  test("menu, category links and touch targets", async ({ page }) => {
    await page.goto("/");
    const menu = page.locator(".mobile-menu summary");
    const nav = page.getByRole("navigation", { name: "Мобильная навигация" });
    expect((await menu.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await menu.tap();
    const catalog = nav.getByRole("link", { name: "Каталог" });
    expect((await catalog.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await catalog.tap();
    await expect(nav).not.toBeVisible();
    await expect(page.locator("#catalog")).toBeInViewport();
    const category = page
      .getByRole("navigation", { name: "Категории каталога" })
      .getByRole("link")
      .last();
    const href = await category.getAttribute("href");
    expect((await category.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await category.tap();
    await expect(page.locator(href!)).toBeInViewport();
    expect(new URL(page.url()).hash).toBe(href);
  });
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test.describe(`motion preference: ${reducedMotion}`, () => {
    test.use({ reducedMotion, viewport: { width: 390, height: 844 } });

    test("respects the motion setting and preserves navigation", async ({
      page,
    }) => {
      await page.goto("/");
      const menu = page.locator(".mobile-menu summary");
      const cta = page.getByRole("link", { name: "Смотреть каталог" });
      const motion = reducedMotion === "no-preference";
      await expect(page.locator("html")).toHaveCSS(
        "scroll-behavior",
        motion ? "smooth" : "auto",
      );
      await expect(cta).toHaveCSS(
        "transition-duration",
        motion ? "0.16s" : "0s",
      );
      expect(
        await menu
          .locator(".menu-lines")
          .evaluate(
            (icon) => getComputedStyle(icon, "::before").transitionDuration,
          ),
      ).toBe(motion ? "0.16s" : "0s");
      await menu.click();
      await expect(page.locator(".mobile-menu")).toHaveAttribute("open");
      await page.keyboard.press("Escape");
      await cta.click();
      await expect(page).toHaveURL(/#catalog$/);
      await expect(page.locator("#catalog-title")).toBeInViewport();
    });
  });
}
