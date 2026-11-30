import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { populated, products } from "./catalog-data";

const product =
  products.find(({ images }) => images.length > 1) ?? products.at(0);
const pagePath = product ? `/products/${product.id}/` : undefined;

for (const width of [390, 1440]) {
  test(`product gallery, details, Wildberries handoff and WCAG at ${width}px`, async ({
    page,
    context,
  }) => {
    if (!product || !pagePath) {
      test.skip(true, "The public catalogue is empty");
      return;
    }
    await page.setViewportSize({ width, height: 900 });
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400) failures.push(response.url());
    });
    await page.goto("/#catalog");
    await page.locator(`a.card-link[href="${pagePath}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${pagePath}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      product.title,
    );
    if (product.packageContents?.length) {
      await expect(
        page.getByRole("heading", { name: "Комплектация" }),
      ).toBeVisible();
    }
    const characteristic = product.characteristics?.[0];
    if (characteristic) {
      await expect(
        page
          .getByRole("region", { name: "Характеристики" })
          .getByText(characteristic.value, { exact: true }),
      ).toBeVisible();
    }
    const rating = page.locator(".rating");
    if (product.rating)
      await expect(rating).toContainText(
        product.rating.toLocaleString("ru-RU"),
      );
    else await expect(rating).toHaveCount(0);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      /^https:\/\/black-hall\.ru\//,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://black-hall.ru${pagePath}`,
    );

    const gallery = page.getByRole("region", { name: "Фотографии товара" });
    const main = gallery.locator("figure:visible img");
    await expect(main).toHaveAttribute("alt", product.images[0].alt);
    if (product.images.length > 1) {
      const second = gallery.getByRole("link", { name: /Фото 2:/ });
      await second.focus();
      await page.keyboard.press("Enter");
      await expect(second).toHaveAttribute("aria-current", "true");
      await expect(second).toBeFocused();
      await expect(gallery.getByRole("status")).toHaveText(
        `Фото 2 из ${product.images.length}`,
      );
      await expect(main).toHaveAttribute("alt", product.images[1].alt);
    }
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
    const externalProduct = `https://www.wildberries.ru/catalog/${product.nmId}/detail.aspx`;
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
    const category = populated.find(({ id }) => id === product.category)!;
    await page
      .getByRole("navigation", { name: "Путь к товару" })
      .getByRole("link", { name: category.title })
      .click();
    await expect(page).toHaveURL(new RegExp(`/#category-${category.id}$`));
    await expect(page.getByRole("article")).toHaveCount(
      products.filter((item) => item.category === category.id).length,
    );
  });
}

test("all selected catalogue photos and gallery anchors work without JavaScript", async ({
  browser,
  baseURL,
}) => {
  if (!product || !pagePath || product.images.length < 2) {
    test.skip(true, "No product with a gallery");
    return;
  }
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    await page.goto(pagePath);
    await expect(page.locator("figure:visible")).toHaveCount(
      product.images.length,
    );
    await page.getByRole("link", { name: /Фото 2:/ }).click();
    await expect(page).toHaveURL(/#photo-2$/);
    await expect(page.locator("#photo-2")).toBeInViewport();
  } finally {
    await context.close();
  }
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
