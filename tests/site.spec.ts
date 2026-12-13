import { expect, test } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import {
  categoryId,
  listings,
  review,
  brands,
  shops,
  products as allProducts,
} from "../src/data/products";

const products = listings["/catalog/"] ?? [];
const categories = [
  ...new Set(products.map((p) => p.category).filter((c) => c.trim())),
];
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
    const robots = page.locator('meta[name="robots"]');
    if (review)
      await expect(robots).toHaveAttribute("content", "noindex, nofollow");
    else await expect(robots).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(page.locator("#brands a")).toHaveCount(brands.length);
    const widths = await page
      .locator("#brands a")
      .evaluateAll((links) =>
        links.map((link) => link.getBoundingClientRect().width),
      );
    if (widths.length)
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
    if (width <= 390) {
      const tiles = await page
        .locator(".tile")
        .evaluateAll((links) =>
          links.map((link) => link.getBoundingClientRect().top),
        );
      if (tiles.length >= 2) expect(tiles[0]).toBe(tiles[1]);
      if (tiles.length >= 3) expect(tiles[2]).toBeGreaterThan(tiles[1]);
    }
    await expect(page.locator("#sellers h3")).toHaveCount(shops.size);
    await expect(page.locator(".hero img")).toHaveAttribute("loading", "eager");
    await expect(page.locator(".tile img:not([loading=lazy])")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    for (const image of await page.locator("main img").all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate((img: HTMLImageElement) => img.decode());
    }
    await page
      .getByRole("link", { name: "Перейти в каталог", exact: true })
      .click();
    await expect(page).toHaveURL(/\/catalog\/$/);
    await expect(
      page.getByRole("heading", { name: "Каталог", exact: true }),
    ).toBeInViewport();
    if (categories.length) {
      const filters = page.getByRole("navigation", {
        name: "Категории каталога",
      });
      const link = filters.getByRole("link", {
        name: categories[0],
        exact: true,
      });
      await link.click();
      await expect(page).toHaveURL(
        new RegExp(`#category-${categoryId(categories[0])}$`),
      );
      await expect(link).toHaveAttribute("aria-current", "true");
      const all = filters.getByRole("link", { name: "Все", exact: true });
      await all.click();
      await expect(all).toHaveAttribute("aria-current", "true");
      await expect(page.getByRole("article")).toHaveCount(products.length);
    }
    const image = page.locator(".product-card img").first();
    if (await image.count()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate((node: HTMLImageElement) => node.decode());
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(errors).toEqual([]);
    await expect(page.getByRole("search")).toHaveCount(1);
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
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#sellers$/);
  await expect(nav).not.toBeVisible();
  await expect(page.locator("#sellers")).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 0));
  await summary.click();
  await page.locator(".hero img").click();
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

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  test("mobile navigation and catalogue work without JavaScript", async ({
    page,
  }) => {
    await page.goto("/");
    await page.locator(".mobile-menu summary").click();
    await page
      .getByRole("navigation", { name: "Мобильная навигация" })
      .getByRole("link", { name: "Каталог", exact: true })
      .click();
    await expect(page).toHaveURL(/\/catalog\/$/);
    await expect(
      page.getByRole("heading", { name: "Каталог", exact: true }),
    ).toBeInViewport();
    if (categories.length) {
      const filters = page.getByRole("navigation", {
        name: "Категории каталога",
      });
      const category = filters.getByRole("link", {
        name: categories.at(-1)!,
      });
      const href = await category.getAttribute("href");
      await category.click();
      await expect(page.locator(href!)).toBeInViewport();
      await expect(page.getByRole("article")).toHaveCount(products.length);
    } else if (!products.length) {
      await expect(
        page.getByText("В каталоге пока нет товаров."),
      ).toBeVisible();
    }
  });
});

test("brand names and category filters follow the catalogue", async ({
  page,
}) => {
  await page.goto("/catalog/");
  const nav = page.getByRole("navigation", { name: "Категории каталога" });
  await expect(page.getByRole("article")).toHaveCount(products.length);
  await expect(page.locator(".product-card img")).toHaveCount(
    products.filter((p) => p.photos.length).length,
  );
  const category = categories.at(-1);
  if (category) {
    const selected = products.filter(
      (product) => product.category === category,
    );
    const hash = `#category-${categoryId(category)}`;
    await nav.getByRole("link", { name: category }).click();
    await expect(page.getByRole("article")).toHaveCount(selected.length);
    await expect(page.getByRole("status")).toHaveText(
      `${category}. Товаров: ${selected.length}`,
    );
    await nav.getByRole("link", { name: "Все" }).click();
    await expect(page.getByRole("article")).toHaveCount(products.length);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(page.getByRole("article")).toHaveCount(selected.length);
    await page.goto(`/${hash}`);
    await expect(page.getByRole("article")).toHaveCount(selected.length);
    await expect(page.getByRole("article").first()).toBeInViewport();
  }
});

