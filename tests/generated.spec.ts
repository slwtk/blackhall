import { expect, test } from "./fixtures";
import {
  catalogPath,
  products,
  productLabel,
  shopName,
} from "../src/data/products";

const first = products.at(0);
const samples = new Set([
  first,
  products.find(
    (p) =>
      (p.sellerSid ?? p.sellerId) !== (first?.sellerSid ?? first?.sellerId),
  ),
  products.find((p) => p.brand !== first?.brand),
  products.find((p) => !p.title.trim()),
  products.find((p) => !p.photos.length),
]);

for (const product of samples) {
  if (!product) continue;
  test(`open catalogue card ${product.id} (${product.brand})`, async ({
    page,
  }) => {
    const path = `/products/${product.id}/`;
    const title = productLabel(product);
    await page.goto(catalogPath(product) + "?q=" + product.id);
    if (catalogPath(product) === "/adult/")
      await page.locator("#age-notice button").click();
    const link = page.locator(`a.card-link[href="${path}"]`);
    await expect(link).toHaveAccessibleName(
      product.photos.length ? title : `Фото пока нет ${title}`,
    );
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().isNavigationRequest() &&
          new URL(r.url()).pathname === path,
      ),
      link.click(),
    ]);
    expect(response.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    if (!product.photos.length)
      await expect(page.locator(".gallery")).toHaveText("Фото пока нет");
    if (product.sellerName?.trim())
      await expect(page.locator(".product-intro")).toContainText(
        shopName(product),
      );
    await expect(page.locator(".purchase-button")).toHaveAttribute(
      "href",
      `https://www.wildberries.ru/catalog/${product.id}/detail.aspx`,
    );
  });
}
