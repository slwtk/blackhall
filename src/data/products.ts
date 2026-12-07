import catalog from "./catalog.json" with { type: "json" };
import { catalogSchema } from "./catalog.ts";

export const { products } = catalogSchema.parse(catalog);
export const brands = [
  ...new Set(products.map(({ brand }) => brand).filter(Boolean)),
];
export const categories = [
  ...new Set(products.map(({ category }) => category)),
];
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
