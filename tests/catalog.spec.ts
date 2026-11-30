import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixtures = "http://127.0.0.1:4344";
const remotePhoto = "https://images.example.test/sample.jpg";
const wbProductUrl = "https://www.wildberries.ru/catalog/123456789/detail.aspx";
const photoPath = fileURLToPath(
  new URL("../assets/catalog/273988837/06.webp", import.meta.url),
);

test.beforeEach(async ({ context }) => {
  await context.route(remotePhoto, (route) =>
    route.fulfill({ path: photoPath }),
  );
  await context.route("https://www.wildberries.ru/**", (route) =>
    route.abort(),
  );
});

test("a populated catalogue shows available groups, both photo states and verified product links", async ({
  context,
  page,
}) => {
  await page.goto(`${fixtures}/populated/`);
  const categories = page.getByRole("navigation", {
    name: "Категории каталога",
  });
  await expect(categories.getByRole("link")).toHaveText([
    "Все",
    "Люльки и комплекты",
    "Подушки и позиционеры",
  ]);
  await expect(page.getByRole("article")).toHaveCount(5);

  const first = page.getByRole("article", { name: "Первый товар" });
  await expect(first.getByText("Фото пока нет")).toBeVisible();
  await expect(first.locator("img")).toHaveCount(0);
  const buy = first.getByRole("link", {
    name: "Смотреть на Wildberries: Первый товар",
  });
  await expect(buy).toHaveAttribute("href", wbProductUrl);
  await expect(buy).toHaveAttribute("target", "_blank");
  await expect(buy).toHaveAttribute("rel", "noopener noreferrer");
  await context.route(wbProductUrl, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<h1>Тестовый переход</h1>",
    }),
  );
  const [popup] = await Promise.all([page.waitForEvent("popup"), buy.click()]);
  await expect(popup).toHaveURL(wbProductUrl);
  await expect(
    popup.getByRole("heading", { name: "Тестовый переход" }),
  ).toBeVisible();
  await popup.close();

  const remote = page.getByRole("article", { name: "Товар с удалённым фото" });
  const image = remote.getByRole("img", { name: "Тестовая фотография" });
  await image.scrollIntoViewIfNeeded();
  await expect(image).toHaveAttribute("src", remotePhoto);
  await image.evaluate((node: HTMLImageElement) => node.decode());
  for (const article of [
    remote,
    page.getByRole("article", { name: "Товар с несовпадающим артикулом" }),
    page.getByRole("article", { name: "Товар со ссылкой на раздел" }),
  ]) {
    await expect(article.getByRole("link")).toHaveCount(0);
    await expect(
      article.getByText("Ссылка на покупку появится позже"),
    ).toBeVisible();
  }
  await expect(
    page
      .getByRole("article", { name: "Товар только со ссылкой" })
      .getByRole("link"),
  ).toHaveAttribute("href", wbProductUrl);
});

test("the category anchor still works after its first product is removed", async ({
  page,
}) => {
  await page.goto(`${fixtures}/first-removed/`);
  const link = page.getByRole("link", { name: "Люльки и комплекты" });
  await expect(link).toHaveAttribute("href", "#category-nursery");
  await link.click();
  await expect(page).toHaveURL(/#category-nursery$/);
  await expect(page.locator("#category-nursery")).toBeInViewport();
  await expect(
    page
      .locator("#category-nursery")
      .getByRole("article", { name: "Товар с удалённым фото" }),
  ).toBeVisible();
});

test("an empty catalogue retains its destination and displays an empty state", async ({
  page,
}) => {
  await page.goto(`${fixtures}/empty/`);
  await page.getByRole("link", { name: "К каталогу" }).click();
  await expect(page).toHaveURL(/#catalog$/);
  await expect(page.getByText("В каталоге пока нет товаров.")).toBeInViewport();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Категории каталога" }),
  ).toHaveCount(0);
});

for (const count of [0, 1, 2, 3, 12]) {
  for (const width of [390, 768, 1440]) {
    test(`stable grid with ${count} cards at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${fixtures}/${count ? `count-${count}` : "empty"}/`);
      await expect(page.getByRole("article")).toHaveCount(count);
      await page.getByRole("link", { name: "К каталогу" }).focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#catalog")).toBeFocused();
      await expect(page.locator("#catalog")).toHaveCSS("outline-style", "none");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      if (!count) return;
      const card = page.getByRole("article").first();
      const before = (await card.boundingBox())!.width;
      const filters = page.getByRole("navigation", {
        name: "Категории каталога",
      });
      const heading = await page.locator(".catalog-heading").boundingBox();
      const grid = await page.locator(".product-grid").boundingBox();
      expect(heading!.y + heading!.height).toBeLessThanOrEqual(grid!.y);
      const filter = filters.getByRole("link", { name: "Люльки и комплекты" });
      await filter.focus();
      await page.keyboard.press("Enter");
      await expect(filter).toBeFocused();
      await expect(filter).toHaveCSS("outline-style", "solid");
      await expect(page.getByRole("article")).toHaveCount(1);
      expect((await card.boundingBox())!.width).toBeCloseTo(before, 0);
    });
  }
}
