import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogOrder } from "../../src/data/products.ts";

test("default order rotates stores, brands and categories without mutating the source", () => {
  const product = (
    id: number,
    sellerId = 1,
    brand = "A",
    category = "Shoes",
  ) => ({
    id,
    sellerId,
    brand,
    category,
    title: "",
    description: "",
    characteristics: [],
    photos: [],
  });
  const source = Object.freeze([
    product(1),
    product(2),
    product(3),
    product(4, 1, "A", "Hats"),
    product(5, 1, "B"),
    product(6, 2, "A"),
    product(7, 2, "A"),
  ]);
  const ids = () => catalogOrder(source).map((p) => p.id);
  assert.deepEqual(ids(), [1, 6, 5, 4, 7, 2, 3]);
  assert.deepEqual(ids(), [1, 6, 5, 4, 7, 2, 3]);
  assert.deepEqual(catalogOrder([]), []);
});
