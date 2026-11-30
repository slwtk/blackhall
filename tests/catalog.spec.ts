import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixtures = "http://127.0.0.1:4344";
const remotePhoto = "https://images.example.test/sample.jpg";
const wbProductUrl = "https://www.wildberries.ru/catalog/123456789/detail.aspx";
const photoPath = fileURLToPath(
  new URL("../assets/images/hero.jpg", import.meta.url),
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
    "Люлька и матрасики 2",
    "Подушки 3",
  ]);
  await expect(page.getByRole("article")).toHaveCount(5);

  const first = page.getByRole("article", { name: "Первый товар" });
  await expect(first.getByText("Фото пока нет")).toBeVisible();
  await expect(first.locator("img")).toHaveCount(0);
  const buy = first.getByRole("link", {
    name: "Купить на Wildberries: Первый товар",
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
  const link = page.getByRole("link", { name: "Люлька и матрасики 1" });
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
