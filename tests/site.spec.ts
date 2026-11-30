import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { populated, products, snapshot } from "./catalog-data";

for (const width of [360, 390, 768, 1024, 1440, 1920]) {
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
    await expect(page.getByRole("article")).toHaveCount(products.length);
    await page
      .getByRole("link", { name: "Смотреть каталог", exact: true })
      .click();
    await expect(page).toHaveURL(/#catalog$/);
    await expect(
      page.getByRole("heading", { name: "Каталог", exact: true }),
    ).toBeInViewport();
    for (const link of await page
      .getByRole("navigation", { name: "Категории каталога" })
      .getByRole("link")
      .all()) {
      const href = await link.getAttribute("href");
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await expect(link).toHaveAttribute("aria-current", "true");
    }
    if (products.length) {
      await page
        .getByRole("navigation", { name: "Категории каталога" })
        .getByRole("link", { name: "Все" })
        .click();
    }
    for (const image of await page.locator("img").all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(async (node: HTMLImageElement) => {
        await node.decode();
      });
      await expect(image).toHaveAttribute("alt");
      await expect(image).toHaveAttribute("width", /\d+/);
      await expect(image).toHaveAttribute("height", /\d+/);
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
    page.getByRole("heading", { name: "Каталог", exact: true }),
  ).toBeInViewport();
  if (populated.length) {
    const categories = page.getByRole("navigation", {
      name: "Категории каталога",
    });
    const category = categories.getByRole("link", {
      name: populated.at(-1)?.title,
    });
    const href = await category.getAttribute("href");
    await category.click();
    await expect(page.locator(href!)).toBeInViewport();
    await expect(page.getByRole("article")).toHaveCount(products.length);
  } else {
    await expect(page.getByText("В каталоге пока нет товаров.")).toBeVisible();
  }
  await context.close();
});

test("the preview shows only eligible cards, WB metrics and working filters", async ({
  page,
}) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Категории каталога" });
  await expect(page.getByRole("article")).toHaveCount(products.length);
  await expect(page.locator(".product-card img")).toHaveCount(products.length);
  if (snapshot.shop) {
    if (snapshot.shop.rating)
      await expect(
        page
          .locator(".trust")
          .getByText(snapshot.shop.rating.toLocaleString("ru-RU"), {
            exact: false,
          }),
      ).toBeVisible();
    await expect(
      page
        .locator(".trust")
        .getByText(snapshot.shop.totalEvaluations.toLocaleString("ru-RU"), {
          exact: true,
        }),
    ).toBeVisible();
  }
  await expect(page.locator(".seller-price")).toHaveCount(0);
  await expect(
    page.locator('a[href="https://www.wildberries.ru/seller/4274032"]').first(),
  ).toBeVisible();

  const category = populated.at(-1);
  if (category) {
    const selected = products.filter(
      (product) => product.category === category.id,
    );
    const hash = `#category-${category.id}`;
    await nav.getByRole("link", { name: category.title }).click();
    await expect(page.getByRole("article")).toHaveCount(selected.length);
    await expect(page.getByRole("status")).toHaveText(
      `${category.title}. Товаров: ${selected.length}`,
    );
    await nav.getByRole("link", { name: "Все" }).click();
    await expect(page.getByRole("article")).toHaveCount(products.length);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(page.getByRole("article")).toHaveCount(selected.length);
    await page.goto(`/${hash}`);
    await expect(page.getByRole("article")).toHaveCount(selected.length);
    await page.goto("/");
    await page
      .locator(".collection")
      .getByRole("heading", { name: category.title })
      .click();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(page.getByRole("article").first()).toBeInViewport();
  }

  const publishedIds = new Set(products.map(({ nmId }) => nmId));
  for (const { nmID } of snapshot.items.filter(
    ({ nmID }) => !publishedIds.has(nmID),
  )) {
    expect((await page.request.get(`/products/${nmID}/`)).status()).toBe(404);
  }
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
    if (populated.length) {
      const firstCategory = populated.at(-1)!;
      const category = page
        .getByRole("navigation", { name: "Категории каталога" })
        .getByRole("link", { name: firstCategory.title });
      const href = await category.getAttribute("href");
      expect((await category.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await category.tap();
      await expect(category).toHaveAttribute("aria-current", "true");
      await expect(page.getByRole("article")).toHaveCount(
        products.filter(({ category }) => category === firstCategory.id).length,
      );
      expect(new URL(page.url()).hash).toBe(href);
    }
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