test("home search and separate listing links", async ({ page }) => {
  await page.goto("/");
  const item = products[0];
  if (item) {
    await page.getByRole("searchbox").fill(String(item.id));
    await page.getByRole("button", { name: "Найти" }).click();
    await expect(page.locator(".card-link:visible").first()).toHaveAttribute(
      "href",
      `/products/${item.id}/`,
    );
    await page.goto("/");
  }
  if (listings["/adult/"]?.length) {
    await page.locator(".tile.adult").click();
    await expect(page).toHaveURL(/\/adult\/$/);
    await expect(page.getByRole("article")).toHaveCount(
      allProducts.length - products.length,
    );
  }
});
test("home selections open matching static listings", async ({ page }) => {
  for (const selector of [".tile:not(.adult)", ".brands a", ".stores a"]) {
    await page.goto("/");
    const link = page.locator(selector).first();
    if (!(await link.count())) continue;
    const href = (await link.getAttribute("href"))!;
    await link.click();
    await expect(page).toHaveURL(href);
    await expect(page.getByRole("status")).toContainText("Товаров:");
    await expect(page.locator(".product-card:visible").first()).toBeVisible();
    await expect(
      page.locator(
        'li[data-keys]:visible:not([data-keys~="' + href.split("#")[1] + '"])',
      ),
    ).toHaveCount(0);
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
    const catalog = nav.getByRole("link", { name: "Каталог", exact: true });
    expect((await catalog.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await catalog.tap();
    await expect(nav).not.toBeVisible();
    await expect(page.locator("#catalog")).toBeInViewport();
    if (categories.length) {
      const firstCategory = categories.at(-1)!;
      const category = page
        .getByRole("navigation", { name: "Категории каталога" })
        .getByRole("link", { name: firstCategory });
      const href = await category.getAttribute("href");
      expect((await category.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await category.tap();
      await expect(category).toHaveAttribute("aria-current", "true");
      await expect(page.getByRole("article")).toHaveCount(
        products.filter(({ category }) => category === firstCategory).length,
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
      const cta = page.getByRole("link", { name: "Перейти в каталог" });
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
      await expect(page).toHaveURL(/\/catalog\/$/);
      await expect(page.locator("#catalog-title")).toBeInViewport();
    });
  });
}

test("published catalogue bookmark opens the listing", async ({ page }) => {
  await page.goto("/#catalog");
  await expect(page).toHaveURL("/catalog/");
  await expect(page.getByRole("article")).toHaveCount(products.length);
});

test("hero photo reaches the edge of the centered banner while copy follows the header", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [
    360, 390, 1169, 1200, 1366, 1440, 1600, 1920, 2560, 3440,
  ]) {
    await page.setViewportSize({ width, height: 1080 });
    const bounds = await page.evaluate(() => {
      const edges = (selector: string) => {
        const { left, right } = document
          .querySelector(selector)!
          .getBoundingClientRect();
        return [left, right];
      };
      const image = document.querySelector<HTMLImageElement>(".hero img")!;
      const frame = image.getBoundingClientRect();
      return {
        ratio: frame.width / frame.height,
        originalRatio: image.naturalWidth / image.naturalHeight,
        fit: getComputedStyle(image).objectFit,
        header: edges(".header-inner"),
        categories: edges("#catalog"),
        hero: edges(".hero"),
        copy: edges(".copy"),
        photo: edges(".hero img"),
      };
    });
    const inset = Math.max(0, (width - 1920) / 2);
    expect(bounds.hero).toEqual([inset, width - inset]);
    if (width < 800) expect(bounds.photo).toEqual([0, width]);
    else {
      expect(bounds.copy).toEqual([bounds.header[0], bounds.photo[0]]);
      expect(bounds.photo[1]).toBeCloseTo(bounds.hero[1], 1);
      expect(bounds.fit).toBe("cover");
      expect(Math.abs(bounds.ratio / bounds.originalRatio - 1)).toBeLessThan(
        width < 1200 ? 0.03 : 0.02,
      );
      expect(bounds.header).toEqual(bounds.categories);
    }
  }
});
