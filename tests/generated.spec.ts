import { expect, test } from "@playwright/test";
import { products, snapshot } from "./catalog-data";

test("built pages have the selected catalogue, valid routes and decodable responsive assets", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".seller-price")).toHaveCount(0);
  if (snapshot.shop) {
    await expect(page.locator(".trust time")).toHaveAttribute(
      "datetime",
      snapshot.shop.observedAt,
    );
    await expect(
      page
        .locator(".trust")
        .getByText(snapshot.shop.totalEvaluations.toLocaleString("ru-RU"), {
          exact: true,
        }),
    ).toBeVisible();
  }
  const articles = page.getByRole("article");
  await expect(articles).toHaveCount(products.length);
  for (const product of products) {
    const href = `/products/${product.id}/`;
    const details = page.locator(`a.card-link[href="${href}"]`);
    await expect(details).toHaveAccessibleName(product.title);
    const article = articles.filter({ has: details });
    await expect(article.locator('a[target="_blank"]')).toHaveAttribute(
      "href",
      product.wbUrl,
    );
  }

  for (const product of products) {
    const response = await page.goto(`/products/${product.id}/`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      product.title,
    );
    await expect(page.locator("figure:visible img")).toHaveAttribute(
      "srcset",
      /\d+w/,
    );
    await page
      .locator("figure:visible img")
      .evaluate((image: HTMLImageElement) => image.decode());
  }
});
