import catalog from "./catalog.json" with { type: "json" };
import { catalogSchema } from "./catalog.ts";

export const { products } = catalogSchema.parse(catalog);
export const brands = [
  ...new Set(
    products.map(({ brand }) => brand).filter((value) => value.trim()),
  ),
];
export const categories = [
  ...new Set(
    products.map(({ category }) => category).filter((value) => value.trim()),
  ),
];
export function productLabel(product: (typeof products)[number]) {
  return product.title.trim() ? product.title : `Артикул WB ${product.id}`;
}

export function shopName(product: (typeof products)[number]) {
  if (product.sellerName?.trim()) return product.sellerName;
  return product.sellerId ? `Магазин №${product.sellerId}` : undefined;
}

export const shops = new Map(
  products
    .filter((product) => shopName(product))
    .map((product) => [product.sellerSid ?? product.sellerId, product]),
);
export const review = process.env.BLACKHALL_MODE !== "production";

// These published fragment identifiers are bookmarked independently of the WB titles.
const existingAnchors = new Map([
  ["Переноски для детей", "nursery"],
  ["Матрасы в коляску", "mattresses"],
  ["Подушки для малышей", "pillows"],
]);

export function categoryId(name: string) {
  return (
    existingAnchors.get(name) ?? `wb-${Buffer.from(name).toString("base64url")}`
  );
}
