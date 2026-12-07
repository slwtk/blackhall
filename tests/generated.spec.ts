import { expect, test } from "@playwright/test";
import catalog from "../src/data/catalog.json" with { type: "json" };

test("every catalogue record has its own page, original gallery and WB link", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("article")).toHaveCount(catalog.products.length);
  for (const product of catalog.products) {
    await expect(
      page.locator(`a.card-link[href="/products/${product.id}/"]`),
    ).toHaveAccessibleName(product.title);
  }
  for (const product of catalog.products) {
    expect((await page.goto(`/products/${product.id}/`))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      product.title,
    );
    await expect(page.locator(".purchase-button")).toHaveAttribute(
      "href",
      `https://www.wildberries.ru/catalog/${product.id}/detail.aspx`,
    );
    expect(
      await page
        .locator("figure img")
        .evaluateAll((images) =>
          images.map((image) => image.getAttribute("src")),
        ),
    ).toEqual(product.photos.map((photo) => photo.url));
  }
});
