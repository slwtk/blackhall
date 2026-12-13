import type { Product } from "./catalog.ts";
import { directionOf } from "./directions.ts";
import { displayName } from "./display.ts";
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
  if (product.sellerName?.trim()) return displayName(product.sellerName);
  return product.sellerId ? `Магазин №${product.sellerId}` : "Магазин";
}

export const shops = new Map(
  products.map((product) => [storeKey(product), product]),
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

export function storeKey(product: Product) {
  return product.sellerSid ?? String(product.sellerId);
}

export function brandKey(brand: string) {
  return Buffer.from(brand).toString("base64url");
}

export function catalogPath(product: Product) {
  return directionOf(product) === "adult" ? "/adult/" : "/catalog/";
}

export function categoryPath(product: Product) {
  return catalogPath(product) + "#category-" + categoryId(product.category);
}

// Take one entry from each nonempty queue per round, preserving source order.
function interleave<T>(queues: T[][]) {
  const result: T[] = [];
  for (let i = 0; queues.length; i++) {
    for (const queue of queues) result.push(queue[i]);
    queues = queues.filter((queue) => queue.length > i + 1);
  }
  return result;
}

export function catalogOrder(items: readonly Product[]) {
  // Alternate sellers when ordering brand queues, then rotate categories
  // within each queue. A brand sold by two stores gets two separate turns.
  const stores = Map.groupBy(items, storeKey);
  const brands = interleave(
    Array.from(stores.values(), (store) =>
      Array.from(Map.groupBy(store, (item) => item.brand).values()),
    ),
  );
  return interleave(
    brands.map((brand) =>
      interleave(
        Array.from(Map.groupBy(brand, (item) => item.category).values()),
      ),
    ),
  );
}

export const listings = Object.groupBy(products, catalogPath);
if (listings["/catalog/"])
  listings["/catalog/"] = catalogOrder(listings["/catalog/"]);

export function selectionLink(items: Product[], fragment: string) {
  return (
    (items.some((item) => catalogPath(item) === "/catalog/")
      ? "/catalog/"
      : "/adult/") +
    "#" +
    fragment
  );
}
