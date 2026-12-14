import { expect, test } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { catalogPath, products, productLabel } from "../src/data/products";

const product =
  products.find((p) => catalogPath(p) === "/catalog/" && p.photos.length > 1) ??
  products.find((p) => catalogPath(p) === "/catalog/");
const pagePath = product ? `/products/${product.id}/` : undefined;

for (const width of [390, 1440]) {
  test(`product gallery, details, Wildberries handoff and WCAG at ${width}px`, async ({
    page,
    context,
  }) => {
    if (!product || !pagePath) {
      test.skip(true, "The general catalogue is empty");
      return;
    }
    await page.setViewportSize({ width, height: 900 });
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400) failures.push(response.url());
    });
    await page.goto(catalogPath(product) + "?q=" + product.id);
    await page.locator(`a.card-link[href="${pagePath}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${pagePath}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      productLabel(product),
    );
    await expect(page.locator(".product-info details[open]")).toHaveCount(0);
    if (product.description.trim()) {
      const description = page.locator(".description");
      await expect(description).toBeHidden();
      await page.locator("#description-title").press("Enter");
      await expect(description).toBeVisible();
      await expect(description).toHaveText(product.description);
    }
    const fields = product.characteristics
      .map((field) => ({
        ...field,
        values: field.values.filter((value) => String(value).trim()),
      }))
      .filter((field) => field.name.trim() && field.values.length);
    if (fields.length) {
      await expect(page.locator(".product-info dl")).toBeHidden();
      await page.locator("#properties-title").click();
      await expect(page.locator(".product-info dl")).toBeVisible();
    }
    await expect(page.locator(".product-info dt")).toHaveText(
      fields.map((field) => field.name),
    );
    await expect(page.locator(".product-info dd")).toHaveText(
      fields.map((field) => field.values.join(", ")),
    );
    if (product.photos.length)
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        "content",
        product.photos[0].url,
      );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://black-hall.ru${pagePath}`,
    );

    const gallery = page.getByRole("region", { name: "Фотографии товара" });
    const main = gallery.locator("figure:visible img");
    if (product.photos.length)
      await expect(main).toHaveAttribute("src", product.photos[0].url);
    if (product.photos.length > 1) {
      const second = gallery.getByRole("link", { name: /Фото 2:/ });
      await second.focus();
      await page.keyboard.press("Enter");
      await expect(second).toHaveAttribute("aria-current", "true");
      await expect(second).toBeFocused();
      await expect(gallery.getByRole("status")).toHaveText(
        `Фото 2 из ${product.photos.length}`,
      );
      await expect(main).toHaveAttribute("src", product.photos[1].url);
    }
    if (product.photos.length)
      await main.evaluate((image: HTMLImageElement) => image.decode());

    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(audit.violations).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(failures).toEqual([]);

    const buy = page.getByRole("link", {
      name: "Смотреть на Wildberries",
      exact: true,
    });
    const externalProduct = `https://www.wildberries.ru/catalog/${product.id}/detail.aspx`;
    await expect(buy).toHaveAttribute("href", externalProduct);
    await expect(buy).toHaveAttribute("rel", "noopener noreferrer");
    await context.route(externalProduct, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<h1>Placeholder for Wildberries</h1>",
      }),
    );
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      buy.click(),
    ]);
    await expect(popup).toHaveURL(externalProduct);
    await popup.close();
    const category = product.category;
    if (!category.trim()) {
      await page
        .getByRole("navigation", { name: "Путь к товару" })
        .getByRole("link", { name: "Каталог" })
        .click();
      await expect(page).toHaveURL(new RegExp(catalogPath(product) + "$"));
      return;
    }
    await page
      .getByRole("navigation", { name: "Путь к товару" })
      .getByRole("link", { name: category })
      .click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === catalogPath(product) &&
        url.searchParams.get("category") === category,
    );
    await expect(page.getByRole("article")).toHaveCount(
      Math.min(
        24,
        products.filter(
          (item) =>
            item.category === category &&
            catalogPath(item) === catalogPath(product),
        ).length,
      ),
    );
  });
}

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("all selected catalogue photos and gallery anchors work without JavaScript", async ({
    page,
  }) => {
    if (!product || !pagePath || product.photos.length < 2) {
      test.skip(true, "No product with a gallery");
      return;
    }
    await page.goto(pagePath);
    await expect(page.locator("figure:visible")).toHaveCount(
      product.photos.length,
    );
    await page.getByRole("link", { name: /Фото 2:/ }).click();
    await expect(page).toHaveURL(/#photo-2$/);
    await expect(page.locator("#photo-2")).toBeInViewport();
  });
});

for (const width of [390, 1440]) {
  test(`home and product media reserve their layout at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      const shifts: number[] = [];
      Object.defineProperty(window, "blackhallLayoutShifts", { value: shifts });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          hadRecentInput: boolean;
          value: number;
        })[]) {
          if (!entry.hadRecentInput) shifts.push(entry.value);
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    for (const path of pagePath ? ["/", pagePath] : ["/"]) {
      await page.goto(path);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [
            ...document.querySelectorAll<HTMLImageElement>(
              'img[loading="eager"]',
            ),
          ].map((image) => image.decode()),
        );
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      });
      const cumulative = await page.evaluate(
        () =>
          (
            window as Window & { blackhallLayoutShifts?: number[] }
          ).blackhallLayoutShifts?.reduce((sum, shift) => sum + shift, 0) ??
          Infinity,
      );
      expect(cumulative, `Unexpected layout shifts on ${path}`).toBeLessThan(
        0.01,
      );
    }
  });
}
